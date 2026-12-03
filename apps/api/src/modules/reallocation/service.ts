import { formatIstDateTime, type ReallocationSuggestionsDto } from '@intellireserve/shared';
import { Types } from 'mongoose';
import { withTransaction } from '../../lib/db.js';
import { AppError, forbidden, notFound } from '../../lib/errors.js';
import type { AuthUser } from '../../middleware/auth.js';
import { Booking, Resource, SlotLock, type BuildingDoc } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { loadBookingDto } from '../bookings/mapper.js';
import { acquireSlots } from '../bookings/occupancy.js';
import { checkResourceFit } from '../bookings/rules.js';
import { canManageBooking, canViewBooking } from '../bookings/service.js';
import { newBookingReference, transitionBooking, type ActionContext } from '../bookings/transition.js';
import { notify } from '../notifications/service.js';
import { toResourceDto, type PopulatedResource } from '../resources/mapper.js';
import { rankCandidates, type Candidate, type Requirement } from './ranking.js';
import { trailingUtilization } from './utilization.js';

const SUGGESTABLE = ['DISPLACED', 'PENDING', 'APPROVED'];

/**
 * Rank alternative resources for a booking. Suggestions are advisory: nothing is
 * reserved until the coordinator accepts one, and acceptance re-validates.
 *
 * Cost: one query for active resources (R), one for slot locks inside the booking
 * window, one aggregation for utilisation; ranking is O(R log R).
 */
export async function suggestAlternatives(
  user: AuthUser,
  bookingId: string,
  limit = 5,
): Promise<ReallocationSuggestionsDto> {
  if (!Types.ObjectId.isValid(bookingId)) throw notFound('Booking');
  const booking = await Booking.findById(bookingId).lean();
  if (!booking || !canViewBooking(user, booking)) throw notFound('Booking');
  if (!SUGGESTABLE.includes(booking.status)) {
    throw new AppError('INVALID_TRANSITION', `Alternatives are not available for a ${booking.status.toLowerCase()} booking`);
  }

  const origin = await Resource.findById(booking.resource).populate<{ building: BuildingDoc }>('building').lean();
  if (!origin) throw notFound('Resource');

  const resources = (await Resource.find({ status: 'ACTIVE' })
    .populate<{ building: BuildingDoc }>('building')
    .lean()) as unknown as PopulatedResource[];

  const occupiedIds = new Set(
    (
      await SlotLock.distinct('resource', {
        resource: { $in: resources.map((r) => r._id) },
        slot: { $gte: booking.start, $lt: booking.end },
        booking: { $ne: booking._id },
      })
    ).map((id: Types.ObjectId) => id.toString()),
  );
  const utilization = await trailingUtilization(resources);

  const requirement: Requirement = {
    start: booking.start,
    end: booking.end,
    attendees: booking.attendees,
    requiredFacilities: booking.requiredFacilities,
    accessibilityRequired: booking.accessibilityRequired,
    originResourceId: origin._id.toString(),
    origin: {
      buildingId: origin.building._id.toString(),
      buildingPosition: origin.building.position,
      wing: origin.wing,
      floor: origin.floor,
    },
  };
  const candidates: Candidate[] = resources.map((r) => ({
    id: r._id.toString(),
    code: r.code,
    name: r.name,
    status: r.status,
    capacity: r.capacity,
    facilities: r.facilities,
    accessibility: r.accessibility,
    operatingHours: r.operatingHours,
    location: {
      buildingId: r.building._id.toString(),
      buildingPosition: r.building.position,
      wing: r.wing,
      floor: r.floor,
    },
    occupied: occupiedIds.has(r._id.toString()),
    utilizationRate: utilization.get(r._id.toString()) ?? 0,
  }));

  const result = rankCandidates(requirement, candidates, limit);
  const byId = new Map(resources.map((r) => [r._id.toString(), r]));
  return {
    booking: (await loadBookingDto(booking._id))!,
    evaluatedCount: result.evaluated,
    eligibleCount: result.eligible,
    rejectedByConstraint: result.rejectedByConstraint as Record<string, number>,
    candidates: result.ranked.map((r) => ({
      rank: r.rank,
      resource: toResourceDto(byId.get(r.candidate.id)!),
      score: r.score,
      components: r.components,
      weighted: r.weighted,
      utilizationRate: Math.round(r.candidate.utilizationRate * 10_000) / 10_000,
      explanation: r.explanation,
    })),
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Accept an alternative for a displaced booking. Everything is re-validated at
 * acceptance time inside one transaction: a suggestion is never a reservation.
 * The original booking becomes REALLOCATED (kept for history) and a new booking
 * is created on the new resource with the status the original had before it was
 * displaced. If another coordinator grabbed the room first, the slot-lock insert
 * fails and the caller gets SLOT_CONFLICT.
 */
export async function acceptReallocation(ctx: ActionContext, bookingId: string, resourceId: string) {
  const newId = await withTransaction(async (session) => {
    if (!Types.ObjectId.isValid(bookingId)) throw notFound('Booking');
    const original = await Booking.findById(bookingId).session(session).lean();
    if (!original || !canViewBooking(ctx.user, original)) throw notFound('Booking');
    if (!canManageBooking(ctx.user, original)) {
      throw forbidden('Only the requester or an administrator can accept an alternative');
    }
    if (original.status !== 'DISPLACED') {
      throw new AppError('INVALID_TRANSITION', `Only displaced bookings can be reallocated (this one is ${original.status})`);
    }
    if (original.start.getTime() <= Date.now()) {
      throw new AppError('VALIDATION_ERROR', 'This booking has already started');
    }
    if (original.resource.toString() === resourceId) {
      throw new AppError('VALIDATION_ERROR', 'Choose a different resource from the original one');
    }
    const resource = await Resource.findById(resourceId).session(session).lean();
    if (!resource) throw notFound('Resource');
    const fit = checkResourceFit(resource, original);
    if (!fit.ok) throw new AppError(fit.code, fit.message, { constraint: fit.constraint });

    const newStatus = original.statusBeforeDisplacement === 'APPROVED' ? 'APPROVED' : 'PENDING';
    const newBookingId = new Types.ObjectId();
    const now = new Date();
    await Booking.create(
      [
        {
          _id: newBookingId,
          reference: newBookingReference(),
          resource: resource._id,
          title: original.title,
          purpose: original.purpose,
          department: original.department,
          requestedBy: original.requestedBy,
          attendees: original.attendees,
          requiredFacilities: original.requiredFacilities,
          accessibilityRequired: original.accessibilityRequired,
          priority: original.priority,
          priorityJustification: original.priorityJustification,
          status: newStatus,
          start: original.start,
          end: original.end,
          holdsSlots: true,
          reallocatedFrom: original._id,
          decidedBy: newStatus === 'APPROVED' ? original.decidedBy : null,
          decidedAt: newStatus === 'APPROVED' ? original.decidedAt : null,
          history: [
            {
              at: now,
              from: null,
              to: newStatus,
              by: ctx.user._id,
              reason: `Reallocated from ${original.reference}`,
            },
          ],
        },
      ],
      { session },
    );
    await acquireSlots(
      { resourceId: resource._id, start: original.start, end: original.end, owner: { kind: 'BOOKING', bookingId: newBookingId } },
      session,
    ).catch((err) => {
      if (err instanceof AppError && err.code === 'SLOT_CONFLICT') {
        throw new AppError('SLOT_CONFLICT', `${resource.name} is no longer available for this time. Please pick another alternative.`);
      }
      throw err;
    });
    await transitionBooking(
      session,
      original,
      'REALLOCATED',
      { by: ctx.user._id, reason: `Moved to ${resource.name}` },
      { reallocatedTo: newBookingId },
    );
    await notify(
      [
        {
          user: original.requestedBy,
          type: 'BOOKING_REALLOCATED',
          title: `Booking moved to ${resource.name}`,
          message: `"${original.title}" on ${formatIstDateTime(original.start)} is now in ${resource.name} (${newStatus === 'APPROVED' ? 'confirmed' : 'awaiting approval'}).`,
          booking: newBookingId,
        },
      ],
      session,
    );
    await recordAudit(
      {
        actor: ctx.user,
        action: 'BOOKING_REALLOCATED',
        entityType: 'Booking',
        entityId: original._id,
        before: { status: 'DISPLACED', resource: original.resource.toString() },
        after: { status: 'REALLOCATED', newBooking: newBookingId.toString(), resource: resource._id.toString(), newStatus },
        requestId: ctx.requestId,
      },
      session,
    );
    return newBookingId;
  });
  return (await loadBookingDto(newId))!;
}

/**
 * After a displacement commits, tell each affected coordinator how many
 * alternatives currently exist. Best-effort and outside the transaction: the
 * displacement notification itself was written atomically with the override.
 */
export async function announceAlternatives(user: AuthUser, bookingIds: Types.ObjectId[]) {
  const summaries: Array<{ bookingId: string; candidates: ReallocationSuggestionsDto['candidates'] }> = [];
  for (const id of bookingIds) {
    const suggestions = await suggestAlternatives(user, id.toString(), 3);
    const booking = suggestions.booking;
    summaries.push({ bookingId: booking.id, candidates: suggestions.candidates });
    const top = suggestions.candidates[0];
    await notify([
      {
        user: booking.requestedBy.id,
        type: 'REALLOCATION_AVAILABLE',
        title: suggestions.eligibleCount
          ? `${suggestions.eligibleCount} alternative room${suggestions.eligibleCount > 1 ? 's' : ''} available`
          : 'No alternative rooms available right now',
        message: top
          ? `Best match for "${booking.title}": ${top.resource.name} (score ${top.score.toFixed(2)}). Review and accept an alternative from the booking page.`
          : `No room currently satisfies the requirements of "${booking.title}". You can cancel it or check again later.`,
        booking: new Types.ObjectId(booking.id),
      },
    ]);
  }
  return summaries;
}
