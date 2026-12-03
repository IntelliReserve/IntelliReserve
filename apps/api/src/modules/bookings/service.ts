import {
  addDays,
  BOOKING_LIMITS,
  checkOverride,
  checkRequestedPriority,
  formatIstDateTime,
  istToUtc,
  todayIst,
  type BookingDto,
  type CreateBookingInput,
} from '@intellireserve/shared';
import { Types } from 'mongoose';
import { withTransaction } from '../../lib/db.js';
import { AppError, forbidden, isDuplicateKeyError, notFound } from '../../lib/errors.js';
import type { AuthUser } from '../../middleware/auth.js';
import { Booking, Resource, type BookingDoc } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { activeAdminIds, notify } from '../notifications/service.js';
import { loadBookingDto } from './mapper.js';
import { acquireSlots, findLocksInRange, releaseBookingSlots } from './occupancy.js';
import { checkResourceFit } from './rules.js';
import { newBookingReference, transitionBooking, type ActionContext } from './transition.js';

/* ------------------------------- Access rules ------------------------------ */

/** Full read access: admins, the requester, and coordinators of the same department. */
export function canViewBooking(user: AuthUser, booking: Pick<BookingDoc, 'requestedBy' | 'department'>) {
  if (user.role === 'ADMIN') return true;
  if (booking.requestedBy.toString() === user.id) return true;
  return (
    user.role === 'COORDINATOR' &&
    user.departmentId !== null &&
    booking.department?.toString() === user.departmentId
  );
}

/** Acting on a displaced booking or cancelling: the requester or an admin. */
export function canManageBooking(user: AuthUser, booking: Pick<BookingDoc, 'requestedBy'>) {
  return user.role === 'ADMIN' || booking.requestedBy.toString() === user.id;
}

async function loadForUpdate(id: string, session: Parameters<typeof transitionBooking>[0]) {
  if (!Types.ObjectId.isValid(id)) throw notFound('Booking');
  const booking = await Booking.findById(id).session(session).lean();
  if (!booking) throw notFound('Booking');
  return booking;
}

function snapshot(b: BookingDoc) {
  return {
    status: b.status,
    resource: b.resource.toString(),
    start: b.start.toISOString(),
    end: b.end.toISOString(),
    priority: b.priority,
  };
}

/* --------------------------------- Create --------------------------------- */

export interface CreateResult {
  booking: BookingDto;
  replayed: boolean;
}

/**
 * Create a booking request.
 *
 * Normal path: the request immediately acquires slot locks for every 30-minute
 * slot it covers (status PENDING, holdsSlots = true). The unique (resource, slot)
 * index guarantees that of any set of concurrent overlapping requests at most one
 * succeeds; the rest receive SLOT_CONFLICT.
 *
 * Override path: if the slots are taken and the caller explicitly asks for an
 * override with sufficient priority, the request is stored as an override
 * request without locks. Nothing is displaced until an administrator authorises it.
 */
export async function createBooking(
  ctx: ActionContext,
  input: CreateBookingInput,
  idempotencyKey: string | null,
): Promise<CreateResult> {
  const { user } = ctx;

  const priorityCheck = checkRequestedPriority(user.role, input.priority, input.priorityJustification);
  if (!priorityCheck.ok) throw new AppError(priorityCheck.code, priorityCheck.message);

  let departmentId: string | null;
  if (user.role === 'COORDINATOR') {
    if (input.departmentId && input.departmentId !== user.departmentId) {
      throw forbidden('Coordinators can only book on behalf of their own department');
    }
    departmentId = user.departmentId;
    if (!departmentId) {
      throw new AppError('VALIDATION_ERROR', 'Your account is not linked to a department');
    }
  } else {
    departmentId = input.departmentId ?? user.departmentId;
  }

  const start = istToUtc(input.date, input.startTime);
  const end = istToUtc(input.date, input.endTime);
  if (start.getTime() <= Date.now()) {
    throw new AppError('VALIDATION_ERROR', 'Bookings must start in the future');
  }
  if (input.date > addDays(todayIst(), BOOKING_LIMITS.maxAdvanceDays)) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Bookings can be made at most ${BOOKING_LIMITS.maxAdvanceDays} days in advance`,
    );
  }

  const findReplay = async () => {
    if (!idempotencyKey) return null;
    const existing = await Booking.findOne({ requestedBy: user._id, idempotencyKey }).select('_id').lean();
    return existing ? { booking: (await loadBookingDto(existing._id))!, replayed: true } : null;
  };
  const early = await findReplay();
  if (early) return early;

  const resource = await Resource.findById(input.resourceId).lean();
  if (!resource) throw notFound('Resource');
  const fit = checkResourceFit(resource, { ...input, start, end });
  if (!fit.ok) throw new AppError(fit.code, fit.message, { constraint: fit.constraint });

  try {
    const bookingId = await withTransaction(async (session) => {
      const locks = await findLocksInRange(resource._id, start, end, session);
      const bookingId = new Types.ObjectId();
      const base = {
        _id: bookingId,
        reference: newBookingReference(),
        resource: resource._id,
        title: input.title,
        purpose: input.purpose,
        department: departmentId,
        requestedBy: user._id,
        attendees: input.attendees,
        requiredFacilities: input.requiredFacilities,
        accessibilityRequired: input.accessibilityRequired,
        priority: input.priority,
        priorityJustification: input.priorityJustification ?? '',
        status: 'PENDING' as const,
        start,
        end,
        idempotencyKey,
        history: [{ at: new Date(), from: null, to: 'PENDING', by: user._id, reason: 'Request submitted' }],
      };

      if (locks.length === 0) {
        await Booking.create([{ ...base, holdsSlots: true }], { session });
        await acquireSlots(
          { resourceId: resource._id, start, end, owner: { kind: 'BOOKING', bookingId } },
          session,
        );
      } else {
        if (locks.some((l) => l.kind === 'MAINTENANCE')) {
          throw new AppError('SLOT_CONFLICT', 'The resource is under maintenance during this time', {
            maintenance: true,
          });
        }
        const holderIds = [...new Set(locks.map((l) => l.booking!.toString()))];
        const holders = await Booking.find({ _id: { $in: holderIds } })
          .select('priority start end status department')
          .session(session)
          .lean();
        const conflictSummary = holders.map((h) => ({
          start: h.start.toISOString(),
          end: h.end.toISOString(),
          status: h.status,
          priority: h.priority,
        }));
        if (!input.overrideRequested) {
          throw new AppError(
            'SLOT_CONFLICT',
            'The selected time overlaps an existing reservation for this resource',
            { conflicts: conflictSummary },
          );
        }
        const override = checkOverride(input.priority, holders.map((h) => h.priority));
        if (!override.ok) {
          throw new AppError('OVERRIDE_NOT_ALLOWED', override.reason, { conflicts: conflictSummary });
        }
        await Booking.create(
          [
            {
              ...base,
              holdsSlots: false,
              isOverrideRequest: true,
              conflictsWith: holders.map((h) => h._id),
            },
          ],
          { session },
        );
      }

      const admins = await activeAdminIds(session);
      const when = formatIstDateTime(start);
      await notify(
        [
          {
            user: user._id,
            type: 'BOOKING_SUBMITTED',
            title: 'Booking request submitted',
            message: `"${input.title}" in ${resource.name} on ${when} is awaiting approval.`,
            booking: bookingId,
          },
          ...admins
            .filter((a) => !a.equals(user._id))
            .map((a) => ({
              user: a,
              type: 'BOOKING_REQUEST_RECEIVED' as const,
              title: locks.length ? 'Priority override requested' : 'New booking request',
              message: `${user.name} requested ${resource.name} on ${when} for "${input.title}".`,
              booking: bookingId,
            })),
        ],
        session,
      );
      await recordAudit(
        {
          actor: user,
          action: locks.length ? 'BOOKING_OVERRIDE_REQUESTED' : 'BOOKING_CREATED',
          entityType: 'Booking',
          entityId: bookingId,
          after: { status: 'PENDING', resource: resource._id.toString(), start, end, priority: input.priority },
          requestId: ctx.requestId,
        },
        session,
      );
      return bookingId;
    });
    return { booking: (await loadBookingDto(bookingId))!, replayed: false };
  } catch (err) {
    // Concurrent retries with the same idempotency key: whichever request loses the race
    // (duplicate key on the booking, or a slot conflict with its own sibling's locks)
    // returns the winner's booking instead of an error.
    if (idempotencyKey && (isDuplicateKeyError(err) || err instanceof AppError)) {
      const replay = await findReplay();
      if (replay) return replay;
    }
    throw err;
  }
}

/* ------------------------------ Admin decisions ---------------------------- */

export async function approveBooking(ctx: ActionContext, id: string, note?: string) {
  const bookingId = await withTransaction(async (session) => {
    const booking = await loadForUpdate(id, session);
    if (booking.status !== 'PENDING') {
      throw new AppError('INVALID_TRANSITION', `Only pending requests can be approved (this one is ${booking.status})`);
    }
    if (booking.start.getTime() <= Date.now()) {
      throw new AppError('VALIDATION_ERROR', 'This booking has already started and can no longer be approved');
    }
    const resource = await Resource.findById(booking.resource).session(session).lean();
    if (!resource || resource.status !== 'ACTIVE') {
      throw new AppError('RESOURCE_UNAVAILABLE', 'The resource is no longer available for booking');
    }
    if (!booking.holdsSlots) {
      // An override request (or a re-hold): it may be approved normally only if the
      // slots are free now. Otherwise the admin must use the explicit override flow.
      const locks = await findLocksInRange(booking.resource, booking.start, booking.end, session);
      if (locks.length > 0) {
        throw new AppError(
          'SLOT_CONFLICT',
          'The requested slots are still held by other bookings. Use the priority override flow to displace them.',
        );
      }
      await acquireSlots(
        { resourceId: booking.resource, start: booking.start, end: booking.end, owner: { kind: 'BOOKING', bookingId: booking._id } },
        session,
      );
    }
    const updated = await transitionBooking(
      session,
      booking,
      'APPROVED',
      { by: ctx.user._id, reason: note || 'Approved' },
      { holdsSlots: true, decidedBy: ctx.user._id, decidedAt: new Date(), decisionReason: note ?? '' },
    );
    await notify(
      [
        {
          user: booking.requestedBy,
          type: 'BOOKING_APPROVED',
          title: `Booking ${booking.reference} approved`,
          message: `"${booking.title}" on ${formatIstDateTime(booking.start)} is confirmed.`,
          booking: booking._id,
        },
      ],
      session,
    );
    await recordAudit(
      {
        actor: ctx.user,
        action: 'BOOKING_APPROVED',
        entityType: 'Booking',
        entityId: booking._id,
        reason: note ?? '',
        before: snapshot(booking),
        after: snapshot(updated),
        requestId: ctx.requestId,
      },
      session,
    );
    return booking._id;
  });
  return (await loadBookingDto(bookingId))!;
}

export async function rejectBooking(ctx: ActionContext, id: string, reason: string) {
  const bookingId = await withTransaction(async (session) => {
    const booking = await loadForUpdate(id, session);
    if (booking.status !== 'PENDING') {
      throw new AppError('INVALID_TRANSITION', `Only pending requests can be rejected (this one is ${booking.status})`);
    }
    await releaseBookingSlots(booking._id, session);
    const updated = await transitionBooking(
      session,
      booking,
      'REJECTED',
      { by: ctx.user._id, reason },
      { holdsSlots: false, decidedBy: ctx.user._id, decidedAt: new Date(), decisionReason: reason },
    );
    await notify(
      [
        {
          user: booking.requestedBy,
          type: 'BOOKING_REJECTED',
          title: `Booking ${booking.reference} rejected`,
          message: `"${booking.title}" was not approved. Reason: ${reason}`,
          booking: booking._id,
        },
      ],
      session,
    );
    await recordAudit(
      {
        actor: ctx.user,
        action: 'BOOKING_REJECTED',
        entityType: 'Booking',
        entityId: booking._id,
        reason,
        before: snapshot(booking),
        after: snapshot(updated),
        requestId: ctx.requestId,
      },
      session,
    );
    return booking._id;
  });
  return (await loadBookingDto(bookingId))!;
}

export async function cancelBooking(ctx: ActionContext, id: string, reason: string) {
  const bookingId = await withTransaction(async (session) => {
    const booking = await loadForUpdate(id, session);
    if (!canViewBooking(ctx.user, booking)) throw notFound('Booking');
    if (!canManageBooking(ctx.user, booking)) {
      throw forbidden('Only the requester or an administrator can cancel this booking');
    }
    if (!['PENDING', 'APPROVED', 'DISPLACED'].includes(booking.status)) {
      throw new AppError('INVALID_TRANSITION', `A ${booking.status.toLowerCase()} booking cannot be cancelled`);
    }
    if (booking.status !== 'DISPLACED' && booking.start.getTime() <= Date.now()) {
      throw new AppError('VALIDATION_ERROR', 'A booking that has already started cannot be cancelled');
    }
    await releaseBookingSlots(booking._id, session);
    const updated = await transitionBooking(
      session,
      booking,
      'CANCELLED',
      { by: ctx.user._id, reason },
      { holdsSlots: false, decisionReason: reason },
    );
    if (!booking.requestedBy.equals(ctx.user._id)) {
      await notify(
        [
          {
            user: booking.requestedBy,
            type: 'BOOKING_CANCELLED',
            title: `Booking ${booking.reference} cancelled`,
            message: `"${booking.title}" was cancelled by an administrator. Reason: ${reason}`,
            booking: booking._id,
          },
        ],
        session,
      );
    } else {
      await notify(
        [
          {
            user: booking.requestedBy,
            type: 'BOOKING_CANCELLED',
            title: `Booking ${booking.reference} cancelled`,
            message: `You cancelled "${booking.title}". The slots have been released.`,
            booking: booking._id,
          },
        ],
        session,
      );
    }
    await recordAudit(
      {
        actor: ctx.user,
        action: 'BOOKING_CANCELLED',
        entityType: 'Booking',
        entityId: booking._id,
        reason,
        before: snapshot(booking),
        after: snapshot(updated),
        requestId: ctx.requestId,
      },
      session,
    );
    return booking._id;
  });
  return (await loadBookingDto(bookingId))!;
}
