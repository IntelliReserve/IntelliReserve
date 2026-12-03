import { analyticsRangeSchema, daysBetween, formatIstDateTime, istDayBounds } from '@intellireserve/shared';
import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { Booking } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { BOOKING_POPULATE, toBookingDto, type PopulatedBooking } from '../bookings/mapper.js';
import { demandForecast } from '../forecast/service.js';
import { toCsv } from './csv.js';
import { analyticsOverview } from './service.js';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth, requireRole('ADMIN'));

const MAX_RANGE_DAYS = 366;

function parseRange(query: unknown) {
  const range = parse(analyticsRangeSchema, query);
  if (daysBetween(range.from, range.to) + 1 > MAX_RANGE_DAYS) {
    throw new AppError('VALIDATION_ERROR', `The range can span at most ${MAX_RANGE_DAYS} days`);
  }
  return range;
}

analyticsRouter.get('/overview', async (req, res) => {
  const { from, to } = parseRange(req.query);
  ok(res, await analyticsOverview(from, to));
});

analyticsRouter.get('/forecast', async (_req, res) => {
  ok(res, await demandForecast());
});

const exportSchema = z.object({ report: z.enum(['bookings', 'utilization']) });

analyticsRouter.get('/export', async (req, res) => {
  const { from, to } = parseRange(req.query);
  const { report } = parse(exportSchema, req.query);
  let csv: string;
  if (report === 'bookings') {
    const docs = await Booking.find({ start: { $gte: istDayBounds(from).start, $lt: istDayBounds(to).end } })
      .sort({ start: 1 })
      .limit(20_000)
      .populate(BOOKING_POPULATE)
      .lean();
    const rows = docs.map((d) => toBookingDto(d as unknown as PopulatedBooking));
    csv = toCsv(
      ['Reference', 'Title', 'Resource', 'Building', 'Department', 'Requested by', 'Start (IST)', 'End (IST)', 'Attendees', 'Priority', 'Status', 'Override request'],
      rows.map((b) => [
        b.reference,
        b.title,
        `${b.resource.code} ${b.resource.name}`,
        b.resource.building.name,
        b.department?.code ?? '',
        b.requestedBy.name,
        formatIstDateTime(b.start),
        formatIstDateTime(b.end),
        b.attendees,
        b.priority,
        b.status,
        b.isOverrideRequest ? 'yes' : 'no',
      ]),
    );
  } else {
    const overview = await analyticsOverview(from, to);
    csv = toCsv(
      ['Resource code', 'Resource', 'Booked hours', 'Open hours', 'Utilisation'],
      overview.utilizationByResource.map((u) => [u.code, u.name, u.bookedHours, u.availableHours, u.utilization]),
    );
  }
  if (!req.app.locals.demoReadOnly) await recordAudit({
    actor: currentUser(req),
    action: 'REPORT_EXPORTED',
    entityType: 'User',
    entityId: currentUser(req)._id,
    after: { report, from, to },
    requestId: req.id ? String(req.id) : null,
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="intellireserve-${report}-${from}-to-${to}.csv"`);
  res.send(csv);
});
