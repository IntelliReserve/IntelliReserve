import { formatIstDateTime } from '@intellireserve/shared';
import { withTransaction } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { Booking } from '../models/index.js';
import { recordAudit } from '../modules/audit/service.js';
import { releaseBookingSlots } from '../modules/bookings/occupancy.js';
import { transitionBooking } from '../modules/bookings/transition.js';
import { notify } from '../modules/notifications/service.js';

/**
 * Time-driven transitions, run periodically:
 *  - APPROVED bookings whose end has passed → COMPLETED (slot locks are kept as history).
 *  - PENDING requests whose start has passed → REJECTED ("not reviewed in time"), slots released.
 *  - DISPLACED bookings whose start has passed → CANCELLED ("expired without reallocation").
 * Each expiry runs in its own transaction with the same conditional-update guard as
 * user actions, so it cannot clobber a concurrent approval.
 */
export async function runLifecycleSweep(now: Date = new Date()) {
  const completed = await Booking.updateMany(
    { status: 'APPROVED', end: { $lte: now } },
    {
      $set: { status: 'COMPLETED' },
      $push: { history: { at: now, from: 'APPROVED', to: 'COMPLETED', by: null, reason: 'Event finished' } },
    },
  );

  let expired = 0;
  const stale = await Booking.find({ status: { $in: ['PENDING', 'DISPLACED'] }, start: { $lte: now } })
    .select('_id status reference title requestedBy start')
    .limit(500)
    .lean();
  for (const b of stale) {
    try {
      await withTransaction(async (session) => {
        const to = b.status === 'PENDING' ? 'REJECTED' : 'CANCELLED';
        const reason =
          b.status === 'PENDING' ? 'Expired: not reviewed before the start time' : 'Expired: no alternative was accepted before the start time';
        await releaseBookingSlots(b._id, session);
        await transitionBooking(session, b, to, { by: null, reason }, { holdsSlots: false, decisionReason: reason });
        await notify(
          [
            {
              user: b.requestedBy,
              type: to === 'REJECTED' ? 'BOOKING_REJECTED' : 'BOOKING_CANCELLED',
              title: `Booking ${b.reference} expired`,
              message: `"${b.title}" (${formatIstDateTime(b.start)}) ${reason.toLowerCase()}.`,
              booking: b._id,
            },
          ],
          session,
        );
        await recordAudit(
          { actor: 'SYSTEM', action: 'BOOKING_EXPIRED', entityType: 'Booking', entityId: b._id, reason, before: { status: b.status }, after: { status: to } },
          session,
        );
      });
      expired += 1;
    } catch (err) {
      // A concurrent user action won the race; the next sweep will re-evaluate.
      logger.debug({ err, booking: b._id.toString() }, 'lifecycle expiry skipped');
    }
  }
  if (completed.modifiedCount || expired) {
    logger.info({ completed: completed.modifiedCount, expired }, 'lifecycle sweep');
  }
  return { completed: completed.modifiedCount, expired };
}

export function startLifecycleSweep(intervalMs = 5 * 60 * 1000) {
  const tick = () => runLifecycleSweep().catch((err) => logger.error({ err }, 'lifecycle sweep failed'));
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
