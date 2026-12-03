import { istDayBounds, todayIst, type DashboardSummaryDto } from '@intellireserve/shared';
import { Router } from 'express';
import { ok } from '../../lib/http.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { Booking, MaintenanceBlock, Notification, Resource } from '../../models/index.js';
import { BOOKING_POPULATE, toBookingDto, type PopulatedBooking } from '../bookings/mapper.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const dto = (docs: unknown[]) => docs.map((d) => toBookingDto(d as PopulatedBooking));

dashboardRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const now = new Date();
  const today = istDayBounds(todayIst(now));
  let summary: DashboardSummaryDto;

  if (user.role === 'ADMIN') {
    const [pending, overrides, displaced, todayCount, active, maintenance, attention, upcoming] = await Promise.all([
      Booking.countDocuments({ status: 'PENDING' }),
      Booking.countDocuments({ status: 'PENDING', isOverrideRequest: true }),
      Booking.countDocuments({ status: 'DISPLACED' }),
      Booking.countDocuments({ status: { $in: ['APPROVED', 'COMPLETED'] }, start: { $gte: today.start, $lt: today.end } }),
      Resource.countDocuments({ status: 'ACTIVE' }),
      // Rooms out of service now: flagged MAINTENANCE, or covered by an active maintenance block.
      Promise.all([
        Resource.distinct('_id', { status: 'MAINTENANCE' }),
        MaintenanceBlock.distinct('resource', { status: 'ACTIVE', start: { $lte: now }, end: { $gt: now } }),
      ]).then(([flagged, blocked]) => new Set([...flagged, ...blocked].map(String)).size),
      Booking.find({ status: 'PENDING' }).sort({ isOverrideRequest: -1, start: 1 }).limit(6).populate(BOOKING_POPULATE).lean(),
      Booking.find({ status: 'APPROVED', end: { $gt: now }, start: { $lt: new Date(today.end.getTime() + 6 * 86_400_000) } }).sort({ start: 1 }).limit(8).populate(BOOKING_POPULATE).lean(),
    ]);
    summary = {
      role: user.role,
      counts: { pending, overrides, displaced, todayCount, activeResources: active, inMaintenance: maintenance },
      attention: dto(attention),
      upcoming: dto(upcoming),
    };
  } else if (user.role === 'COORDINATOR') {
    const mine = { requestedBy: user._id };
    const [pending, upcomingCount, displaced, unread, attention, upcoming] = await Promise.all([
      Booking.countDocuments({ ...mine, status: 'PENDING' }),
      Booking.countDocuments({ ...mine, status: 'APPROVED', start: { $gt: now } }),
      Booking.countDocuments({ ...mine, status: 'DISPLACED' }),
      Notification.countDocuments({ user: user._id, readAt: null }),
      Booking.find({ ...mine, status: { $in: ['DISPLACED', 'PENDING'] } }).sort({ status: 1, start: 1 }).limit(6).populate(BOOKING_POPULATE).lean(),
      Booking.find({ ...mine, status: 'APPROVED', end: { $gt: now } }).sort({ start: 1 }).limit(6).populate(BOOKING_POPULATE).lean(),
    ]);
    summary = {
      role: user.role,
      counts: { pending, upcoming: upcomingCount, displaced, unread },
      attention: dto(attention),
      upcoming: dto(upcoming),
    };
  } else {
    const deptFilter = user.departmentId ? { department: user.departmentId } : { _id: null };
    const [todayCount, active, upcoming] = await Promise.all([
      Booking.countDocuments({ status: { $in: ['APPROVED', 'COMPLETED'] }, start: { $gte: today.start, $lt: today.end } }),
      Resource.countDocuments({ status: 'ACTIVE' }),
      Booking.find({ ...deptFilter, status: 'APPROVED', end: { $gt: now } }).sort({ start: 1 }).limit(8).populate(BOOKING_POPULATE).lean(),
    ]);
    // Faculty have read-only access: strip request details they are not entitled to.
    const restricted = dto(upcoming).map((b) => ({ ...b, purpose: '', priorityJustification: '', history: [], restricted: true }));
    summary = { role: user.role, counts: { todayCount, activeResources: active }, attention: [], upcoming: restricted };
  }
  ok(res, summary);
});
