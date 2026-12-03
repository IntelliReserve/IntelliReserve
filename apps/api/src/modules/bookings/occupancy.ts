import { enumerateSlots } from '@intellireserve/shared';
import type { ClientSession, Types } from 'mongoose';
import { AppError, isDuplicateKeyError } from '../../lib/errors.js';
import { SlotLock, type SlotLockDoc } from '../../models/index.js';

/**
 * Slot-lock occupancy. Every booking that holds a resource owns one SlotLock per
 * 30-minute slot it covers; maintenance blocks do the same. The unique index on
 * (resource, slot) makes it impossible for two holders to commit the same slot.
 */

export async function findLocksInRange(
  resourceId: Types.ObjectId | string,
  start: Date,
  end: Date,
  session?: ClientSession,
): Promise<SlotLockDoc[]> {
  return SlotLock.find({ resource: resourceId, slot: { $gte: start, $lt: end } })
    .session(session ?? null)
    .lean();
}

interface AcquireParams {
  resourceId: Types.ObjectId;
  start: Date;
  end: Date;
  owner: { kind: 'BOOKING'; bookingId: Types.ObjectId } | { kind: 'MAINTENANCE'; maintenanceId: Types.ObjectId };
}

/**
 * Insert a lock for every slot in [start, end). Must run inside a transaction:
 * if any slot is already taken the insert fails with a duplicate-key error, the
 * whole transaction aborts, and no partial set of locks survives.
 */
export async function acquireSlots(params: AcquireParams, session: ClientSession): Promise<number> {
  const slots = enumerateSlots(params.start, params.end);
  const docs = slots.map((slot) => ({
    resource: params.resourceId,
    slot,
    kind: params.owner.kind,
    booking: params.owner.kind === 'BOOKING' ? params.owner.bookingId : null,
    maintenance: params.owner.kind === 'MAINTENANCE' ? params.owner.maintenanceId : null,
  }));
  try {
    await SlotLock.insertMany(docs, { session, ordered: true });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new AppError(
        'SLOT_CONFLICT',
        'The selected time overlaps an existing reservation for this resource',
      );
    }
    throw err;
  }
  return docs.length;
}

export async function releaseBookingSlots(bookingId: Types.ObjectId, session: ClientSession) {
  const result = await SlotLock.deleteMany({ booking: bookingId }, { session });
  return result.deletedCount;
}

export async function releaseMaintenanceSlots(maintenanceId: Types.ObjectId, session: ClientSession) {
  const result = await SlotLock.deleteMany({ maintenance: maintenanceId }, { session });
  return result.deletedCount;
}
