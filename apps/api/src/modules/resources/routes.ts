import {
  dayOfWeek,
  istToUtc,
  objectIdSchema,
  resourceQuerySchema,
  resourceSchema,
  resourceStatusSchema,
  type ResourceInput,
} from '@intellireserve/shared';
import { Router, type Request } from 'express';
import { AppError, notFound } from '../../lib/errors.js';
import { escapeRegex, ok, pageMeta, parse } from '../../lib/http.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { Booking, Building, MaintenanceBlock, Resource, SlotLock, type BuildingDoc } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { toResourceDto, type PopulatedResource } from './mapper.js';

export const resourcesRouter = Router();
resourcesRouter.use(requireAuth);

const reqId = (req: Request) => (req.id ? String(req.id) : null);

async function loadResourceDto(id: unknown) {
  const r = await Resource.findById(id).populate<{ building: BuildingDoc }>('building').lean();
  if (!r) throw notFound('Resource');
  return toResourceDto(r as unknown as PopulatedResource);
}

resourcesRouter.get('/', async (req, res) => {
  const q = parse(resourceQuerySchema, req.query);
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  else if (!(q.includeInactive && currentUser(req).role === 'ADMIN')) filter.status = { $ne: 'INACTIVE' };
  if (q.type) filter.type = q.type;
  if (q.buildingId) filter.building = q.buildingId;
  if (q.minCapacity) filter.capacity = { $gte: q.minCapacity };
  if (q.facilities?.length) filter.facilities = { $all: q.facilities };
  if (q.accessible) filter['accessibility.wheelchairAccessible'] = true;
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: 'i' };
    filter.$or = [{ name: rx }, { code: rx }];
  }
  if (q.availableDate && q.availableStart && q.availableEnd) {
    if (q.availableStart >= q.availableEnd) throw new AppError('VALIDATION_ERROR', 'End time must be after start time');
    const start = istToUtc(q.availableDate, q.availableStart);
    const end = istToUtc(q.availableDate, q.availableEnd);
    const occupied = await SlotLock.distinct('resource', { slot: { $gte: start, $lt: end } });
    filter._id = { $nin: occupied };
    filter.status = 'ACTIVE';
    // HH:mm strings compare correctly as text, so opening hours can be filtered in the query.
    filter['operatingHours.days'] = dayOfWeek(q.availableDate);
    filter['operatingHours.open'] = { $lte: q.availableStart };
    filter['operatingHours.close'] = { $gte: q.availableEnd };
  }
  const [items, total] = await Promise.all([
    Resource.find(filter)
      .sort({ code: 1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .populate<{ building: BuildingDoc }>('building')
      .lean(),
    Resource.countDocuments(filter),
  ]);
  ok(res, items.map((r) => toResourceDto(r as unknown as PopulatedResource)), 200, pageMeta(q.page, q.pageSize, total));
});

resourcesRouter.get('/:id', async (req, res) => {
  const id = parse(objectIdSchema, req.params.id);
  const resource = await loadResourceDto(id);
  const now = new Date();
  const [maintenance, upcomingBookings] = await Promise.all([
    MaintenanceBlock.find({ resource: id, status: 'ACTIVE', end: { $gt: now } }).sort({ start: 1 }).limit(10).lean(),
    Booking.countDocuments({ resource: id, status: { $in: ['PENDING', 'APPROVED'] }, start: { $gt: now } }),
  ]);
  ok(res, {
    resource,
    upcomingBookings,
    maintenance: maintenance.map((m) => ({
      id: m._id.toString(),
      start: m.start.toISOString(),
      end: m.end.toISOString(),
      reason: m.reason,
    })),
  });
});

async function validatePlacement(input: ResourceInput) {
  const building = await Building.findById(input.buildingId).lean();
  if (!building) throw new AppError('VALIDATION_ERROR', 'Building not found');
  if (!building.wings.includes(input.wing)) {
    throw new AppError('VALIDATION_ERROR', `Wing must be one of: ${building.wings.join(', ')}`);
  }
  if (input.floor >= building.floors) {
    throw new AppError('VALIDATION_ERROR', `${building.name} has floors 0–${building.floors - 1}`);
  }
}

const toDoc = (input: ResourceInput) => {
  const { buildingId, ...rest } = input;
  return { ...rest, building: buildingId };
};

resourcesRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const input = parse(resourceSchema, req.body);
  await validatePlacement(input);
  const created = await Resource.create(toDoc(input));
  await recordAudit({ actor: currentUser(req), action: 'RESOURCE_CREATED', entityType: 'Resource', entityId: created._id, after: input, requestId: reqId(req) });
  ok(res, await loadResourceDto(created._id), 201);
});

resourcesRouter.put('/:id', requireRole('ADMIN'), async (req, res) => {
  const id = parse(objectIdSchema, req.params.id);
  const input = parse(resourceSchema, req.body);
  await validatePlacement(input);
  const before = await Resource.findById(id).lean();
  if (!before) throw notFound('Resource');
  await Resource.updateOne({ _id: id }, { $set: toDoc(input) }, { runValidators: true });
  const futureOverCapacity = await Booking.countDocuments({
    resource: id,
    status: { $in: ['PENDING', 'APPROVED'] },
    start: { $gt: new Date() },
    attendees: { $gt: input.capacity },
  });
  await recordAudit({
    actor: currentUser(req),
    action: 'RESOURCE_UPDATED',
    entityType: 'Resource',
    entityId: before._id,
    before: { ...before, _id: undefined },
    after: input,
    requestId: reqId(req),
  });
  res.json({
    data: await loadResourceDto(id),
    warnings: futureOverCapacity
      ? [`${futureOverCapacity} upcoming booking(s) expect more attendees than the new capacity`]
      : [],
  });
});

/**
 * Change operational status. Deactivation is a soft delete: the resource and all
 * of its booking history stay in the database. Closing a resource that still has
 * upcoming bookings is refused so that no booking is silently orphaned; use a
 * maintenance block (which displaces bookings explicitly) or cancel them first.
 */
resourcesRouter.patch('/:id/status', requireRole('ADMIN'), async (req, res) => {
  const id = parse(objectIdSchema, req.params.id);
  const { status, reason } = parse(resourceStatusSchema, req.body);
  const before = await Resource.findById(id).lean();
  if (!before) throw notFound('Resource');
  if (status !== 'ACTIVE') {
    const upcoming = await Booking.countDocuments({
      resource: id,
      status: { $in: ['PENDING', 'APPROVED'] },
      end: { $gt: new Date() },
    });
    if (upcoming > 0) {
      throw new AppError(
        'CONFLICT',
        `${upcoming} upcoming booking(s) still use this resource. Cancel or reallocate them, or schedule a maintenance block instead.`,
        { upcoming },
      );
    }
  }
  await Resource.updateOne({ _id: id }, { $set: { status, statusReason: status === 'ACTIVE' ? '' : reason } });
  await recordAudit({
    actor: currentUser(req),
    action: status === 'INACTIVE' ? 'RESOURCE_DEACTIVATED' : 'RESOURCE_STATUS_CHANGED',
    entityType: 'Resource',
    entityId: before._id,
    reason,
    before: { status: before.status },
    after: { status },
    requestId: reqId(req),
  });
  ok(res, await loadResourceDto(id));
});
