/**
 * Administrator analytics. Every metric is defined precisely here and in
 * docs/API_DOCUMENTATION.md; all values come from stored records via MongoDB
 * aggregation pipelines. A range is a set of IST calendar dates [from, to].
 */
import { daysBetween, istDayBounds, TIMEZONE, type AnalyticsOverviewDto, type BookingStatus } from '@intellireserve/shared';
import type { Types } from 'mongoose';
import { Booking, Resource } from '../../models/index.js';
import { openMinutesInWindow } from '../reallocation/utilization.js';

/** Booking states that represent real, scheduled use of a room. */
export const USED_STATUSES: BookingStatus[] = ['APPROVED', 'COMPLETED'];

const round = (v: number, digits = 4) => Math.round(v * 10 ** digits) / 10 ** digits;
const ratio = (num: number, den: number) => (den > 0 ? round(num / den) : null);

export async function analyticsOverview(fromDate: string, toDate: string): Promise<AnalyticsOverviewDto> {
  const from = istDayBounds(fromDate).start;
  const to = istDayBounds(toDate).end;
  const rangeDays = daysBetween(fromDate, toDate) + 1;

  /** Requests: bookings created in the range by a person (excludes rows created by reallocation). */
  const requestMatch = { createdAt: { $gte: from, $lt: to }, reallocatedFrom: null };
  /** Usage: approved/completed bookings whose start falls in the range. */
  const usageMatch = { status: { $in: USED_STATUSES }, start: { $gte: from, $lt: to } };

  const [requestFacets] = await Booking.aggregate<{
    total: Array<{ n: number }>;
    approvedEver: Array<{ n: number }>;
    byStatus: Array<{ _id: BookingStatus; n: number }>;
    overrides: Array<{ n: number }>;
    trend: Array<{ _id: string; requests: number; approved: number }>;
  }>([
    { $match: requestMatch },
    {
      $facet: {
        total: [{ $count: 'n' }],
        // "Approved" = requests that were approved at some point (history contains APPROVED),
        // so a later displacement or completion does not hide the approval.
        approvedEver: [{ $match: { 'history.to': 'APPROVED' } }, { $count: 'n' }],
        byStatus: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
        overrides: [{ $match: { isOverrideRequest: true } }, { $count: 'n' }],
        trend: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TIMEZONE } },
              requests: { $sum: 1 },
              approved: { $sum: { $cond: [{ $in: ['APPROVED', '$history.to'] }, 1, 0] } },
            },
          },
          { $sort: { _id: 1 } },
        ],
      },
    },
  ]);

  const [displacement] = await Booking.aggregate<{ displaced: number; reallocated: number }>([
    { $match: { displacedAt: { $gte: from, $lt: to } } },
    {
      $group: {
        _id: null,
        displaced: { $sum: 1 },
        reallocated: { $sum: { $cond: [{ $eq: ['$status', 'REALLOCATED'] }, 1, 0] } },
      },
    },
  ]);

  const pendingNow = await Booking.countDocuments({ status: 'PENDING' });

  const perResource = await Booking.aggregate<{
    _id: Types.ObjectId;
    bookings: number;
    minutes: number;
    attendees: number;
  }>([
    { $match: usageMatch },
    {
      $group: {
        _id: '$resource',
        bookings: { $sum: 1 },
        minutes: { $sum: { $divide: [{ $subtract: ['$end', '$start'] }, 60_000] } },
        attendees: { $sum: '$attendees' },
      },
    },
  ]);

  const perDepartment = await Booking.aggregate<{
    _id: Types.ObjectId | null;
    bookings: number;
    minutes: number;
    dept: Array<{ code: string; name: string }>;
  }>([
    { $match: usageMatch },
    {
      $group: {
        _id: '$department',
        bookings: { $sum: 1 },
        minutes: { $sum: { $divide: [{ $subtract: ['$end', '$start'] }, 60_000] } },
      },
    },
    { $lookup: { from: 'departments', localField: '_id', foreignField: '_id', as: 'dept' } },
    { $sort: { minutes: -1 } },
  ]);

  // Peak hours: expand each used booking into its 30-minute slots and count by IST hour.
  const peak = await Booking.aggregate<{ _id: number; slots: number }>([
    { $match: usageMatch },
    {
      $project: {
        start: 1,
        slotCount: { $toInt: { $divide: [{ $subtract: ['$end', '$start'] }, 1_800_000] } },
      },
    },
    { $project: { start: 1, idx: { $range: [0, '$slotCount'] } } },
    { $unwind: '$idx' },
    {
      $project: {
        hour: { $hour: { date: { $add: ['$start', { $multiply: ['$idx', 1_800_000] }] }, timezone: TIMEZONE } },
      },
    },
    { $group: { _id: '$hour', slots: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);

  const resources = await Resource.find({ status: { $ne: 'INACTIVE' } })
    .select('code name capacity operatingHours')
    .lean();
  const usageById = new Map(perResource.map((r) => [r._id.toString(), r]));

  let totalBooked = 0;
  let totalAvailable = 0;
  let seatsOffered = 0;
  let seatsUsed = 0;
  const utilizationByResource = resources.map((r) => {
    const usage = usageById.get(r._id.toString());
    const bookedMinutes = usage?.minutes ?? 0;
    const availableMinutes = openMinutesInWindow(r.operatingHours, fromDate, rangeDays);
    totalBooked += bookedMinutes;
    totalAvailable += availableMinutes;
    if (usage) {
      seatsUsed += usage.attendees;
      seatsOffered += usage.bookings * r.capacity;
    }
    return {
      resourceId: r._id.toString(),
      code: r.code,
      name: r.name,
      bookedHours: round(bookedMinutes / 60, 2),
      availableHours: round(availableMinutes / 60, 2),
      utilization: availableMinutes > 0 ? round(bookedMinutes / availableMinutes) : 0,
    };
  });
  utilizationByResource.sort((a, b) => b.utilization - a.utilization || a.code.localeCompare(b.code));

  const resourceById = new Map(resources.map((r) => [r._id.toString(), r]));
  const topResources = [...perResource]
    .sort((a, b) => b.bookings - a.bookings || b.minutes - a.minutes)
    .slice(0, 8)
    .map((r) => {
      const res = resourceById.get(r._id.toString());
      return {
        resourceId: r._id.toString(),
        code: res?.code ?? '—',
        name: res?.name ?? 'Retired resource',
        bookings: r.bookings,
        bookedHours: round(r.minutes / 60, 2),
      };
    });

  const statusCount = (s: BookingStatus) => requestFacets?.byStatus.find((b) => b._id === s)?.n ?? 0;
  const approved = requestFacets?.approvedEver[0]?.n ?? 0;
  const rejected = statusCount('REJECTED');
  const displaced = displacement?.displaced ?? 0;
  const reallocated = displacement?.reallocated ?? 0;

  return {
    range: { from: fromDate, to: toDate },
    totals: {
      requests: requestFacets?.total[0]?.n ?? 0,
      approved,
      pendingNow,
      rejected,
      cancelled: statusCount('CANCELLED'),
      displaced,
      reallocated,
      overrideRequests: requestFacets?.overrides[0]?.n ?? 0,
    },
    approvalRate: ratio(approved, approved + rejected),
    reallocationAcceptanceRate: ratio(reallocated, displaced),
    capacityEfficiency: ratio(seatsUsed, seatsOffered),
    overallUtilization: ratio(totalBooked, totalAvailable),
    utilizationByResource,
    peakHours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      bookedSlots: peak.find((p) => p._id === hour)?.slots ?? 0,
    })).filter((p) => p.bookedSlots > 0 || (p.hour >= 8 && p.hour <= 20)),
    trend: (requestFacets?.trend ?? []).map((t) => ({ date: t._id, requests: t.requests, approved: t.approved })),
    topResources,
    departmentUsage: perDepartment.map((d) => ({
      departmentId: d._id ? d._id.toString() : null,
      code: d.dept[0]?.code ?? 'N/A',
      name: d.dept[0]?.name ?? 'No department',
      bookings: d.bookings,
      bookedHours: round(d.minutes / 60, 2),
    })),
    statusBreakdown: (requestFacets?.byStatus ?? [])
      .map((s) => ({ status: s._id, count: s.n }))
      .sort((a, b) => b.count - a.count),
  };
}
