import { randomUUID } from 'node:crypto';
import { addDays, dayOfWeek, todayIst, type Facility, type ResourceType, type Role } from '@intellireserve/shared';
import type { Express } from 'express';
import mongoose, { type Types } from 'mongoose';
import request from 'supertest';
import { inject } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv, type Env } from '../src/config/env.js';
import { syncAllIndexes } from '../src/lib/db.js';
import { createLogger, setLogger } from '../src/lib/logger.js';
import { hashPassword, setBcryptRounds } from '../src/modules/auth/password.js';
import { Building, Department, Resource, User } from '../src/models/index.js';

export const PASSWORD = 'Password123';
export const CSRF = { 'X-IntelliReserve-CSRF': '1' };

export async function startTestApp(overrides: Record<string, string> = {}): Promise<{ app: Express; env: Env }> {
  setLogger(createLogger('silent'));
  setBcryptRounds(4);
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    LIFECYCLE_SWEEP: 'false',
    LOGIN_RATE_LIMIT: '1000',
    ENABLE_API_DOCS: 'true',
    ...overrides,
  });
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(inject('mongoUri'), { dbName: `ir_test_${randomUUID().slice(0, 8)}` });
  }
  await mongoose.connection.db!.dropDatabase();
  await syncAllIndexes();
  return { app: createApp(env), env };
}

export async function stopTestApp() {
  await mongoose.connection.db?.dropDatabase().catch(() => undefined);
  await mongoose.disconnect();
}

/** Remove all data but keep indexes (fast reset between tests). */
export async function clearData() {
  const db = mongoose.connection.db!;
  for (const c of await db.collections()) await c.deleteMany({});
}

/** Next date at least `minDays` ahead that falls on Monday–Friday. */
export function futureWeekday(minDays = 3): string {
  let d = addDays(todayIst(), minDays);
  while (dayOfWeek(d) === 0 || dayOfWeek(d) === 6) d = addDays(d, 1);
  return d;
}

export interface World {
  depts: Record<'CSE' | 'ECE' | 'TPC' | 'SAC', Types.ObjectId>;
  buildings: Record<'AB1' | 'AB2' | 'CC', Types.ObjectId>;
  rooms: Record<string, Types.ObjectId>;
  users: Record<string, { id: Types.ObjectId; email: string; role: Role }>;
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** A small, fully known campus for integration tests. */
export async function buildWorld(): Promise<World> {
  const [CSE, ECE, TPC, SAC] = await Department.create([
    { code: 'CSE', name: 'Computer Science' },
    { code: 'ECE', name: 'Electronics' },
    { code: 'TPC', name: 'Placement Cell' },
    { code: 'SAC', name: 'Student Activities' },
  ]);
  const [AB1, AB2, CC] = await Building.create([
    { code: 'AB1', name: 'Academic Block 1', wings: ['A', 'B'], floors: 4, position: { x: 0, y: 0 } },
    { code: 'AB2', name: 'Academic Block 2', wings: ['A'], floors: 4, position: { x: 300, y: 400 } },
    { code: 'CC', name: 'Convention Centre', wings: ['MAIN'], floors: 2, position: { x: 2000, y: 0 } },
  ]);
  const room = (
    code: string,
    building: Types.ObjectId,
    wing: string,
    floor: number,
    capacity: number,
    facilities: Facility[],
    extra: Partial<{ type: ResourceType; wheelchair: boolean; open: string; close: string; days: number[]; status: string }> = {},
  ) => ({
    code,
    name: `Room ${code}`,
    type: extra.type ?? 'SEMINAR_HALL',
    building,
    wing,
    floor,
    capacity,
    facilities,
    accessibility: { wheelchairAccessible: extra.wheelchair ?? true, hearingLoop: false, notes: '' },
    operatingHours: { open: extra.open ?? '08:00', close: extra.close ?? '20:00', days: extra.days ?? ALL_DAYS },
    status: extra.status ?? 'ACTIVE',
  });
  const created = await Resource.create([
    room('HALL', AB1!._id, 'A', 1, 150, ['PROJECTOR', 'PA_SYSTEM']),
    room('SAME-WING', AB1!._id, 'A', 2, 130, ['PROJECTOR', 'PA_SYSTEM']),
    room('OTHER-WING', AB1!._id, 'B', 1, 130, ['PROJECTOR', 'PA_SYSTEM']),
    room('FAR', CC!._id, 'MAIN', 0, 400, ['PROJECTOR', 'PA_SYSTEM', 'STAGE']),
    room('SMALL', AB1!._id, 'A', 1, 40, ['PROJECTOR', 'PA_SYSTEM']),
    room('NO-PA', AB1!._id, 'A', 1, 140, ['PROJECTOR']),
    room('STAIRS', AB2!._id, 'A', 3, 140, ['PROJECTOR', 'PA_SYSTEM'], { wheelchair: false }),
    room('EARLY', AB2!._id, 'A', 0, 140, ['PROJECTOR', 'PA_SYSTEM'], { close: '11:30' }),
    room('CLOSED', AB1!._id, 'B', 2, 140, ['PROJECTOR', 'PA_SYSTEM'], { status: 'MAINTENANCE' }),
    room('LAB', AB1!._id, 'B', 0, 60, ['COMPUTERS'], { type: 'LAB' }),
  ]);
  const rooms = Object.fromEntries(created.map((r) => [r.code, r._id]));
  const passwordHash = await hashPassword(PASSWORD);
  const userSpecs: Array<[string, Role, Types.ObjectId | null]> = [
    ['admin', 'ADMIN', null],
    ['admin2', 'ADMIN', null],
    ['cse', 'COORDINATOR', CSE!._id],
    ['cse2', 'COORDINATOR', CSE!._id],
    ['ece', 'COORDINATOR', ECE!._id],
    ['placement', 'COORDINATOR', TPC!._id],
    ['clubs', 'COORDINATOR', SAC!._id],
    ['faculty', 'FACULTY', CSE!._id],
  ];
  const users: World['users'] = {};
  for (const [key, role, department] of userSpecs) {
    const email = `${key}@test.dev`;
    const u = await User.create({ name: key.toUpperCase(), email, role, department, passwordHash });
    users[key] = { id: u._id, email, role };
  }
  return {
    depts: { CSE: CSE!._id, ECE: ECE!._id, TPC: TPC!._id, SAC: SAC!._id },
    buildings: { AB1: AB1!._id, AB2: AB2!._id, CC: CC!._id },
    rooms,
    users,
  };
}

/** A logged-in supertest agent. All mutating helpers send the CSRF header. */
export async function signIn(app: Express, email: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set(CSRF).send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    agent,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: object) => agent.post(url).set(CSRF).send(body ?? {}),
    put: (url: string, body?: object) => agent.put(url).set(CSRF).send(body ?? {}),
    patch: (url: string, body?: object) => agent.patch(url).set(CSRF).send(body ?? {}),
  };
}
export type Client = Awaited<ReturnType<typeof signIn>>;

/** Sign in every user of the test world in parallel. */
export async function signInAll(app: Express, world: World) {
  const keys = ['admin', 'admin2', 'cse', 'cse2', 'ece', 'placement', 'clubs', 'faculty'] as const;
  const clients = await Promise.all(keys.map((k) => signIn(app, world.users[k]!.email)));
  return Object.fromEntries(keys.map((k, i) => [k, clients[i]!])) as Record<(typeof keys)[number], Client>;
}

export function bookingBody(resourceId: Types.ObjectId | string, date: string, start: string, end: string, extra: Record<string, unknown> = {}) {
  return {
    resourceId: resourceId.toString(),
    date,
    startTime: start,
    endTime: end,
    title: 'Test event',
    purpose: 'Integration test booking request',
    attendees: 100,
    requiredFacilities: [],
    ...extra,
  };
}
