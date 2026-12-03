import { addDays, dayOfWeek, hhmmToMinutes, todayIst, istToUtc } from '@intellireserve/shared';
import type { Types } from 'mongoose';
import { Booking } from '../../models/index.js';

export const UTILIZATION_WINDOW_DAYS = 28;

export interface OpeningHours {
  open: string;
  close: string;
  days: number[];
}

/** Open minutes of a resource across the IST dates [fromDate, fromDate + days). */
export function openMinutesInWindow(hours: OpeningHours, fromDate: string, days: number): number {
  const perDay = Math.max(0, hhmmToMinutes(hours.close) - hhmmToMinutes(hours.open));
  let total = 0;
  for (let i = 0; i < days; i++) {
    if (hours.days.includes(dayOfWeek(addDays(fromDate, i)))) total += perDay;
  }
  return total;
}

/**
 * Utilisation rate per resource over the trailing window ending today (IST):
 * minutes of APPROVED/COMPLETED bookings starting in the window divided by the
 * resource's open minutes in the window. One aggregation for all resources.
 */
export async function trailingUtilization(
  resources: Array<{ _id: Types.ObjectId; operatingHours: OpeningHours }>,
  now: Date = new Date(),
): Promise<Map<string, number>> {
  const toDate = todayIst(now);
  const fromDate = addDays(toDate, -UTILIZATION_WINDOW_DAYS);
  const from = istToUtc(fromDate, '00:00');
  const to = istToUtc(toDate, '00:00');
  const booked = await Booking.aggregate<{ _id: Types.ObjectId; minutes: number }>([
    {
      $match: {
        resource: { $in: resources.map((r) => r._id) },
        status: { $in: ['APPROVED', 'COMPLETED'] },
        start: { $gte: from, $lt: to },
      },
    },
    {
      $group: {
        _id: '$resource',
        minutes: { $sum: { $divide: [{ $subtract: ['$end', '$start'] }, 60_000] } },
      },
    },
  ]);
  const bookedById = new Map(booked.map((b) => [b._id.toString(), b.minutes]));
  const rates = new Map<string, number>();
  for (const r of resources) {
    const open = openMinutesInWindow(r.operatingHours, fromDate, UTILIZATION_WINDOW_DAYS);
    const minutes = bookedById.get(r._id.toString()) ?? 0;
    rates.set(r._id.toString(), open > 0 ? Math.min(1, minutes / open) : 1);
  }
  return rates;
}
