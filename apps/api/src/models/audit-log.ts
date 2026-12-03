import { Schema, model, type Types } from 'mongoose';

export interface AuditLogDoc {
  _id: Types.ObjectId;
  actor: Types.ObjectId | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: Types.ObjectId;
  reason: string;
  before: unknown;
  after: unknown;
  requestId: string | null;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, required: true },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    reason: { type: String, default: '' },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    requestId: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

/**
 * Audit records are append-only at the application layer: no API endpoint updates
 * or deletes them, and these hooks make any accidental attempt fail loudly.
 * (Database-level immutability would additionally need a restricted DB user.)
 */
const immutable = function () {
  throw new Error('Audit log entries are immutable');
};
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findOneAndReplace',
] as const) {
  auditLogSchema.pre(op, immutable);
}

export const AuditLog = model<AuditLogDoc>('AuditLog', auditLogSchema);
