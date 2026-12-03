import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { User } from '../src/models/index.js';
import { buildWorld, clearData, CSRF, PASSWORD, signIn, startTestApp, stopTestApp, type World } from './helpers.js';

let app: Express;
let world: World;

beforeAll(async () => {
  ({ app } = await startTestApp());
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearData();
  world = await buildWorld();
});

const cookieOf = (res: request.Response) => {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith('ir.sid='));
};

describe('authentication', () => {
  it('signs in with valid credentials and sets a hardened session cookie', async () => {
    const res = await request(app).post('/api/auth/login').set(CSRF).send({ email: 'CSE@test.dev', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: 'cse@test.dev', role: 'COORDINATOR' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    const cookie = cookieOf(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('rejects a wrong password and an unknown email with the same error', async () => {
    const wrong = await request(app).post('/api/auth/login').set(CSRF).send({ email: 'cse@test.dev', password: 'nope-nope-1' });
    const unknown = await request(app).post('/api/auth/login').set(CSRF).send({ email: 'ghost@test.dev', password: 'nope-nope-1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('validates the login payload', async () => {
    const res = await request(app).post('/api/auth/login').set(CSRF).send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('issues a new session id on login (no session fixation)', async () => {
    const agent = request.agent(app);
    const first = await agent.post('/api/auth/login').set(CSRF).send({ email: 'cse@test.dev', password: PASSWORD });
    const second = await agent.post('/api/auth/login').set(CSRF).send({ email: 'cse@test.dev', password: PASSWORD });
    expect(cookieOf(first)).toBeDefined();
    expect(cookieOf(second)).toBeDefined();
    expect(cookieOf(first)!.split(';')[0]).not.toBe(cookieOf(second)!.split(';')[0]);
  });

  it('requires a session for protected routes and ends it on logout', async () => {
    expect((await request(app).get('/api/auth/session')).status).toBe(401);
    const client = await signIn(app, 'cse@test.dev');
    expect((await client.get('/api/auth/session')).status).toBe(200);
    expect((await client.post('/api/auth/logout')).status).toBe(200);
    expect((await client.get('/api/auth/session')).status).toBe(401);
  });

  it('refuses deactivated accounts and revokes their live sessions immediately', async () => {
    const coordinator = await signIn(app, 'cse@test.dev');
    const admin = await signIn(app, 'admin@test.dev');
    const res = await admin.patch(`/api/users/${world.users.cse!.id}`, { isActive: false });
    expect(res.status).toBe(200);
    expect((await coordinator.get('/api/auth/session')).status).toBe(401);
    const login = await request(app).post('/api/auth/login').set(CSRF).send({ email: 'cse@test.dev', password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('applies role changes to existing sessions immediately', async () => {
    const coordinator = await signIn(app, 'cse@test.dev');
    const admin = await signIn(app, 'admin@test.dev');
    await admin.patch(`/api/users/${world.users.cse!.id}`, { role: 'FACULTY' });
    expect((await coordinator.get('/api/auth/session')).status).toBe(401);
  });

  it('signs out other sessions when the password changes', async () => {
    const deviceA = await signIn(app, 'cse@test.dev');
    const deviceB = await signIn(app, 'cse@test.dev');
    const res = await deviceA.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'NewPassword456' });
    expect(res.status).toBe(200);
    expect((await deviceA.get('/api/auth/session')).status).toBe(200);
    expect((await deviceB.get('/api/auth/session')).status).toBe(401);
    const login = await request(app).post('/api/auth/login').set(CSRF).send({ email: 'cse@test.dev', password: 'NewPassword456' });
    expect(login.status).toBe(200);
  });

  it('stores only a bcrypt hash of the password', async () => {
    const user = await User.findOne({ email: 'cse@test.dev' }).select('+passwordHash').lean();
    expect(user!.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(user!.passwordHash).not.toContain(PASSWORD);
  });

  it('persists sessions in MongoDB', async () => {
    await signIn(app, 'cse@test.dev');
    const sessions = await mongoose.connection.collection('sessions').countDocuments({ 'session.userId': world.users.cse!.id.toString() });
    expect(sessions).toBe(1);
  });
});

describe('CSRF and transport protections', () => {
  it('rejects state-changing requests without the anti-forgery header', async () => {
    const client = await signIn(app, 'cse@test.dev');
    const res = await client.agent.post('/api/auth/logout').send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_REJECTED');
  });

  it('rejects requests from origins that are not allow-listed', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set({ ...CSRF, Origin: 'https://evil.example' })
      .send({ email: 'cse@test.dev', password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_REJECTED');
  });

  it('does not grant CORS credentials to unknown origins', async () => {
    const res = await request(app).options('/api/bookings').set({ Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const ok = await request(app).options('/api/bookings').set({ Origin: 'http://localhost:5180', 'Access-Control-Request-Method': 'POST' });
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5180');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
  });

  it('sends security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('returns structured errors for malformed JSON and unknown routes', async () => {
    const bad = await request(app).post('/api/auth/login').set({ ...CSRF, 'Content-Type': 'application/json' }).send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    const missing = await request(app).get('/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});

describe('login rate limiting', () => {
  it('blocks repeated attempts for the same account', async () => {
    const { app: limited } = await startTestApp({ LOGIN_RATE_LIMIT: '3' });
    await buildWorld();
    const attempt = () => request(limited).post('/api/auth/login').set(CSRF).send({ email: 'cse@test.dev', password: 'wrong-pass-1' });
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });

  it('does not count successful sign-ins', async () => {
    const { app: limited } = await startTestApp({ LOGIN_RATE_LIMIT: '2' });
    await buildWorld();
    for (let i = 0; i < 4; i++) {
      const res = await request(limited).post('/api/auth/login').set(CSRF).send({ email: 'ece@test.dev', password: PASSWORD });
      expect(res.status).toBe(200);
    }
  });
});

describe('read-only demo mode', () => {
  it('allows sign-in and reads but blocks every write', async () => {
    const { app: demo } = await startTestApp({ DEMO_READ_ONLY: 'true' });
    world = await buildWorld();
    const admin = await signIn(demo, 'admin@test.dev');
    expect((await admin.get('/api/resources')).status).toBe(200);
    const res = await admin.post('/api/catalog/departments', { code: 'NEW', name: 'New department' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('DEMO_READ_ONLY');
    expect((await admin.post('/api/auth/logout')).status).toBe(200);
  });
});
