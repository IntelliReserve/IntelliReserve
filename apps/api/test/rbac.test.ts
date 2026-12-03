import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
let c: Record<'admin' | 'admin2' | 'cse' | 'cse2' | 'ece' | 'placement' | 'clubs' | 'faculty', Client>;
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

describe('role-based access control (enforced server-side)', () => {
  it.each([
    ['GET', '/api/users'],
    ['GET', '/api/audit-logs'],
    ['GET', '/api/analytics/overview?from=2026-01-01&to=2026-01-31'],
    ['GET', '/api/analytics/export?report=bookings&from=2026-01-01&to=2026-01-31'],
    ['POST', '/api/catalog/departments'],
    ['POST', '/api/resources'],
    ['POST', '/api/maintenance'],
  ])('forbids coordinators and faculty from %s %s', async (method, url) => {
    for (const client of [c.cse, c.faculty]) {
      const res = method === 'GET' ? await client.get(url) : await client.post(url, {});
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('lets faculty browse resources and availability but not book', async () => {
    expect((await c.faculty.get('/api/resources')).status).toBe(200);
    expect((await c.faculty.get(`/api/availability?date=${date}`)).status).toBe(200);
    const res = await c.faculty.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    expect(res.status).toBe(403);
    expect((await c.faculty.get('/api/bookings')).status).toBe(403);
  });

  it('stops coordinators from approving, rejecting or overriding', async () => {
    const created = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const id = created.body.data.id;
    expect((await c.cse.post(`/api/bookings/${id}/approve`, {})).status).toBe(403);
    expect((await c.cse.post(`/api/bookings/${id}/reject`, { reason: 'Self rejection' })).status).toBe(403);
    expect((await c.cse.post(`/api/bookings/${id}/override`, { reason: 'Self override request', confirm: true })).status).toBe(403);
  });

  it('never lets coordinators assign CRITICAL priority', async () => {
    const res = await c.placement.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00', {
      priority: 'CRITICAL', priorityJustification: 'This is extremely important to us',
    }));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRIORITY_NOT_ALLOWED');
  });

  it('requires a justification for HIGH priority', async () => {
    const res = await c.placement.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00', { priority: 'HIGH' }));
    expect(res.status).toBe(400);
  });

  it('prevents coordinators booking on behalf of another department', async () => {
    const res = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00', { departmentId: world.depts.ECE.toString() }));
    expect(res.status).toBe(403);
  });

  it('scopes booking visibility by ownership and department', async () => {
    const created = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const id = created.body.data.id;
    expect((await c.cse.get(`/api/bookings/${id}`)).status).toBe(200);
    expect((await c.cse2.get(`/api/bookings/${id}`)).status).toBe(200); // same department
    expect((await c.ece.get(`/api/bookings/${id}`)).status).toBe(404); // other department: existence not revealed
    expect((await c.faculty.get(`/api/bookings/${id}`)).status).toBe(404);
    expect((await c.admin.get(`/api/bookings/${id}`)).status).toBe(200);

    const dept = await c.cse2.get('/api/bookings?scope=department');
    expect(dept.body.data.map((b: { id: string }) => b.id)).toContain(id);
    const other = await c.ece.get('/api/bookings?scope=department');
    expect(other.body.data).toHaveLength(0);
    expect((await c.cse.get('/api/bookings?scope=all')).status).toBe(403);
  });

  it('lets only the requester (or an admin) cancel, even within a department', async () => {
    const created = await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const id = created.body.data.id;
    expect((await c.cse2.post(`/api/bookings/${id}/cancel`, { reason: 'Not mine to cancel' })).status).toBe(403);
    expect((await c.ece.post(`/api/bookings/${id}/cancel`, { reason: 'Not mine to cancel' })).status).toBe(404);
    expect((await c.admin.post(`/api/bookings/${id}/cancel`, { reason: 'Administrative cancellation' })).status).toBe(200);
  });

  it('hides tentative holds of other departments in the availability grid', async () => {
    await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00', { title: 'Secret CSE planning' }));
    const res = await c.ece.get(`/api/availability?date=${date}&resourceId=${world.rooms.HALL}`);
    const block = res.body.data.resources[0].blocks[0];
    expect(block.title).toBe('Tentative hold');
    expect(block.canView).toBe(false);
    const own = await c.cse2.get(`/api/availability?date=${date}&resourceId=${world.rooms.HALL}`);
    expect(own.body.data.resources[0].blocks[0].title).toBe('Secret CSE planning');
  });

  it('prevents an admin from demoting or deactivating themselves', async () => {
    const res = await c.admin.patch(`/api/users/${world.users.admin!.id}`, { role: 'COORDINATOR' });
    expect(res.status).toBe(400);
  });

  it('keeps notifications private to their owner', async () => {
    await c.cse.post('/api/bookings', bookingBody(world.rooms.HALL!, date, '10:00', '11:00'));
    const mine = await c.cse.get('/api/notifications');
    const id = mine.body.data[0].id;
    expect((await c.ece.post(`/api/notifications/${id}/read`)).status).toBe(404);
    expect((await c.cse.post(`/api/notifications/${id}/read`)).status).toBe(200);
  });
});
