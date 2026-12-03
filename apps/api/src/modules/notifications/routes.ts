import { objectIdSchema, paginationSchema } from '@intellireserve/shared';
import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../lib/errors.js';
import { ok, pageMeta, parse } from '../../lib/http.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { Notification } from '../../models/index.js';
import { toNotificationDto } from './service.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

const listSchema = paginationSchema.extend({
  unread: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

notificationsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const q = parse(listSchema, req.query);
  const filter: Record<string, unknown> = { user: user._id };
  if (q.unread) filter.readAt = null;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: user._id, readAt: null }),
  ]);
  res.json({ data: items.map(toNotificationDto), meta: { ...pageMeta(q.page, q.pageSize, total), unread } });
});

notificationsRouter.get('/unread-count', async (req, res) => {
  const user = currentUser(req);
  const count = await Notification.countDocuments({ user: user._id, readAt: null });
  ok(res, { count });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const user = currentUser(req);
  const id = parse(objectIdSchema, req.params.id);
  // Ownership is part of the filter, so users can only touch their own notifications.
  const doc = await Notification.findOneAndUpdate(
    { _id: id, user: user._id },
    { $set: { readAt: new Date() } },
    { new: true },
  ).lean();
  if (!doc) throw notFound('Notification');
  ok(res, toNotificationDto(doc));
});

notificationsRouter.post('/read-all', async (req, res) => {
  const user = currentUser(req);
  const result = await Notification.updateMany(
    { user: user._id, readAt: null },
    { $set: { readAt: new Date() } },
  );
  ok(res, { updated: result.modifiedCount });
});
