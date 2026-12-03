import {
  approveBookingSchema,
  bookingQuerySchema,
  createBookingSchema,
  istDayBounds,
  objectIdSchema,
  overrideSchema,
  PRIORITIES,
  reallocateSchema,
  reasonSchema,
} from '@intellireserve/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { forbidden, notFound } from '../../lib/errors.js';
import { escapeRegex, ok, pageMeta, parse } from '../../lib/http.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { Booking } from '../../models/index.js';
import { acceptReallocation, suggestAlternatives } from '../reallocation/service.js';
import { BOOKING_POPULATE, loadBookingDto, toBookingDto, type PopulatedBooking } from './mapper.js';
import { authorizeOverride, previewOverride } from './override.js';
import { approveBooking, cancelBooking, canViewBooking, createBooking, rejectBooking } from './service.js';
import type { ActionContext } from './transition.js';

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

const ctxOf = (req: Request): ActionContext => ({ user: currentUser(req), requestId: req.id ? String(req.id) : null });
const idParam = (req: Request) => parse(objectIdSchema, req.params.id);

const idempotencyKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Idempotency-Key must be 8–100 URL-safe characters');

bookingsRouter.post('/', requireRole('ADMIN', 'COORDINATOR'), async (req, res) => {
  const input = parse(createBookingSchema, req.body);
  const rawKey = req.get('idempotency-key');
  const key = rawKey ? parse(idempotencyKeySchema, rawKey) : null;
  const result = await createBooking(ctxOf(req), input, key);
  res.setHeader('Idempotent-Replayed', String(result.replayed));
  ok(res, result.booking, result.replayed ? 200 : 201);
});

const listSchema = bookingQuerySchema.extend({
  sort: z.enum(['start_asc', 'start_desc', 'created_asc', 'created_desc']).default('start_desc'),
  departmentId: objectIdSchema.optional(),
});

const SORTS = {
  start_asc: { start: 1, _id: 1 },
  start_desc: { start: -1, _id: -1 },
  created_asc: { createdAt: 1, _id: 1 },
  created_desc: { createdAt: -1, _id: -1 },
} as const;

bookingsRouter.get('/', requireRole('ADMIN', 'COORDINATOR'), async (req, res) => {
  const user = currentUser(req);
  const q = parse(listSchema, req.query);
  const filter: Record<string, unknown> = {};
  if (q.scope === 'mine') filter.requestedBy = user._id;
  else if (q.scope === 'department') {
    if (user.role === 'ADMIN') {
      if (q.departmentId) filter.department = q.departmentId;
    } else {
      if (!user.departmentId) throw forbidden('Your account is not linked to a department');
      filter.department = user.departmentId;
    }
  } else if (user.role !== 'ADMIN') {
    throw forbidden('Only administrators can list all bookings');
  }
  if (q.status?.length) filter.status = { $in: q.status };
  if (q.resourceId) filter.resource = q.resourceId;
  if (q.overrideOnly) filter.isOverrideRequest = true;
  if (q.from || q.to) {
    filter.start = {
      ...(q.from ? { $gte: istDayBounds(q.from).start } : {}),
      ...(q.to ? { $lt: istDayBounds(q.to).end } : {}),
    };
  }
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: 'i' };
    filter.$or = [{ title: rx }, { reference: rx }];
  }
  const [docs, total] = await Promise.all([
    Booking.find(filter)
      .sort(SORTS[q.sort])
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .populate(BOOKING_POPULATE)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  ok(
    res,
    docs.map((d) => toBookingDto(d as unknown as PopulatedBooking)),
    200,
    pageMeta(q.page, q.pageSize, total),
  );
});

bookingsRouter.get('/:id', async (req, res) => {
  const user = currentUser(req);
  const id = idParam(req);
  const booking = await Booking.findById(id).select('requestedBy department').lean();
  // Respond 404 (not 403) so the existence of other departments' bookings is not revealed.
  if (!booking || !canViewBooking(user, booking)) throw notFound('Booking');
  ok(res, await loadBookingDto(id));
});

bookingsRouter.post('/:id/approve', requireRole('ADMIN'), async (req, res) => {
  const { note } = parse(approveBookingSchema, req.body ?? {});
  ok(res, await approveBooking(ctxOf(req), idParam(req), note));
});

bookingsRouter.post('/:id/reject', requireRole('ADMIN'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  ok(res, await rejectBooking(ctxOf(req), idParam(req), reason));
});

bookingsRouter.post('/:id/cancel', requireRole('ADMIN', 'COORDINATOR'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  ok(res, await cancelBooking(ctxOf(req), idParam(req), reason));
});

bookingsRouter.get('/:id/override-preview', requireRole('ADMIN'), async (req, res) => {
  const { elevateTo } = parse(z.object({ elevateTo: z.enum(PRIORITIES).optional() }), req.query);
  ok(res, await previewOverride(idParam(req), elevateTo));
});

bookingsRouter.post('/:id/override', requireRole('ADMIN'), async (req, res) => {
  const input = parse(overrideSchema, req.body);
  ok(res, await authorizeOverride(ctxOf(req), idParam(req), input));
});

bookingsRouter.get('/:id/alternatives', requireRole('ADMIN', 'COORDINATOR'), async (req, res) => {
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(20).default(5) }), req.query);
  ok(res, await suggestAlternatives(currentUser(req), idParam(req), limit));
});

bookingsRouter.post('/:id/reallocate', requireRole('ADMIN', 'COORDINATOR'), async (req, res) => {
  const { resourceId } = parse(reallocateSchema, req.body);
  const booking = await acceptReallocation(ctxOf(req), idParam(req), resourceId);
  ok(res, booking, 201);
});

