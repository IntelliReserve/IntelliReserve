/**
 * Concurrency tests. Every test fires genuinely concurrent HTTP requests at the
 * app (Promise.all over independent supertest requests, each its own connection
 * and its own MongoDB transaction) against a real replica set, then checks the
 * database invariants directly:
 *
 *   I1. No (resource, slot) pair is held by two owners  (enforced by unique index)
 *   I2. No two APPROVED/PENDING slot-holding bookings of a resource overlap in time
 *   I3. Every slot-holding booking owns exactly one lock per 30-minute slot
 */
import { enumerateSlots, intervalsOverlap, istToUtc } from '@intellireserve/shared';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Booking, Notification, AuditLog, SlotLock } from '../src/models/index.js';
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
let admin: Client;
let admin2: Client;
let cse: Client;
let cse2: Client;
let ece: Client;
let placement: Client;
let clubs: Client;
const date = futureWeekday(4);

beforeAll(async () => {
  ({ app } = await startTestApp());
});
afterAll(stopTestApp);

beforeEach(async () => {
  vi.restoreAllMocks();
  await clearData();
  world = await buildWorld();
  const c = await signInAll(app, world);
  ({ admin, admin2, cse, cse2, ece, placement, clubs } = c);
});

async function assertInvariants() {
  const holders = await Booking.find({ holdsSlots: true, status: { $in: ['PENDING', 'APPROVED'] } }).lean();
  // I2: pairwise non-overlap per resource
  for (let i = 0; i < holders.length; i++) {
    for (let j = i + 1; j < holders.length; j++) {
      const a = holders[i]!;
      const b = holders[j]!;
      if (a.resource.equals(b.resource)) {
        expect(intervalsOverlap(a.start, a.end, b.start, b.end), `${a.reference} overlaps ${b.reference}`).toBe(false);
      }
    }
  }
  // I3: exact lock coverage
  for (const b of holders) {
    const locks = await SlotLock.find({ booking: b._id }).lean();
    expect(locks.map((l) => l.slot.getTime()).sort()).toEqual(enumerateSlots(b.start, b.end).map((s) => s.getTime()));
  }
  // I1 + no orphan locks
  const lockOwners = await SlotLock.distinct('booking', { kind: 'BOOKING' });
  const holderIds = new Set(holders.map((h) => h._id.toString()));
  for (const owner of lockOwners) expect(holderIds.has(owner.toString())).toBe(true);
}

describe('concurrent booking creation', () => {
  it('lets exactly one of 20 identical simultaneous requests succeed', async () => {
    const clients = [cse, cse2, ece, placement, clubs];
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        clients[i % clients.length]!.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00')),
      ),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(19);
    for (const r of results.filter((r) => r.status === 409)) expect(r.body.error.code).toBe('SLOT_CONFLICT');
    expect(await Booking.countDocuments()).toBe(1);
    expect(await SlotLock.countDocuments()).toBe(4);
    await assertInvariants();
  });

  it('never commits overlapping bookings from concurrent partially-overlapping requests', async () => {
    // 12 requests with assorted overlapping and adjacent windows on the same room.
    const windows: Array<[string, string]> = [
      ['09:00', '10:00'], ['09:30', '11:00'], ['10:00', '11:00'], ['10:30', '12:00'],
      ['11:00', '12:00'], ['11:30', '13:00'], ['12:00', '13:00'], ['09:00', '13:00'],
      ['12:30', '14:00'], ['13:00', '14:00'], ['08:00', '09:00'], ['08:30', '09:30'],
    ];
    const clients = [cse, cse2, ece, placement, clubs, admin];
    const results = await Promise.all(
      windows.map(([s, e], i) => clients[i % clients.length]!.post('/api/bookings', bookingBody(world.rooms.HALL!, date, s, e))),
    );
    for (const r of results) expect([201, 409]).toContain(r.status);
    const won = results.filter((r) => r.status === 201).length;
    expect(won).toBeGreaterThanOrEqual(1);
    expect(await Booking.countDocuments()).toBe(won);
    await assertInvariants();
  });

  it('accepts adjacent bookings submitted at the same time', async () => {
    const [a, b] = await Promise.all([
      cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '09:00', '10:00')),
      ece.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00')),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    await assertInvariants();
  });

  it('creates exactly one booking for concurrent retries with the same Idempotency-Key', async () => {
    const key = 'retry-key-0001';
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        cse.agent
          .post('/api/bookings')
          .set({ 'X-IntelliReserve-CSRF': '1', 'Idempotency-Key': key })
          .send(bookingBody(world.rooms.HALL!, date, '14:00', '15:00')),
      ),
    );
    for (const r of results) expect([200, 201]).toContain(r.status);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
    expect(await Booking.countDocuments()).toBe(1);
    await assertInvariants();
  });
});

describe('concurrent decisions', () => {
  it('approves a pending booking exactly once under concurrent approvals', async () => {
    const created = await cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const id = created.body.data.id;
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => (i % 2 ? admin : admin2).post(`/api/bookings/${id}/approve`, {})),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    for (const r of results.filter((r) => r.status !== 200)) {
      expect(r.status).toBe(409);
      expect(['INVALID_TRANSITION', 'CONFLICT']).toContain(r.body.error.code);
    }
    const booking = await Booking.findById(id).lean();
    expect(booking!.status).toBe('APPROVED');
    expect(booking!.history.filter((h) => h.to === 'APPROVED')).toHaveLength(1);
    expect(await AuditLog.countDocuments({ action: 'BOOKING_APPROVED', entityId: id })).toBe(1);
    expect(await Notification.countDocuments({ type: 'BOOKING_APPROVED', booking: id })).toBe(1);
  });

  it('resolves a concurrent approve and reject to exactly one decision', async () => {
    const created = await cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const id = created.body.data.id;
    const [approve, reject] = await Promise.all([
      admin.post(`/api/bookings/${id}/approve`, {}),
      admin2.post(`/api/bookings/${id}/reject`, { reason: 'Hall reserved for exams' }),
    ]);
    expect([approve.status, reject.status].sort()).toEqual([200, 409]);
    const booking = await Booking.findById(id).lean();
    const locks = await SlotLock.countDocuments({ booking: id });
    if (booking!.status === 'APPROVED') expect(locks).toBe(2);
    else expect(locks).toBe(0);
    await assertInvariants();
  });

  it('lets at most one request win slots released by a cancellation', async () => {
    const created = await cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '15:00', '16:00'));
    const id = created.body.data.id;
    const cancel = await cse.post(`/api/bookings/${id}/cancel`, { reason: 'Plans changed' });
    expect(cancel.status).toBe(200);
    const results = await Promise.all(
      [ece, placement, clubs, cse2].map((c) => c.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '15:00', '16:00'))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    await assertInvariants();
  });
});

describe('concurrent overrides and reallocation', () => {
  async function approvedClubBooking(start = '10:00', end = '12:00') {
    const res = await clubs.post('/api/bookings', bookingBody(world.rooms.HALL!, date, start, end, { attendees: 100, requiredFacilities: ['PA_SYSTEM'] }));
    expect(res.status).toBe(201);
    await admin.post(`/api/bookings/${res.body.data.id}/approve`, {});
    return res.body.data.id as string;
  }
  const highRequest = (client: Client, start = '10:00', end = '12:00') =>
    client.post(
      '/api/bookings',
      bookingBody(world.rooms.HALL!, date, start, end, {
        priority: 'HIGH',
        priorityJustification: 'Recruiter can only visit on this specific date',
        overrideRequested: true,
        attendees: 120,
      }),
    );

  it('lets only one of two competing HIGH overrides win the same slot', async () => {
    await approvedClubBooking();
    const a = await highRequest(placement);
    const b = await highRequest(cse);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.data.isOverrideRequest).toBe(true);
    const results = await Promise.all([
      admin.post(`/api/bookings/${a.body.data.id}/override`, { reason: 'Placement drive priority', confirm: true }),
      admin2.post(`/api/bookings/${b.body.data.id}/override`, { reason: 'Accreditation visit priority', confirm: true }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const loser = results.find((r) => r.status !== 200)!;
    expect(loser.status).toBe(409);
    expect(['OVERRIDE_NOT_ALLOWED', 'CONFLICT', 'SLOT_CONFLICT']).toContain(loser.body.error.code);
    expect(await Booking.countDocuments({ status: 'DISPLACED' })).toBe(1);
    await assertInvariants();
  });

  it('keeps state consistent when the victim cancels while an override is authorised', async () => {
    const victimId = await approvedClubBooking();
    const req = await highRequest(placement);
    const [override, cancel] = await Promise.all([
      admin.post(`/api/bookings/${req.body.data.id}/override`, { reason: 'Placement drive priority', confirm: true }),
      clubs.post(`/api/bookings/${victimId}/cancel`, { reason: 'Event called off' }),
    ]);
    expect(override.status).toBe(200);
    const victim = await Booking.findById(victimId).lean();
    // Either the cancellation happened first (victim CANCELLED, override displaced nothing)
    // or the override did (victim DISPLACED, and the cancel either failed or cancelled the displaced booking).
    expect(['CANCELLED', 'DISPLACED']).toContain(victim!.status);
    expect([200, 409]).toContain(cancel.status);
    expect(await SlotLock.countDocuments({ booking: victimId })).toBe(0);
    expect((await Booking.findById(req.body.data.id).lean())!.status).toBe('APPROVED');
    await assertInvariants();
  });

  it('gives a contested alternative room to exactly one displaced booking', async () => {
    // Two club bookings in two halls, both displaced, both want the same free room.
    const r1 = await clubs.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00', { attendees: 100 }));
    const r2 = await ece.post('/api/bookings', bookingBody(world.rooms['OTHER-WING']!, date, '10:00', '12:00', { attendees: 100 }));
    for (const r of [r1, r2]) await admin.post(`/api/bookings/${r.body.data.id}/approve`, {});
    const o1 = await highRequest(placement);
    const o2 = await placement.post('/api/bookings', bookingBody(world.rooms['OTHER-WING']!, date, '10:00', '12:00', {
      priority: 'HIGH', priorityJustification: 'Second recruiter panel on the same morning', overrideRequested: true, attendees: 120,
    }));
    await admin.post(`/api/bookings/${o1.body.data.id}/override`, { reason: 'Placement drive priority', confirm: true });
    await admin.post(`/api/bookings/${o2.body.data.id}/override`, { reason: 'Placement drive priority', confirm: true });

    const target = world.rooms['SAME-WING']!.toString();
    const [a, b] = await Promise.all([
      clubs.post(`/api/bookings/${r1.body.data.id}/reallocate`, { resourceId: target }),
      ece.post(`/api/bookings/${r2.body.data.id}/reallocate`, { resourceId: target }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect((a.status === 409 ? a : b).body.error.code).toBe('SLOT_CONFLICT');
    expect(await Booking.countDocuments({ status: 'REALLOCATED' })).toBe(1);
    expect(await Booking.countDocuments({ status: 'DISPLACED' })).toBe(1);
    await assertInvariants();
  });

  it('never lets maintenance and a booking both claim the same slot', async () => {
    const [maint, booking] = await Promise.all([
      admin.post('/api/maintenance', {
        resourceId: world.rooms.HALL!.toString(),
        startDate: date, startTime: '09:00', endDate: date, endTime: '12:00',
        reason: 'Projector replacement',
      }),
      cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00')),
    ]);
    expect([maint.status, booking.status].sort()).toEqual([201, 409]);
    const owners = await SlotLock.distinct('kind', { resource: world.rooms.HALL });
    expect(owners).toHaveLength(1);
    await assertInvariants();
  });
});

describe('transaction rollback', () => {
  it('leaves no booking or slot locks behind if a later step of creation fails', async () => {
    vi.spyOn(Notification, 'create').mockRejectedValueOnce(new Error('simulated failure after locks were written'));
    const res = await cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    expect(res.status).toBe(500);
    expect(await Booking.countDocuments()).toBe(0);
    expect(await SlotLock.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(0);
    // The slot is still bookable afterwards.
    const retry = await cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    expect(retry.status).toBe(201);
  });

  it('rolls back an override entirely if auditing fails mid-way', async () => {
    const victim = await clubs.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00'));
    await admin.post(`/api/bookings/${victim.body.data.id}/approve`, {});
    const req = await placement.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00', {
      priority: 'HIGH', priorityJustification: 'Recruiter can only visit on this specific date', overrideRequested: true,
    }));
    const auditsBefore = await AuditLog.countDocuments();
    // Fail the *last* audit write of the override transaction (the victim's displacement audit succeeds first).
    const original = AuditLog.create.bind(AuditLog);
    let calls = 0;
    vi.spyOn(AuditLog, 'create').mockImplementation(((...args: Parameters<typeof AuditLog.create>) => {
      calls += 1;
      if (calls === 2) return Promise.reject(new Error('simulated audit failure'));
      return original(...args);
    }) as typeof AuditLog.create);
    const res = await admin.post(`/api/bookings/${req.body.data.id}/override`, { reason: 'Placement drive priority', confirm: true });
    expect(res.status).toBe(500);
    vi.restoreAllMocks();
    const v = await Booking.findById(victim.body.data.id).lean();
    const r = await Booking.findById(req.body.data.id).lean();
    expect(v!.status).toBe('APPROVED');
    expect(await SlotLock.countDocuments({ booking: v!._id })).toBe(4);
    expect(r!.status).toBe('PENDING');
    expect(await SlotLock.countDocuments({ booking: r!._id })).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(auditsBefore);
    expect(await Notification.countDocuments({ type: 'BOOKING_DISPLACED' })).toBe(0);
    await assertInvariants();
  });
});

describe('slot-lock storage', () => {
  it('stores one lock per half hour using UTC instants', async () => {
    const res = await cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '09:00', '10:30'));
    expect(res.status).toBe(201);
    const locks = await SlotLock.find({ booking: res.body.data.id }).sort({ slot: 1 }).lean();
    expect(locks.map((l) => l.slot.toISOString())).toEqual(
      ['09:00', '09:30', '10:00'].map((t) => istToUtc(date, t).toISOString()),
    );
  });
});
