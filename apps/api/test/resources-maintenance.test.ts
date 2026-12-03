import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Booking, Resource, SlotLock } from '../src/models/index.js';
import { bookingBody, buildWorld, clearData, futureWeekday, signInAll, startTestApp, stopTestApp, type World } from './helpers.js';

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

const newResource = (extra: Record<string, unknown> = {}) => ({
  code: 'ab1-a301',
  name: 'Classroom A301',
  type: 'CLASSROOM',
  buildingId: world.buildings.AB1.toString(),
  wing: 'A',
  floor: 3,
  capacity: 80,
  facilities: ['PROJECTOR', 'WIFI'],
  operatingHours: { open: '08:00', close: '18:00', days: [1, 2, 3, 4, 5] },
  ...extra,
});

describe('resource management', () => {
  it('creates, reads and updates a resource', async () => {
    const created = await c.admin.post('/api/resources', newResource());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ code: 'AB1-A301', capacity: 80, status: 'ACTIVE' });
    expect(created.body.data.building.code).toBe('AB1');
    const id = created.body.data.id;
    const updated = await c.admin.put(`/api/resources/${id}`, newResource({ capacity: 90, name: 'Renamed' }));
    expect(updated.body.data).toMatchObject({ capacity: 90, name: 'Renamed' });
    const detail = await c.faculty.get(`/api/resources/${id}`);
    expect(detail.body.data.resource.name).toBe('Renamed');
  });

  it('validates placement and input', async () => {
    expect((await c.admin.post('/api/resources', newResource({ wing: 'Z' }))).status).toBe(400);
    expect((await c.admin.post('/api/resources', newResource({ floor: 9 }))).status).toBe(400);
    expect((await c.admin.post('/api/resources', newResource({ capacity: 0 }))).status).toBe(400);
    expect((await c.admin.post('/api/resources', newResource({ facilities: ['JACUZZI'] }))).status).toBe(400);
    expect((await c.admin.post('/api/resources', newResource({ code: 'HALL' }))).status).toBe(409);
  });

  it('filters by type, capacity, facilities, accessibility and free time window', async () => {
    const byCap = await c.cse.get('/api/resources?minCapacity=140&pageSize=50');
    expect(byCap.body.data.every((r: { capacity: number }) => r.capacity >= 140)).toBe(true);
    const lab = await c.cse.get('/api/resources?type=LAB');
    expect(lab.body.data.map((r: { code: string }) => r.code)).toEqual(['LAB']);
    const pa = await c.cse.get('/api/resources?facilities=PA_SYSTEM,STAGE');
    expect(pa.body.data.map((r: { code: string }) => r.code)).toEqual(['FAR']);
    const accessible = await c.cse.get('/api/resources?accessible=true&pageSize=50');
    expect(accessible.body.data.map((r: { code: string }) => r.code)).not.toContain('STAIRS');

    await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const free = await c.cse.get(`/api/resources?availableDate=${date}&availableStart=10:30&availableEnd=11:30&pageSize=50`);
    const codes = free.body.data.map((r: { code: string }) => r.code);
    expect(codes).not.toContain('HALL'); // booked
    expect(codes).toContain('EARLY'); // closes exactly at 11:30, so the window still fits
    expect(codes).toContain('SAME-WING');
  });

  it('refuses to deactivate a resource with upcoming bookings, and keeps history when deactivated', async () => {
    const booking = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const refused = await c.admin.patch(`/api/resources/${world.rooms.HALL}/status`, { status: 'INACTIVE', reason: 'Demolition planned' });
    expect(refused.status).toBe(409);
    await c.cse.post(`/api/bookings/${booking.body.data.id}/cancel`, { reason: 'Moving elsewhere' });
    const ok = await c.admin.patch(`/api/resources/${world.rooms.HALL}/status`, { status: 'INACTIVE', reason: 'Demolition planned' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('INACTIVE');
    expect(await Resource.countDocuments({ _id: world.rooms.HALL })).toBe(1);
    expect(await Booking.countDocuments({ resource: world.rooms.HALL })).toBe(1);
    const list = await c.cse.get('/api/resources?pageSize=50');
    expect(list.body.data.map((r: { code: string }) => r.code)).not.toContain('HALL');
    const res = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '14:00', '15:00'));
    expect(res.status).toBe(422);
  });
});

describe('maintenance blocks', () => {
  const block = (extra: Record<string, unknown> = {}) => ({
    resourceId: world.rooms.HALL!.toString(),
    startDate: date,
    startTime: '09:00',
    endDate: date,
    endTime: '12:00',
    reason: 'Projector replacement',
    ...extra,
  });

  it('blocks bookings during maintenance and releases the slots when cancelled', async () => {
    const res = await c.admin.post('/api/maintenance', block());
    expect(res.status).toBe(201);
    expect(await SlotLock.countDocuments({ kind: 'MAINTENANCE' })).toBe(6);
    const booking = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '11:00', '12:00'));
    expect(booking.status).toBe(409);
    const grid = await c.faculty.get(`/api/availability?date=${date}&resourceId=${world.rooms.HALL}`);
    expect(grid.body.data.resources[0].blocks[0]).toMatchObject({ kind: 'MAINTENANCE', status: 'MAINTENANCE' });
    const cancelled = await c.admin.post(`/api/maintenance/${res.body.data.id}/cancel`);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect(await SlotLock.countDocuments()).toBe(0);
    expect((await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '11:00', '12:00'))).status).toBe(201);
  });

  it('refuses to silently overlap bookings, and displaces them only when asked', async () => {
    const b = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const refused = await c.admin.post('/api/maintenance', block());
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.bookings).toHaveLength(1);
    const forced = await c.admin.post('/api/maintenance', block({ displaceConflicts: true }));
    expect(forced.status).toBe(201);
    expect(forced.body.meta.displaced).toBe(1);
    const displaced = await Booking.findById(b.body.data.id).lean();
    expect(displaced!.status).toBe('DISPLACED');
    expect(displaced!.decisionReason).toBe('Projector replacement');
  });

  it('rejects maintenance that ends before it starts', async () => {
    const res = await c.admin.post('/api/maintenance', block({ endTime: '08:00' }));
    expect(res.status).toBe(400);
  });
});

describe('campus setup', () => {
  it('manages departments and buildings', async () => {
    const dept = await c.admin.post('/api/catalog/departments', { code: 'mech', name: 'Mechanical Engineering' });
    expect(dept.body.data.code).toBe('MECH');
    expect((await c.admin.post('/api/catalog/departments', { code: 'MECH', name: 'Duplicate' })).status).toBe(409);
    const building = await c.admin.post('/api/catalog/buildings', { code: 'NB', name: 'New Block', wings: ['A'], floors: 3, position: { x: 10, y: 10 } });
    expect(building.status).toBe(201);
    const removeWing = await c.admin.put(`/api/catalog/buildings/${world.buildings.AB1}`, { code: 'AB1', name: 'Academic Block 1', wings: ['A'], floors: 4, position: { x: 0, y: 0 } });
    expect(removeWing.status).toBe(409); // wing B is in use
    const inUse = await c.admin.agent.delete(`/api/catalog/departments/${world.depts.CSE}`).set('X-IntelliReserve-CSRF', '1');
    expect(inUse.status).toBe(409);
    // A department referenced only by bookings is kept too, so history stays resolvable.
    const archived = await c.admin.post('/api/catalog/departments', { code: 'ARCH', name: 'Archived Department' });
    const booked = await c.admin.post(
      '/api/bookings',
      bookingBody(world.rooms.HALL!, futureWeekday(), '14:00', '15:00', { departmentId: archived.body.data.id }),
    );
    expect(booked.status).toBe(201);
    const withBookings = await c.admin.agent.delete(`/api/catalog/departments/${archived.body.data.id}`).set('X-IntelliReserve-CSRF', '1');
    expect(withBookings.status).toBe(409);
    const unused = await c.admin.agent.delete(`/api/catalog/departments/${dept.body.data.id}`).set('X-IntelliReserve-CSRF', '1');
    expect(unused.status).toBe(200);
  });

  it('manages users with validation', async () => {
    const created = await c.admin.post('/api/users', { name: 'New Coordinator', email: 'new@test.dev', role: 'COORDINATOR', departmentId: world.depts.ECE.toString(), password: 'Password999' });
    expect(created.status).toBe(201);
    expect(created.body.data.department.code).toBe('ECE');
    const noDept = await c.admin.post('/api/users', { name: 'No Dept', email: 'nodept@test.dev', role: 'COORDINATOR', password: 'Password999' });
    expect(noDept.status).toBe(400);
    const weak = await c.admin.post('/api/users', { name: 'Weak', email: 'weak@test.dev', role: 'FACULTY', password: 'short' });
    expect(weak.status).toBe(400);
    const list = await c.admin.get('/api/users?role=COORDINATOR&pageSize=50');
    expect(list.body.data.every((u: { role: string }) => u.role === 'COORDINATOR')).toBe(true);
  });
});
