import { Schema, model, type Types } from 'mongoose';

/**
 * One document per occupied 30-minute slot of a resource.
 *
 * The unique index on (resource, slot) is the concurrency guarantee: two
 * transactions can never both commit a lock for the same slot, no matter how the
 * requests interleave. Bookings and maintenance blocks acquire every slot they
 * cover inside the same transaction that creates/approves them.
 */
export interface SlotLockDoc {
  _id: Types.ObjectId;
  resource: Types.ObjectId;
  slot: Date;
  kind: 'BOOKING' | 'MAINTENANCE';
  booking: Types.ObjectId | null;
  maintenance: Types.ObjectId | null;
  createdAt: Date;
}

const slotLockSchema = new Schema<SlotLockDoc>(
  {
    resource: { type: Schema.Types.ObjectId, ref: 'Resource', required: true },
    slot: { type: Date, required: true },
    kind: { type: String, enum: ['BOOKING', 'MAINTENANCE'], required: true },
    booking: { type: Schema.Types.ObjectId, ref: 'Booking', default: null },
    maintenance: { type: Schema.Types.ObjectId, ref: 'MaintenanceBlock', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'slot_locks' },
);

slotLockSchema.index({ resource: 1, slot: 1 }, { unique: true });
slotLockSchema.index({ booking: 1 }, { partialFilterExpression: { booking: { $type: 'objectId' } } });
slotLockSchema.index(
  { maintenance: 1 },
  { partialFilterExpression: { maintenance: { $type: 'objectId' } } },
);
// Peak-hour analytics and availability lookups across all resources.
slotLockSchema.index({ slot: 1 });

export const SlotLock = model<SlotLockDoc>('SlotLock', slotLockSchema);
