import { addDays, todayIst } from '@intellireserve/shared';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog, Booking, Notification, SlotLock } from '../src/models/index.js';
import {
  bookingBody,
  buildWorld,
  clearData,
  futureWeekday,
  signInAll,
  startTestApp,
  stopTestApp,
  type Client,
  type World,
} from './helpers.js';

let app: Express;
let world: World;
let c: Awaited<ReturnType<typeof signInAll>>;
const date = futureWeekday(4);

beforeAll(async () => {
  ({ app } = await startTestApp());
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearData();
  world = await buildWorld();
  c = await signInAll(app, world);
});

const create = (client: Client, room: string, start: string, end: string, extra: Record<string, unknown> = {}) =>
  client.post('/api/bookings', bookingBody(world.rooms[room]!, date, start, end, extra));

describe('booking requests', () => {
  it('creates a PENDING request that holds its slots, notifies and audits', async () => {
    const res = await create(c.cse, 'HALL', '10:00', '11:30');
    expect(res.status).toBe(201);
    const b = res.body.data;
    expect(b).toMatchObject({ status: 'PENDING', holdsSlots: true, priority: 'NORMAL', isOverrideRequest: false });
    expect(b.reference).toMatch(/^IR-[A-Z2-9]{8}$/);
    expect(b.department.code).toBe('CSE');
    expect(b.history).toHaveLength(1);
    expect(await SlotLock.countDocuments({ booking: b.id })).toBe(3);
    expect(await Notification.countDocuments({ booking: b.id, type: 'BOOKING_SUBMITTED' })).toBe(1);
    expect(await Notification.countDocuments({ booking: b.id, type: 'BOOKING_REQUEST_RECEIVED' })).toBe(2); // two admins
    expect(await AuditLog.countDocuments({ entityId: b.id, action: 'BOOKING_CREATED' })).toBe(1);
  });

  it('rejects partial overlaps but accepts adjacent bookings', async () => {
    expect((await create(c.cse, 'HALL', '10:00', '11:00')).status).toBe(201);
    const overlap = await create(c.ece, 'HALL', '10:30', '11:30');
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('SLOT_CONFLICT');
    expect(overlap.body.error.details.conflicts).toHaveLength(1);
    expect((await create(c.ece, 'HALL', '11:00', '12:00')).status).toBe(201);
    expect((await create(c.ece, 'HALL', '09:00', '10:00')).status).toBe(201);
    expect((await create(c.ece, 'SAME-WING', '10:30', '11:30')).status).toBe(201); // other room
  });

  it.each([
    ['outside operating hours', 'EARLY', '11:00', '13:00', {}, 422, 'OUTSIDE_OPERATING_HOURS'],
    ['too many attendees', 'SMALL', '10:00', '11:00', { attendees: 41 }, 422, 'CAPACITY_EXCEEDED'],
    ['missing facilities', 'NO-PA', '10:00', '11:00', { requiredFacilities: ['PA_SYSTEM'] }, 422, 'MISSING_FACILITIES'],
    ['not accessible', 'STAIRS', '10:00', '11:00', { accessibilityRequired: true }, 422, 'RESOURCE_UNAVAILABLE'],
    ['resource closed for maintenance', 'CLOSED', '10:00', '11:00', {}, 422, 'RESOURCE_UNAVAILABLE'],
    ['unaligned time', 'HALL', '10:15', '11:00', {}, 400, 'VALIDATION_ERROR'],
    ['end before start', 'HALL', '11:00', '10:00', {}, 400, 'VALIDATION_ERROR'],
  ])('refuses a request with %s', async (_label, room, start, end, extra, status, code) => {
    const res = await create(c.cse, room as string, start as string, end as string, extra as Record<string, unknown>);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(await Booking.countDocuments()).toBe(0);
  });

  it('refuses past dates and dates beyond the booking horizon', async () => {
    const past = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, addDays(todayIst(), -1), '10:00', '11:00'));
    expect(past.status).toBe(400);
    const far = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, addDays(todayIst(), 400), '10:00', '11:00'));
    expect(far.status).toBe(400);
  });

  it('returns 404 for unknown resources', async () => {
    const res = await c.cse.post('/api/bookings', bookingBody('64b7f0c2a1b2c3d4e5f60718', date, '10:00', '11:00'));
    expect(res.status).toBe(404);
  });

  it('replays an idempotent request instead of creating a duplicate', async () => {
    const send = () =>
      c.cse.agent.post('/api/bookings').set({ 'X-IntelliReserve-CSRF': '1', 'Idempotency-Key': 'abc-12345' }).send(bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const first = await send();
    const second = await send();
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(await Booking.countDocuments()).toBe(1);
  });
});

describe('approval workflow and state machine', () => {
  it('approves, then refuses a second approval', async () => {
    const { body } = await create(c.cse, 'HALL', '10:00', '11:00');
    const approved = await c.admin.post(`/api/bookings/${body.data.id}/approve`, { note: 'Enjoy' });
    expect(approved.status).toBe(200);
    expect(approved.body.data).toMatchObject({ status: 'APPROVED', decisionReason: 'Enjoy' });
    expect(approved.body.data.decidedBy.name).toBe('ADMIN');
    const again = await c.admin.post(`/api/bookings/${body.data.id}/approve`, {});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
    expect(await Notification.countDocuments({ type: 'BOOKING_APPROVED', booking: body.data.id })).toBe(1);
  });

  it('rejects with a reason and releases the slots for rebooking', async () => {
    const { body } = await create(c.cse, 'HALL', '10:00', '11:00');
    const noReason = await c.admin.post(`/api/bookings/${body.data.id}/reject`, {});
    expect(noReason.status).toBe(400);
    const rejected = await c.admin.post(`/api/bookings/${body.data.id}/reject`, { reason: 'Hall reserved for exams' });
    expect(rejected.body.data).toMatchObject({ status: 'REJECTED', decisionReason: 'Hall reserved for exams', holdsSlots: false });
    expect(await SlotLock.countDocuments()).toBe(0);
    expect((await create(c.ece, 'HALL', '10:00', '11:00')).status).toBe(201);
    expect((await c.admin.post(`/api/bookings/${body.data.id}/approve`, {})).status).toBe(409);
  });

  it('lets the requester cancel an approved booking and records the reason', async () => {
    const { body } = await create(c.cse, 'HALL', '10:00', '11:00');
    await c.admin.post(`/api/bookings/${body.data.id}/approve`, {});
    const cancelled = await c.cse.post(`/api/bookings/${body.data.id}/cancel`, { reason: 'Speaker unavailable' });
    expect(cancelled.body.data).toMatchObject({ status: 'CANCELLED', decisionReason: 'Speaker unavailable' });
    expect(cancelled.body.data.history.map((h: { to: string }) => h.to)).toEqual(['PENDING', 'APPROVED', 'CANCELLED']);
    expect(await SlotLock.countDocuments()).toBe(0);
    expect((await c.cse.post(`/api/bookings/${body.data.id}/cancel`, { reason: 'Twice please' })).status).toBe(409);
  });

  it('notifies the requester when an administrator cancels', async () => {
    const { body } = await create(c.cse, 'HALL', '10:00', '11:00');
    await c.admin.post(`/api/bookings/${body.data.id}/cancel`, { reason: 'Building closure' });
    const n = await Notification.findOne({ type: 'BOOKING_CANCELLED', booking: body.data.id }).lean();
    expect(n!.user.toString()).toBe(world.users.cse!.id.toString());
    expect(n!.message).toContain('Building closure');
  });

  it('lists, filters and paginates bookings', async () => {
    for (const [s, e] of [['08:00', '09:00'], ['09:00', '10:00'], ['10:00', '11:00']] as const) await create(c.cse, 'HALL', s, e);
    const page = await c.cse.get('/api/bookings?scope=mine&pageSize=2&sort=start_asc');
    expect(page.body.meta).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(page.body.data[0].start < page.body.data[1].start).toBe(true);
    const pending = await c.admin.get('/api/bookings?scope=all&status=PENDING');
    expect(pending.body.meta.total).toBe(3);
    const search = await c.admin.get(`/api/bookings?scope=all&q=${page.body.data[0].reference}`);
    expect(search.body.meta.total).toBe(1);
  });
});
