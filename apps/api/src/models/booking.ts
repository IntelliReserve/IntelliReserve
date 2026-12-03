import {
  BOOKING_STATUSES,
  FACILITIES,
  PRIORITIES,
  type BookingStatus,
  type Facility,
  type Priority,
} from '@intellireserve/shared';
import { Schema, model, type Types } from 'mongoose';

export interface BookingHistoryEntry {
  at: Date;
  from: BookingStatus | null;
  to: BookingStatus;
  by: Types.ObjectId | null;
  reason: string;
}

export interface BookingDoc {
  _id: Types.ObjectId;
  /** Short human-readable reference, e.g. IR-7F3K2Q9A. */
  reference: string;
  resource: Types.ObjectId;
  title: string;
  purpose: string;
  department: Types.ObjectId | null;
  requestedBy: Types.ObjectId;
  attendees: number;
  requiredFacilities: Facility[];
  accessibilityRequired: boolean;
  priority: Priority;
  priorityJustification: string;
  status: BookingStatus;
  /** UTC instants, aligned to 30-minute slots. */
  start: Date;
  end: Date;
  /**
   * True while this booking owns SlotLock documents for [start, end). An override
   * request is created without slot locks and acquires them only when authorised.
   */
  holdsSlots: boolean;
  isOverrideRequest: boolean;
  /** Bookings that held the requested slots when an override request was made. */
  conflictsWith: Types.ObjectId[];
  decisionReason: string;
  decidedBy: Types.ObjectId | null;
  decidedAt: Date | null;
  displacedBy: Types.ObjectId | null;
  displacedAt: Date | null;
  statusBeforeDisplacement: BookingStatus | null;
  reallocatedTo: Types.ObjectId | null;
  reallocatedFrom: Types.ObjectId | null;
  idempotencyKey: string | null;
  history: BookingHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const historySchema = new Schema<BookingHistoryEntry>(
  {
    at: { type: Date, required: true },
    from: { type: String, enum: [...BOOKING_STATUSES, null], default: null },
    to: { type: String, enum: BOOKING_STATUSES, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, default: '' },
  },
  { _id: false },
);

const bookingSchema = new Schema<BookingDoc>(
  {
    reference: { type: String, required: true, unique: true },
    resource: { type: Schema.Types.ObjectId, ref: 'Resource', required: true },
    title: { type: String, required: true, trim: true },
    purpose: { type: String, required: true, trim: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    attendees: { type: Number, required: true, min: 1 },
    requiredFacilities: { type: [String], enum: FACILITIES, default: [] },
    accessibilityRequired: { type: Boolean, default: false },
    priority: { type: String, enum: PRIORITIES, default: 'NORMAL' },
    priorityJustification: { type: String, default: '' },
    status: { type: String, enum: BOOKING_STATUSES, required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    holdsSlots: { type: Boolean, default: false },
    isOverrideRequest: { type: Boolean, default: false },
    conflictsWith: { type: [Schema.Types.ObjectId], ref: 'Booking', default: [] },
    decisionReason: { type: String, default: '' },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    displacedBy: { type: Schema.Types.ObjectId, ref: 'Booking', default: null },
    displacedAt: { type: Date, default: null },
    statusBeforeDisplacement: { type: String, enum: [...BOOKING_STATUSES, null], default: null },
    reallocatedTo: { type: Schema.Types.ObjectId, ref: 'Booking', default: null },
    reallocatedFrom: { type: Schema.Types.ObjectId, ref: 'Booking', default: null },
    idempotencyKey: { type: String, default: null },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

// "My bookings" and "department bookings" lists.
bookingSchema.index({ requestedBy: 1, start: -1 });
bookingSchema.index({ department: 1, start: -1 });
// Approval queue, lifecycle sweep, analytics by status/time.
bookingSchema.index({ status: 1, start: 1 });
// Resource schedule and utilisation.
bookingSchema.index({ resource: 1, start: 1 });
// Analytics over request creation time.
bookingSchema.index({ createdAt: 1 });
// Idempotent creation: one booking per (user, key). Partial so null keys don't collide.
bookingSchema.index(
  { requestedBy: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export const Booking = model<BookingDoc>('Booking', bookingSchema);
