import { isoDateSchema, istDayBounds, objectIdSchema, paginationSchema } from '@intellireserve/shared';
import { Router } from 'express';
import { z } from 'zod';
import { escapeRegex, ok, pageMeta, parse } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { AuditLog } from '../../models/index.js';
import { toAuditDto } from './service.js';

const querySchema = paginationSchema.extend({
  action: z.string().trim().max(60).optional(),
  entityType: z.string().trim().max(40).optional(),
  entityId: objectIdSchema.optional(),
  actorId: objectIdSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

export const auditRouter = Router();

/** Read-only by design: there are no update or delete endpoints for audit logs. */
auditRouter.get('/', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const q = parse(querySchema, req.query);
  const filter: Record<string, unknown> = {};
  if (q.action) filter.action = { $regex: `^${escapeRegex(q.action)}`, $options: 'i' };
  if (q.entityType) filter.entityType = q.entityType;
  if (q.entityId) filter.entityId = q.entityId;
  if (q.actorId) filter.actor = q.actorId;
  if (q.from || q.to) {
    filter.createdAt = {
      ...(q.from ? { $gte: istDayBounds(q.from).start } : {}),
      ...(q.to ? { $lt: istDayBounds(q.to).end } : {}),
    };
  }
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .populate<{ actor: { _id: never; name: string } | null }>('actor', 'name')
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  ok(res, items.map((i) => toAuditDto(i as never)), 200, pageMeta(q.page, q.pageSize, total));
});
