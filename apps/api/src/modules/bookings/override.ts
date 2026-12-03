import {
  checkOverride,
  formatIstDateTime,
  PRIORITY_RANK,
  type OverridePreviewDto,
  type Priority,
} from '@intellireserve/shared';
import { Types } from 'mongoose';
import { withTransaction } from '../../lib/db.js';
import { AppError, notFound } from '../../lib/errors.js';
import { Booking, Resource, SlotLock } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { notify } from '../notifications/service.js';
import { announceAlternatives } from '../reallocation/service.js';
import { loadBookingDto, loadBookingDtos } from './mapper.js';
import { acquireSlots, findLocksInRange } from './occupancy.js';
import { displaceBookings, transitionBooking, type ActionContext } from './transition.js';

/** Show an administrator exactly what an override would do, without changing anything. */
export async function previewOverride(id: string, elevateTo?: Priority): Promise<OverridePreviewDto> {
  if (!Types.ObjectId.isValid(id)) throw notFound('Booking');
  const booking = await Booking.findById(id).lean();
  if (!booking) throw notFound('Booking');
  const locks = await SlotLock.find({
    resource: booking.resource,
    slot: { $gte: booking.start, $lt: booking.end },
    booking: { $ne: booking._id },
  }).lean();
  const blockedByMaintenance = locks.some((l) => l.kind === 'MAINTENANCE');
  const victimIds = [...new Set(locks.filter((l) => l.booking).map((l) => l.booking!.toString()))];
  const affected = await loadBookingDtos(victimIds);
  const priority = elevateTo ?? booking.priority;
  const check = checkOverride(priority, affected.map((a) => a.priority));
  let reason: string | null = null;
  if (booking.status !== 'PENDING') reason = `Only pending requests can be overridden (this one is ${booking.status})`;
  else if (blockedByMaintenance) reason = 'Maintenance blocks cannot be overridden';
  else if (!check.ok) reason = check.reason;
  return {
    booking: (await loadBookingDto(booking._id))!,
    affected,
    blockedByMaintenance,
    allowed: reason === null,
    reason,
  };
}

/**
 * Authorise a priority override. In a single transaction:
 *   1. validate the request is PENDING, in the future, and the resource is active;
 *   2. find every booking currently holding the requested slots;
 *   3. verify the (optionally elevated) priority strictly outranks all of them and
 *      that no maintenance block is involved;
 *   4. release the victims' slot locks and mark them DISPLACED;
 *   5. acquire the slots for the request and mark it APPROVED;
 *   6. write notifications and audit records.
 * Any failure — including a concurrent change to any involved booking — rolls the
 * whole operation back. Suggestions for the displaced bookings are generated after
 * commit and returned to the caller.
 */
export async function authorizeOverride(
  ctx: ActionContext,
  id: string,
  input: { reason: string; elevateTo?: Priority | undefined },
) {
  const outcome = await withTransaction(async (session) => {
    if (!Types.ObjectId.isValid(id)) throw notFound('Booking');
    const booking = await Booking.findById(id).session(session).lean();
    if (!booking) throw notFound('Booking');
    if (booking.status !== 'PENDING') {
      throw new AppError('INVALID_TRANSITION', `Only pending requests can be overridden (this one is ${booking.status})`);
    }
    if (booking.start.getTime() <= Date.now()) {
      throw new AppError('VALIDATION_ERROR', 'This booking has already started');
    }
    const priority = input.elevateTo ?? booking.priority;
    if (PRIORITY_RANK[priority] < PRIORITY_RANK[booking.priority]) {
      throw new AppError('VALIDATION_ERROR', 'An override cannot lower the request priority');
    }
    const resource = await Resource.findById(booking.resource).session(session).lean();
    if (!resource || resource.status !== 'ACTIVE') {
      throw new AppError('RESOURCE_UNAVAILABLE', 'The resource is no longer available for booking');
    }

    const locks = (await findLocksInRange(booking.resource, booking.start, booking.end, session)).filter(
      (l) => !l.booking || !l.booking.equals(booking._id),
    );
    if (locks.some((l) => l.kind === 'MAINTENANCE')) {
      throw new AppError('OVERRIDE_NOT_ALLOWED', 'Maintenance blocks cannot be overridden');
    }
    const victimIds = [...new Set(locks.map((l) => l.booking!.toString()))];
    const victims = await Booking.find({ _id: { $in: victimIds } }).session(session).lean();
    const check = checkOverride(priority, victims.map((v) => v.priority));
    if (!check.ok) {
      throw new AppError('OVERRIDE_NOT_ALLOWED', check.reason, { blockingPriorities: check.blockingPriorities });
    }

    const displaced = await displaceBookings(
      session,
      victims,
      {
        byBooking: booking._id,
        reason: input.reason,
        headline: `A ${priority.toLowerCase()}-priority event ("${booking.title}") was given ${resource.name} on ${formatIstDateTime(booking.start)}.`,
      },
      ctx,
    );

    if (!booking.holdsSlots) {
      await acquireSlots(
        { resourceId: booking.resource, start: booking.start, end: booking.end, owner: { kind: 'BOOKING', bookingId: booking._id } },
        session,
      );
    }
    const approved = await transitionBooking(
      session,
      booking,
      'APPROVED',
      { by: ctx.user._id, reason: `Priority override: ${input.reason}` },
      {
        holdsSlots: true,
        priority,
        decidedBy: ctx.user._id,
        decidedAt: new Date(),
        decisionReason: input.reason,
      },
    );
    await notify(
      [
        {
          user: booking.requestedBy,
          type: 'BOOKING_APPROVED',
          title: `Booking ${booking.reference} approved`,
          message: `"${booking.title}" was approved with a priority override${displaced.length ? `, displacing ${displaced.length} booking${displaced.length > 1 ? 's' : ''}` : ''}.`,
          booking: booking._id,
        },
      ],
      session,
    );
    await recordAudit(
      {
        actor: ctx.user,
        action: 'BOOKING_OVERRIDE_AUTHORIZED',
        entityType: 'Booking',
        entityId: booking._id,
        reason: input.reason,
        before: { status: booking.status, priority: booking.priority, holdsSlots: booking.holdsSlots },
        after: {
          status: approved.status,
          priority: approved.priority,
          displaced: displaced.map((d) => ({ id: d._id.toString(), reference: d.reference, priority: d.priority })),
        },
        requestId: ctx.requestId,
      },
      session,
    );
    return { bookingId: booking._id, displacedIds: displaced.map((d) => d._id) };
  });

  const suggestions = await announceAlternatives(ctx.user, outcome.displacedIds);
  return {
    booking: (await loadBookingDto(outcome.bookingId))!,
    displaced: await loadBookingDtos(outcome.displacedIds),
    suggestions,
  };
}
