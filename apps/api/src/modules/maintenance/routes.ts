import {
  BOOKING_LIMITS,
  formatIstDateTime,
  istToUtc,
  maintenanceSchema,
  objectIdSchema,
  type MaintenanceDto,
} from '@intellireserve/shared';
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { withTransaction } from '../../lib/db.js';
import { AppError, notFound } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { Booking, MaintenanceBlock, Resource, type MaintenanceDoc } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { loadBookingDtos } from '../bookings/mapper.js';
import { acquireSlots, findLocksInRange, releaseMaintenanceSlots } from '../bookings/occupancy.js';
import { displaceBookings, type ActionContext } from '../bookings/transition.js';
import { announceAlternatives } from '../reallocation/service.js';

export const maintenanceRouter = Router();
maintenanceRouter.use(requireAuth);

const ctxOf = (req: Request): ActionContext => ({ user: currentUser(req), requestId: req.id ? String(req.id) : null });

type PopulatedMaintenance = Omit<MaintenanceDoc, 'resource' | 'createdBy'> & {
  resource: { _id: Types.ObjectId; code: string; name: string };
  createdBy: { _id: Types.ObjectId; name: string } | null;
};

function toDto(m: PopulatedMaintenance): MaintenanceDto {
  return {
    id: m._id.toString(),
    resource: { id: m.resource._id.toString(), code: m.resource.code, name: m.resource.name },
    start: m.start.toISOString(),
    end: m.end.toISOString(),
    reason: m.reason,
    status: m.status,
    createdBy: m.createdBy ? { id: m.createdBy._id.toString(), name: m.createdBy.name } : null,
    createdAt: m.createdAt.toISOString(),
  };
}

maintenanceRouter.get('/', async (req, res) => {
  const q = parse(
    z.object({
      resourceId: objectIdSchema.optional(),
      includePast: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    }),
    req.query,
  );
  const filter: Record<string, unknown> = { status: 'ACTIVE' };
  if (q.resourceId) filter.resource = q.resourceId;
  if (!q.includePast) filter.end = { $gt: new Date() };
  const items = await MaintenanceBlock.find(filter)
    .sort({ start: 1 })
    .limit(200)
    .populate('resource', 'code name')
    .populate('createdBy', 'name')
    .lean();
  ok(res, items.map((m) => toDto(m as unknown as PopulatedMaintenance)));
});

const createSchema = maintenanceSchema.and(z.object({ displaceConflicts: z.boolean().default(false) }));

/**
 * Schedule maintenance. The block acquires slot locks exactly like a booking, so
 * it can never silently overlap a reservation. If bookings already hold the
 * slots, the request fails and lists them — unless the administrator explicitly
 * asks to displace them, in which case they are displaced (not cancelled) and
 * their owners are notified and offered alternatives.
 */
maintenanceRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const ctx = ctxOf(req);
  const input = parse(createSchema, req.body);
  const start = istToUtc(input.startDate, input.startTime);
  const end = istToUtc(input.endDate, input.endTime);
  if (end.getTime() - start.getTime() > BOOKING_LIMITS.maxMaintenanceDays * 86_400_000) {
    throw new AppError('VALIDATION_ERROR', `Maintenance can last at most ${BOOKING_LIMITS.maxMaintenanceDays} days`);
  }
  if (end.getTime() <= Date.now()) throw new AppError('VALIDATION_ERROR', 'Maintenance must end in the future');
  const resource = await Resource.findById(input.resourceId).lean();
  if (!resource) throw notFound('Resource');

  const outcome = await withTransaction(async (session) => {
    const locks = await findLocksInRange(resource._id, start, end, session);
    if (locks.some((l) => l.kind === 'MAINTENANCE')) {
      throw new AppError('SLOT_CONFLICT', 'This overlaps an existing maintenance block');
    }
    const bookingIds = [...new Set(locks.map((l) => l.booking!.toString()))];
    let displacedIds: Types.ObjectId[] = [];
    if (bookingIds.length > 0) {
      if (!input.displaceConflicts) {
        const affected = await loadBookingDtos(bookingIds, session);
        throw new AppError(
          'SLOT_CONFLICT',
          `${affected.length} booking(s) overlap this maintenance window`,
          { bookings: affected.map((b) => ({ id: b.id, reference: b.reference, title: b.title, start: b.start, end: b.end, status: b.status })) },
        );
      }
      const victims = await Booking.find({ _id: { $in: bookingIds } }).session(session).lean();
      const displaced = await displaceBookings(
        session,
        victims,
        {
          byBooking: null,
          reason: input.reason,
          headline: `${resource.name} is closed for maintenance from ${formatIstDateTime(start)} to ${formatIstDateTime(end)}.`,
        },
        ctx,
      );
      displacedIds = displaced.map((d) => d._id);
    }
    const blockId = new Types.ObjectId();
    await MaintenanceBlock.create(
      [{ _id: blockId, resource: resource._id, start, end, reason: input.reason, createdBy: ctx.user._id }],
      { session },
    );
    await acquireSlots({ resourceId: resource._id, start, end, owner: { kind: 'MAINTENANCE', maintenanceId: blockId } }, session);
    await recordAudit(
      {
        actor: ctx.user,
        action: 'MAINTENANCE_SCHEDULED',
        entityType: 'MaintenanceBlock',
        entityId: blockId,
        reason: input.reason,
        after: { resource: resource._id.toString(), start, end, displaced: displacedIds.map(String) },
        requestId: ctx.requestId,
      },
      session,
    );
    return { blockId, displacedIds };
  });

  await announceAlternatives(ctx.user, outcome.displacedIds);
  const block = await MaintenanceBlock.findById(outcome.blockId).populate('resource', 'code name').populate('createdBy', 'name').lean();
  res.status(201).json({ data: toDto(block as unknown as PopulatedMaintenance), meta: { displaced: outcome.displacedIds.length } });
});

maintenanceRouter.post('/:id/cancel', requireRole('ADMIN'), async (req, res) => {
  const ctx = ctxOf(req);
  const id = parse(objectIdSchema, req.params.id);
  await withTransaction(async (session) => {
    const block = await MaintenanceBlock.findOneAndUpdate(
      { _id: id, status: 'ACTIVE' },
      { $set: { status: 'CANCELLED', cancelledBy: ctx.user._id, cancelledAt: new Date() } },
      { session, new: true },
    ).lean();
    if (!block) throw notFound('Active maintenance block');
    await releaseMaintenanceSlots(block._id, session);
    await recordAudit(
      { actor: ctx.user, action: 'MAINTENANCE_CANCELLED', entityType: 'MaintenanceBlock', entityId: block._id, before: { status: 'ACTIVE' }, after: { status: 'CANCELLED' }, requestId: ctx.requestId },
      session,
    );
  });
  const block = await MaintenanceBlock.findById(id).populate('resource', 'code name').populate('createdBy', 'name').lean();
  ok(res, toDto(block as unknown as PopulatedMaintenance));
});
