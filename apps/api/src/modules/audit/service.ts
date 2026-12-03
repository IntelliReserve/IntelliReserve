import type { AuditLogDto } from '@intellireserve/shared';
import type { ClientSession, Types } from 'mongoose';
import type { AuthUser } from '../../middleware/auth.js';
import { AuditLog, type AuditLogDoc } from '../../models/index.js';

export interface AuditEntry {
  actor: AuthUser | 'SYSTEM';
  action: string;
  entityType: 'Booking' | 'Resource' | 'User' | 'Building' | 'Department' | 'MaintenanceBlock';
  entityId: Types.ObjectId | string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  requestId?: string | null;
}

/**
 * Append audit entries. Pass the transaction's session so the audit record
 * commits (or rolls back) together with the change it describes.
 */
export async function recordAudit(entries: AuditEntry | AuditEntry[], session?: ClientSession) {
  const list = Array.isArray(entries) ? entries : [entries];
  if (list.length === 0) return;
  await AuditLog.create(
    list.map((e) => ({
      actor: e.actor === 'SYSTEM' ? null : e.actor._id,
      actorRole: e.actor === 'SYSTEM' ? 'SYSTEM' : e.actor.role,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      reason: e.reason ?? '',
      before: e.before ?? null,
      after: e.after ?? null,
      requestId: e.requestId ?? null,
    })),
    { session, ordered: true },
  );
}

type PopulatedAudit = Omit<AuditLogDoc, 'actor'> & {
  actor: { _id: Types.ObjectId; name: string } | null;
};

export function toAuditDto(doc: PopulatedAudit): AuditLogDto {
  return {
    id: doc._id.toString(),
    actor: doc.actor ? { id: doc.actor._id.toString(), name: doc.actor.name } : null,
    actorRole: doc.actorRole as AuditLogDto['actorRole'],
    action: doc.action,
    entityType: doc.entityType,
    entityId: doc.entityId.toString(),
    reason: doc.reason,
    before: doc.before,
    after: doc.after,
    requestId: doc.requestId,
    createdAt: doc.createdAt.toISOString(),
  };
}
