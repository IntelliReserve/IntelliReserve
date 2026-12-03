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
  type World,
} from './helpers.js';

let app: Express;
let world: World;
let c: Awaited<ReturnType<typeof signInAll>>;
const date = futureWeekday(4);
const justification = 'Recruiter can only visit on this specific date';

beforeAll(async () => {
  ({ app } = await startTestApp());
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearData();
  world = await buildWorld();
  c = await signInAll(app, world);
});

async function approvedClub(extra: Record<string, unknown> = {}) {
  const res = await c.clubs.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00', { attendees: 100, requiredFacilities: ['PA_SYSTEM'], ...extra }));
  await c.admin.post(`/api/bookings/${res.body.data.id}/approve`, {});
  return res.body.data.id as string;
}
const overrideRequest = (priority = 'HIGH', client = c?.placement) =>
  client.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:30', '11:30', { priority, priorityJustification: justification, overrideRequested: true, attendees: 120 }));

describe('override requests', () => {
  it('stores an override request without taking the slots', async () => {
    await approvedClub();
    const res = await overrideRequest();
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'PENDING', holdsSlots: false, isOverrideRequest: true });
    expect(res.body.data.conflictsWith).toHaveLength(1);
    expect(await SlotLock.countDocuments({ booking: res.body.data.id })).toBe(0);
  });

  it('refuses override requests that do not outrank the existing booking', async () => {
    await approvedClub();
    const normal = await c.placement.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:30', '11:30', { overrideRequested: true }));
    expect(normal.status).toBe(409);
    expect(normal.body.error.code).toBe('OVERRIDE_NOT_ALLOWED');
  });

  it('never overrides an equal-priority booking', async () => {
    const res = await c.clubs.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00', { priority: 'HIGH', priorityJustification: justification }));
    await c.admin.post(`/api/bookings/${res.body.data.id}/approve`, {});
    const req = await overrideRequest();
    expect(req.status).toBe(409);
    expect(req.body.error.code).toBe('OVERRIDE_NOT_ALLOWED');
  });

  it('previews exactly which bookings an override would displace', async () => {
    const victim = await approvedClub();
    const req = await overrideRequest();
    const preview = await c.admin.get(`/api/bookings/${req.body.data.id}/override-preview`);
    expect(preview.body.data.allowed).toBe(true);
    expect(preview.body.data.affected.map((a: { id: string }) => a.id)).toEqual([victim]);
  });

  it('requires explicit confirmation and a reason', async () => {
    await approvedClub();
    const req = await overrideRequest();
    expect((await c.admin.post(`/api/bookings/${req.body.data.id}/override`, { reason: 'Placement drive' })).status).toBe(400);
    expect((await c.admin.post(`/api/bookings/${req.body.data.id}/override`, { confirm: true })).status).toBe(400);
  });

  it('cannot be approved normally while the slots are held', async () => {
    await approvedClub();
    const req = await overrideRequest();
    const res = await c.admin.post(`/api/bookings/${req.body.data.id}/approve`, {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_CONFLICT');
  });

  it('displaces the lower-priority booking atomically, with notifications, audit and suggestions', async () => {
    const victimId = await approvedClub();
    const req = await overrideRequest();
    const res = await c.admin.post(`/api/bookings/${req.body.data.id}/override`, { reason: 'Placement drive takes precedence', confirm: true });
    expect(res.status).toBe(200);
    expect(res.body.data.booking).toMatchObject({ status: 'APPROVED', holdsSlots: true });
    expect(res.body.data.displaced).toHaveLength(1);
    expect(res.body.data.displaced[0]).toMatchObject({ id: victimId, status: 'DISPLACED', holdsSlots: false, displacedBy: req.body.data.id });
    expect(res.body.data.suggestions[0].candidates.length).toBeGreaterThan(0);

    expect(await SlotLock.countDocuments({ booking: victimId })).toBe(0);
    expect(await SlotLock.countDocuments({ booking: req.body.data.id })).toBe(2);
    const victimNotes = await Notification.find({ user: world.users.clubs!.id }).lean();
    expect(victimNotes.map((n) => n.type)).toEqual(expect.arrayContaining(['BOOKING_DISPLACED', 'REALLOCATION_AVAILABLE']));
    const audits = await AuditLog.find({ action: { $in: ['BOOKING_OVERRIDE_AUTHORIZED', 'BOOKING_DISPLACED'] } }).lean();
    expect(audits).toHaveLength(2);
    expect(audits.every((a) => a.reason === 'Placement drive takes precedence')).toBe(true);
  });

  it('lets an admin elevate to CRITICAL to displace a HIGH booking, but never lower priority', async () => {
    const high = await c.clubs.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '12:00', { priority: 'HIGH', priorityJustification: justification }));
    await c.admin.post(`/api/bookings/${high.body.data.id}/approve`, {});
    // An admin creates a HIGH request that conflicts with an equal-priority booking -> refused at creation,
    // so create it as CRITICAL directly (admins may assign any priority).
    const critical = await c.admin.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00', { priority: 'CRITICAL', overrideRequested: true, departmentId: world.depts.TPC.toString() }));
    expect(critical.status).toBe(201);
    const lower = await c.admin.post(`/api/bookings/${critical.body.data.id}/override`, { reason: 'Convocation rehearsal', confirm: true, elevateTo: 'HIGH' });
    expect(lower.status).toBe(400);
    const ok = await c.admin.post(`/api/bookings/${critical.body.data.id}/override`, { reason: 'Convocation rehearsal', confirm: true });
    expect(ok.status).toBe(200);
    expect((await Booking.findById(high.body.data.id).lean())!.status).toBe('DISPLACED');
  });

  it('refuses to override a maintenance block', async () => {
    await c.admin.post('/api/maintenance', { resourceId: world.rooms.HALL!.toString(), startDate: date, startTime: '09:00', endDate: date, endTime: '13:00', reason: 'Wiring inspection' });
    const req = await overrideRequest();
    expect(req.status).toBe(409);
    expect(req.body.error.details.maintenance).toBe(true);
  });
});

describe('reallocation suggestions', () => {
  async function displacedVictim(extra: Record<string, unknown> = {}) {
    const victimId = await approvedClub(extra);
    const req = await overrideRequest();
    await c.admin.post(`/api/bookings/${req.body.data.id}/override`, { reason: 'Placement drive takes precedence', confirm: true });
    return victimId;
  }

  it('applies every hard constraint and ranks the rest deterministically', async () => {
    const victimId = await displacedVictim();
    // Occupy OTHER-WING during the window so it must be excluded.
    await c.ece.post('/api/bookings', bookingBody(world.rooms['OTHER-WING']!, date, '11:00', '11:30'));
    const res = await c.clubs.get(`/api/bookings/${victimId}/alternatives?limit=10`);
    expect(res.status).toBe(200);
    const codes = res.body.data.candidates.map((x: { resource: { code: string } }) => x.resource.code);
    // HALL is the origin; SMALL too small; NO-PA lacks PA; EARLY closes at 11:30; CLOSED in maintenance;
    // LAB too small and no PA; OTHER-WING occupied. STAIRS is allowed (no accessibility requirement).
    expect(codes).toEqual(['SAME-WING', 'STAIRS', 'FAR']);
    // CLOSED (status MAINTENANCE) is excluded by the query itself, so it is never evaluated.
    expect(res.body.data.rejectedByConstraint).toEqual({ SAME_RESOURCE: 1, CAPACITY: 2, FACILITIES: 1, OPERATING_HOURS: 1, OCCUPIED: 1 });
    expect(res.body.data.evaluatedCount).toBe(9);
    const top = res.body.data.candidates[0];
    expect(top.components.floorProximity).toBe(0.75);
    expect(top.components.buildingProximity).toBe(1);
    expect(top.explanation.length).toBeGreaterThanOrEqual(3);
    const again = await c.clubs.get(`/api/bookings/${victimId}/alternatives?limit=10`);
    expect(again.body.data.candidates.map((x: { score: number }) => x.score)).toEqual(res.body.data.candidates.map((x: { score: number }) => x.score));
  });

  it('respects the accessibility requirement', async () => {
    const victimId = await displacedVictim({ accessibilityRequired: true });
    const res = await c.clubs.get(`/api/bookings/${victimId}/alternatives?limit=10`);
    const codes = res.body.data.candidates.map((x: { resource: { code: string } }) => x.resource.code);
    expect(codes).not.toContain('STAIRS');
    expect(res.body.data.rejectedByConstraint.ACCESSIBILITY).toBe(1);
  });

  it('reallocates transactionally: new booking holds slots, original becomes REALLOCATED', async () => {
    const victimId = await displacedVictim();
    const target = world.rooms['SAME-WING']!.toString();
    const res = await c.clubs.post(`/api/bookings/${victimId}/reallocate`, { resourceId: target });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'APPROVED', reallocatedFrom: victimId, holdsSlots: true });
    expect(res.body.data.resource.code).toBe('SAME-WING');
    const original = await Booking.findById(victimId).lean();
    expect(original!.status).toBe('REALLOCATED');
    expect(original!.reallocatedTo!.toString()).toBe(res.body.data.id);
    expect(await SlotLock.countDocuments({ booking: res.body.data.id })).toBe(4);
    expect(await Notification.countDocuments({ type: 'BOOKING_REALLOCATED' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'BOOKING_REALLOCATED', entityId: victimId })).toBe(1);
    // A reallocated booking cannot be reallocated again.
    expect((await c.clubs.post(`/api/bookings/${victimId}/reallocate`, { resourceId: world.rooms.FAR!.toString() })).status).toBe(409);
  });

  it('re-validates at acceptance time', async () => {
    const victimId = await displacedVictim();
    const tooSmall = await c.clubs.post(`/api/bookings/${victimId}/reallocate`, { resourceId: world.rooms.SMALL!.toString() });
    expect(tooSmall.status).toBe(422);
    await c.ece.post('/api/bookings', bookingBody(world.rooms['SAME-WING']!, date, '11:30', '12:30'));
    const taken = await c.clubs.post(`/api/bookings/${victimId}/reallocate`, { resourceId: world.rooms['SAME-WING']!.toString() });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('SLOT_CONFLICT');
    expect((await Booking.findById(victimId).lean())!.status).toBe('DISPLACED');
  });

  it('only lets the requester or an admin accept', async () => {
    const victimId = await displacedVictim();
    const res = await c.placement.post(`/api/bookings/${victimId}/reallocate`, { resourceId: world.rooms['SAME-WING']!.toString() });
    expect(res.status).toBe(404);
  });

  it('allows a displaced booking to be cancelled instead', async () => {
    const victimId = await displacedVictim();
    const res = await c.clubs.post(`/api/bookings/${victimId}/cancel`, { reason: 'Event moved online' });
    expect(res.body.data.status).toBe('CANCELLED');
  });
});
