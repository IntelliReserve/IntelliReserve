import {
  FACILITIES,
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  type Facility,
  type ResourceStatus,
  type ResourceType,
} from '@intellireserve/shared';
import { Schema, model, type Types } from 'mongoose';

export interface ResourceDoc {
  _id: Types.ObjectId;
  code: string;
  name: string;
  type: ResourceType;
  building: Types.ObjectId;
  wing: string;
  floor: number;
  capacity: number;
  facilities: Facility[];
  accessibility: { wheelchairAccessible: boolean; hearingLoop: boolean; notes: string };
  /** IST wall-clock opening hours; `days` uses 0 = Sunday … 6 = Saturday. */
  operatingHours: { open: string; close: string; days: number[] };
  /**
   * ACTIVE: bookable. MAINTENANCE: closed until further notice (no new bookings).
   * INACTIVE: retired (soft-deleted); history is kept.
   */
  status: ResourceStatus;
  statusReason: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const resourceSchema = new Schema<ResourceDoc>(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: RESOURCE_TYPES, required: true },
    building: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    wing: { type: String, required: true },
    floor: { type: Number, required: true, min: 0 },
    capacity: { type: Number, required: true, min: 1 },
    facilities: { type: [String], enum: FACILITIES, default: [] },
    accessibility: {
      wheelchairAccessible: { type: Boolean, default: false },
      hearingLoop: { type: Boolean, default: false },
      notes: { type: String, default: '' },
    },
    operatingHours: {
      open: { type: String, required: true },
      close: { type: String, required: true },
      days: { type: [Number], required: true },
    },
    status: { type: String, enum: RESOURCE_STATUSES, default: 'ACTIVE' },
    statusReason: { type: String, default: '' },
    description: { type: String, default: '' },
  },
  { timestamps: true },
);

// Directory filtering: status + type + building, sorted by code.
resourceSchema.index({ status: 1, type: 1, building: 1, code: 1 });
resourceSchema.index({ capacity: 1 });

export const Resource = model<ResourceDoc>('Resource', resourceSchema);
