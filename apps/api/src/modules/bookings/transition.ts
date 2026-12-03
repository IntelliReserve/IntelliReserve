import { randomBytes } from 'node:crypto';
import { assertTransition, type BookingStatus } from '@intellireserve/shared';
import type { ClientSession, Types } from 'mongoose';
import { AppError } from '../../lib/errors.js';
import type { AuthUser } from '../../middleware/auth.js';
import { Booking, type BookingDoc } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { notify } from '../notifications/service.js';
import { releaseBookingSlots } from './occupancy.js';

/** Who/what is performing an action, threaded through services for auditing. */
export interface ActionContext {
  user: AuthUser;
  requestId: string | null;
}

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A short, unambiguous, human-friendly booking reference such as IR-7F3K2Q9A. */
export function newBookingReference(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (const b of bytes) out += REF_ALPHABET[b % REF_ALPHABET.length];
  return `IR-${out}`;
}

/**
 * Move a booking to a new status.
 *
 * The transition is validated against the state machine and then applied with a
 * conditional update on the *expected current status*. If another request changed
 * the booking in the meantime, the filter matches nothing and we fail instead of
 * overwriting their change (optimistic concurrency control).
 */
export async function transitionBooking(
  session: ClientSession,
  booking: Pick<BookingDoc, '_id' | 'status'>,
  to: BookingStatus,
  meta: { by: Types.ObjectId | null; reason: string },
  set: Partial<BookingDoc> = {},
): Promise<BookingDoc> {
  assertTransition(booking.status, to);
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: booking.status },
    {
      $set: { ...set, status: to },
      $push: {
        history: { at: new Date(), from: booking.status, to, by: meta.by, reason: meta.reason },
      },
    },
    { session, new: true },
  ).lean();
  if (!updated) {
    throw new AppError(
      'CONFLICT',
      'This booking was changed by someone else just now. Refresh and try again.',
    );
  }
  return updated;
}

/**
 * Displace bookings (priority override or maintenance). Each victim releases its
 * slot locks, moves to DISPLACED, is notified and audited — all inside the
 * caller's transaction. Bookings are never silently cancelled: a displaced booking
 * stays visible to its owner, who can accept an alternative or cancel it.
 */
export async function displaceBookings(
  session: ClientSession,
  victims: BookingDoc[],
  cause: { byBooking: Types.ObjectId | null; reason: string; headline: string },
  ctx: ActionContext,
): Promise<BookingDoc[]> {
  const now = new Date();
  const displaced: BookingDoc[] = [];
  for (const victim of victims) {
    await releaseBookingSlots(victim._id, session);
    const updated = await transitionBooking(
      session,
      victim,
      'DISPLACED',
      { by: ctx.user._id, reason: cause.reason },
      {
        holdsSlots: false,
        displacedBy: cause.byBooking,
        displacedAt: now,
        statusBeforeDisplacement: victim.status,
        decisionReason: cause.reason,
      },
    );
    displaced.push(updated);
  }
  await notify(
    displaced.map((v) => ({
      user: v.requestedBy,
      type: 'BOOKING_DISPLACED' as const,
      title: `Booking ${v.reference} was displaced`,
      message: `${cause.headline} Reason: ${cause.reason}. Open the booking to review alternative rooms.`,
      booking: v._id,
    })),
    session,
  );
  await recordAudit(
    displaced.map((v) => ({
      actor: ctx.user,
      action: 'BOOKING_DISPLACED',
      entityType: 'Booking' as const,
      entityId: v._id,
      reason: cause.reason,
      before: { status: v.statusBeforeDisplacement, resource: v.resource.toString() },
      after: { status: 'DISPLACED', displacedBy: cause.byBooking?.toString() ?? null },
      requestId: ctx.requestId,
    })),
    session,
  );
  return displaced;
}
