import { addDays, enumerateSlots, istToUtc, todayIst } from '@intellireserve/shared';
import type { Express } from 'express';
import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runLifecycleSweep } from '../src/jobs/lifecycle.js';
import { AuditLog, Booking, Notification, SlotLock } from '../src/models/index.js';
import { buildWorld, clearData, signInAll, startTestApp, stopTestApp, type World } from './helpers.js';

let app: Express;
let world: World;
let c: Awaited<ReturnType<typeof signInAll>>;

beforeAll(async () => {
  ({ app } = await startTestApp());
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearData();
  world = await buildWorld();
  c = await signInAll(app, world);
});

const today = todayIst();
const from = addDays(today, -7);
const to = addDays(today, -1);
const day = addDays(today, -3);
let refCounter = 0;

function raw(overrides: Record<string, unknown>): Record<string, unknown> & { _id: Types.ObjectId; start?: Date; end?: Date } {
  const start = overrides.start as Date;
  return {
    _id: new Types.ObjectId(),
    reference: `IR-TEST${String(refCounter++).padStart(4, '0')}`,
    title: 'Seeded event',
    purpose: 'Analytics fixture booking',
    department: world.depts.CSE,
    requestedBy: world.users.cse!.id,
    attendees: 50,
    requiredFacilities: [],
    accessibilityRequired: false,
    priority: 'NORMAL',
    priorityJustification: '',
    holdsSlots: false,
    isOverrideRequest: false,
    conflictsWith: [],
    decisionReason: '',
    decidedBy: null,
    decidedAt: null,
    displacedBy: null,
    displacedAt: null,
    statusBeforeDisplacement: null,
    reallocatedTo: null,
    reallocatedFrom: null,
    idempotencyKey: null,
    history: [{ at: start, from: null, to: 'PENDING', by: null, reason: '' }],
    createdAt: istToUtc(addDays(day, -1), '12:00'),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('analytics', () => {
  async function fixture() {
    const pend = (t: string) => ({ at: istToUtc(day, t), from: null, to: 'PENDING', by: null, reason: '' });
    const appr = (t: string) => ({ at: istToUtc(day, t), from: 'PENDING', to: 'APPROVED', by: null, reason: '' });
    const A = raw({ resource: world.rooms.HALL, start: istToUtc(day, '10:00'), end: istToUtc(day, '12:00'), attendees: 100, status: 'COMPLETED', history: [pend('08:00'), appr('08:30')] });
    const B = raw({ resource: world.rooms.HALL, start: istToUtc(day, '13:00'), end: istToUtc(day, '14:00'), status: 'REJECTED', history: [pend('08:00')] });
    const C = raw({ resource: world.rooms['SAME-WING'], start: istToUtc(day, '14:00'), end: istToUtc(day, '15:00'), attendees: 65, status: 'APPROVED', department: world.depts.ECE, history: [pend('08:00'), appr('08:30')] });
    const D = raw({ resource: world.rooms['OTHER-WING'], start: istToUtc(day, '09:00'), end: istToUtc(day, '10:00'), status: 'REALLOCATED', displacedAt: istToUtc(addDays(day, -1), '15:00'), history: [pend('08:00'), appr('08:30')] });
    const E = raw({ resource: world.rooms.FAR, start: istToUtc(day, '09:00'), end: istToUtc(day, '10:00'), status: 'APPROVED', reallocatedFrom: D._id });
    const F = raw({ resource: world.rooms.HALL, start: istToUtc(addDays(today, 5), '09:00'), end: istToUtc(addDays(today, 5), '10:00'), status: 'PENDING', createdAt: istToUtc(addDays(today, -20), '10:00'), title: '=HYPERLINK("http://evil")' });
    await Booking.collection.insertMany([A, B, C, D, E, F]);
  }

  it('computes precisely defined metrics from stored records', async () => {
    await fixture();
    const res = await c.admin.get(`/api/analytics/overview?from=${from}&to=${to}`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    // Requests: A, B, C, D (E was created by reallocation; F was created outside the range).
    expect(d.totals).toMatchObject({ requests: 4, approved: 3, rejected: 1, pendingNow: 1, displaced: 1, reallocated: 1 });
    expect(d.approvalRate).toBe(0.75); // 3 / (3 + 1)
    expect(d.reallocationAcceptanceRate).toBe(1);
    // Seat fill over used bookings A, C, E: (100 + 65 + 50) / (150 + 130 + 400)
    expect(d.capacityEfficiency).toBeCloseTo(215 / 680, 4);
    const hall = d.utilizationByResource.find((u: { code: string }) => u.code === 'HALL');
    expect(hall).toMatchObject({ bookedHours: 2, availableHours: 84 }); // 12 open hours x 7 days
    expect(hall.utilization).toBeCloseTo(2 / 84, 4);
    const peak = Object.fromEntries(d.peakHours.map((p: { hour: number; bookedSlots: number }) => [p.hour, p.bookedSlots]));
    expect(peak).toMatchObject({ 9: 2, 10: 2, 11: 2, 14: 2, 12: 0 });
    expect(d.topResources[0]).toMatchObject({ code: 'HALL', bookings: 1, bookedHours: 2 });
    const cse = d.departmentUsage.find((x: { code: string }) => x.code === 'CSE');
    expect(cse).toMatchObject({ bookings: 2, bookedHours: 3 }); // A + E
  });

  it('returns null ratios instead of dividing by zero', async () => {
    const res = await c.admin.get(`/api/analytics/overview?from=${from}&to=${to}`);
    expect(res.body.data.approvalRate).toBeNull();
    expect(res.body.data.reallocationAcceptanceRate).toBeNull();
    expect(res.body.data.capacityEfficiency).toBeNull();
  });

  it('validates the range', async () => {
    expect((await c.admin.get(`/api/analytics/overview?from=${to}&to=${from}`)).status).toBe(400);
    expect((await c.admin.get(`/api/analytics/overview?from=2020-01-01&to=2026-01-01`)).status).toBe(400);
  });

  it('exports CSV with formula-injection protection, and audits the export', async () => {
    await fixture();
    const res = await c.admin.get(`/api/analytics/export?report=bookings&from=${from}&to=${addDays(today, 10)}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toContain('Reference,Title,Resource');
    expect(lines).toHaveLength(7);
    expect(res.text).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(await AuditLog.countDocuments({ action: 'REPORT_EXPORTED' })).toBe(1);
    const util = await c.admin.get(`/api/analytics/export?report=utilization&from=${from}&to=${to}`);
    expect(util.text.split('\r\n')[0]).toBe('Resource code,Resource,Booked hours,Open hours,Utilisation');
  });

  it('produces a forecast with a chronological backtest', async () => {
    const docs = [];
    for (let i = 1; i <= 84; i++) {
      const date = addDays(today, -i);
      const count = [0, 3, 3, 3, 3, 3, 1][new Date(`${date}T00:00:00Z`).getUTCDay()]!;
      for (let k = 0; k < count; k++) {
        docs.push(raw({ resource: world.rooms.HALL, start: istToUtc(date, `${String(8 + k).padStart(2, '0')}:00`), end: istToUtc(date, `${String(8 + k).padStart(2, '0')}:30`), status: 'COMPLETED' }));
      }
    }
    await Booking.collection.insertMany(docs);
    const res = await c.admin.get('/api/analytics/forecast');
    const f = res.body.data;
    expect(f.history).toHaveLength(84);
    expect(f.forecast).toHaveLength(7);
    expect(f.evaluation).toMatchObject({ trainDays: 70, testDays: 14, modelMae: 0 });
    expect(f.evaluation.baselineMae).toBeGreaterThan(0);
    expect(f.syntheticData).toBe(false);
  });
});

describe('lifecycle sweep', () => {
  it('completes finished bookings and expires stale requests, releasing their slots', async () => {
    const yesterday = addDays(today, -1);
    const done = raw({ resource: world.rooms.HALL, start: istToUtc(yesterday, '10:00'), end: istToUtc(yesterday, '11:00'), status: 'APPROVED', holdsSlots: true });
    const startedAgo = new Date(Math.floor((Date.now() - 3_600_000) / 1_800_000) * 1_800_000);
    const stale = raw({ resource: world.rooms['SAME-WING'], start: startedAgo, end: new Date(startedAgo.getTime() + 7_200_000), status: 'PENDING', holdsSlots: true });
    const displaced = raw({ resource: world.rooms.FAR, start: startedAgo, end: new Date(startedAgo.getTime() + 3_600_000), status: 'DISPLACED' });
    await Booking.collection.insertMany([done, stale, displaced]);
    await SlotLock.insertMany(enumerateSlots(stale.start as Date, stale.end as Date).map((slot) => ({ resource: world.rooms['SAME-WING'], slot, kind: 'BOOKING', booking: stale._id })));

    const result = await runLifecycleSweep();
    expect(result).toEqual({ completed: 1, expired: 2 });
    expect((await Booking.findById(done._id).lean())!.status).toBe('COMPLETED');
    expect((await Booking.findById(stale._id).lean())!.status).toBe('REJECTED');
    expect((await Booking.findById(displaced._id).lean())!.status).toBe('CANCELLED');
    expect(await SlotLock.countDocuments({ booking: stale._id })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'BOOKING_EXPIRED', actorRole: 'SYSTEM' })).toBe(2);
    expect(await Notification.countDocuments({ booking: stale._id })).toBe(1);
    expect(await runLifecycleSweep()).toEqual({ completed: 0, expired: 0 });
  });
});

describe('audit log integrity', () => {
  it('exposes audit logs read-only', async () => {
    const res = await c.admin.get('/api/audit-logs');
    expect(res.status).toBe(200);
    const anyId = new Types.ObjectId().toString();
    expect((await c.admin.put(`/api/audit-logs/${anyId}`, {})).status).toBe(404);
    expect((await c.admin.agent.delete(`/api/audit-logs/${anyId}`).set('X-IntelliReserve-CSRF', '1')).status).toBe(404);
  });

  it('refuses updates and deletes at the model layer', async () => {
    await AuditLog.create({ actor: null, actorRole: 'SYSTEM', action: 'TEST', entityType: 'Booking', entityId: new Types.ObjectId() });
    await expect(AuditLog.updateOne({}, { $set: { action: 'TAMPERED' } })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/immutable/);
    expect(await AuditLog.countDocuments({ action: 'TEST' })).toBe(1);
  });

  it('records actor, entity, reason and before/after values for decisions', async () => {
    const created = await c.cse.post('/api/bookings', {
      resourceId: world.rooms.HALL!.toString(), date: addDays(today, 5), startTime: '10:00', endTime: '11:00',
      title: 'Audit me', purpose: 'Booking to verify the audit trail', attendees: 20,
    });
    await c.admin.post(`/api/bookings/${created.body.data.id}/reject`, { reason: 'Double-booked with exams' });
    const res = await c.admin.get(`/api/audit-logs?entityId=${created.body.data.id}`);
    const actions = res.body.data.map((a: { action: string }) => a.action);
    expect(actions).toEqual(['BOOKING_REJECTED', 'BOOKING_CREATED']);
    expect(res.body.data[0]).toMatchObject({ actorRole: 'ADMIN', reason: 'Double-booked with exams', before: { status: 'PENDING' }, after: { status: 'REJECTED' } });
    expect(res.body.data[0].actor.name).toBe('ADMIN');
  });
});

describe('notifications', () => {
  it('tracks read and unread state', async () => {
    await c.cse.post('/api/bookings', {
      resourceId: world.rooms.HALL!.toString(), date: addDays(today, 5), startTime: '10:00', endTime: '11:00',
      title: 'Notify me', purpose: 'Booking to verify notifications', attendees: 20,
    });
    expect((await c.admin.get('/api/notifications/unread-count')).body.data.count).toBe(1);
    const list = await c.admin.get('/api/notifications?unread=true');
    expect(list.body.meta.unread).toBe(1);
    await c.admin.post('/api/notifications/read-all');
    expect((await c.admin.get('/api/notifications/unread-count')).body.data.count).toBe(0);
  });
});
