import {
  addDays,
  availabilityQuerySchema,
  istDayBounds,
  type AvailabilityDto,
  type OccupancyBlockDto,
} from '@intellireserve/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { ok, parse } from '../../lib/http.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { Booking, MaintenanceBlock, Resource, type BuildingDoc } from '../../models/index.js';
import { canViewBooking } from '../bookings/service.js';
import { toResourceDto, type PopulatedResource } from '../resources/mapper.js';

export const availabilityRouter = Router();
availabilityRouter.use(requireAuth);

const MAX_RESOURCES = 120;

/**
 * Schedule grid data for 1–7 IST days: resources plus their occupied blocks.
 * Three indexed queries regardless of range size (resources, bookings that hold
 * slots in the window, maintenance blocks in the window).
 */
availabilityRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const q = parse(availabilityQuerySchema, req.query);
  const from = istDayBounds(q.date).start;
  const lastDate = addDays(q.date, q.days - 1);
  const to = istDayBounds(lastDate).end;

  const resourceFilter: Record<string, unknown> = { status: { $ne: 'INACTIVE' } };
  if (q.buildingId) resourceFilter.building = q.buildingId;
  if (q.type) resourceFilter.type = q.type;
  if (q.resourceId) resourceFilter._id = q.resourceId;
  if (q.minCapacity) resourceFilter.capacity = { $gte: q.minCapacity };
  const resources = (await Resource.find(resourceFilter)
    .populate<{ building: BuildingDoc }>('building')
    .lean()) as unknown as PopulatedResource[];
  resources.sort((a, b) => a.building.code.localeCompare(b.building.code) || a.code.localeCompare(b.code));
  const visible = resources.slice(0, MAX_RESOURCES);
  const ids = visible.map((r) => r._id);

  const [bookings, maintenance] = await Promise.all([
    Booking.find({
      resource: { $in: ids },
      holdsSlots: true,
      status: { $in: ['PENDING', 'APPROVED', 'COMPLETED'] },
      start: { $lt: to },
      end: { $gt: from },
    })
      .select('resource title status priority start end requestedBy department')
      .populate<{ department: { _id: Types.ObjectId; code: string } | null }>('department', 'code')
      .lean(),
    MaintenanceBlock.find({ resource: { $in: ids }, status: 'ACTIVE', start: { $lt: to }, end: { $gt: from } }).lean(),
  ]);

  const blocks = new Map<string, OccupancyBlockDto[]>(ids.map((id) => [id.toString(), []]));
  for (const b of bookings) {
    const canView = canViewBooking(user, { requestedBy: b.requestedBy, department: b.department?._id ?? null });
    const publicDetails = canView || b.status !== 'PENDING';
    blocks.get(b.resource.toString())!.push({
      kind: 'BOOKING',
      id: b._id.toString(),
      start: b.start.toISOString(),
      end: b.end.toISOString(),
      status: b.status,
      title: publicDetails ? b.title : 'Tentative hold',
      department: b.department?.code ?? null,
      priority: b.priority,
      canView,
    });
  }
  for (const m of maintenance) {
    blocks.get(m.resource.toString())!.push({
      kind: 'MAINTENANCE',
      id: m._id.toString(),
      start: m.start.toISOString(),
      end: m.end.toISOString(),
      status: 'MAINTENANCE',
      title: m.reason,
      department: null,
      priority: null,
      canView: user.role === 'ADMIN',
    });
  }

  const days = Array.from({ length: q.days }, (_, i) => addDays(q.date, i));
  const data: AvailabilityDto = {
    from: from.toISOString(),
    to: to.toISOString(),
    days,
    resources: visible.map((r) => ({
      resource: toResourceDto(r),
      blocks: blocks.get(r._id.toString())!.sort((a, b) => a.start.localeCompare(b.start)),
    })),
  };
  ok(res, data);
});
