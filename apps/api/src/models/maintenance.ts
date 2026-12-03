import { Schema, model, type Types } from 'mongoose';

export interface MaintenanceDoc {
  _id: Types.ObjectId;
  resource: Types.ObjectId;
  start: Date;
  end: Date;
  reason: string;
  status: 'ACTIVE' | 'CANCELLED';
  createdBy: Types.ObjectId;
  cancelledBy: Types.ObjectId | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const maintenanceSchema = new Schema<MaintenanceDoc>(
  {
    resource: { type: Schema.Types.ObjectId, ref: 'Resource', required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    reason: { type: String, required: true, trim: true },
    status: { type: String, enum: ['ACTIVE', 'CANCELLED'], default: 'ACTIVE' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'maintenance_blocks' },
);

maintenanceSchema.index({ resource: 1, start: 1 });
maintenanceSchema.index({ status: 1, end: 1 });

export const MaintenanceBlock = model<MaintenanceDoc>('MaintenanceBlock', maintenanceSchema);
