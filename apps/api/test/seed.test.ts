import { enumerateSlots, intervalsOverlap } from '@intellireserve/shared';
import type { Express } from 'express';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Booking, Notification, SlotLock } from '../src/models/index.js';
import { seedDatabase, type SeedSummary } from '../src/seed/seed.js';
import request from 'supertest';
import { CSRF, startTestApp, stopTestApp } from './helpers.js';

let app: Express;
let summary: SeedSummary;
const SEED_NOW = new Date('2026-03-02T05:30:00Z'); // 11:00 IST on the reference date

beforeAll(async () => {
  ({ app } = await startTestApp());
  summary = await seedDatabase({ referenceDate: '2026-03-02', now: SEED_NOW });
});
afterAll(stopTestApp);

describe('seed script', () => {
  it('is deterministic for a given reference date', async () => {
    const first = await Booking.find().sort({ _id: 1 }).select('reference resource start status').lean();
    const again = await seedDatabase({ referenceDate: '2026-03-02', now: SEED_NOW });
    const second = await Booking.find().sort({ _id: 1 }).select('reference resource start status').lean();
    expect(again.counts).toEqual(summary.counts);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('never records anything after the seed clock', async () => {
    expect(await Booking.countDocuments({ 'history.at': { $gt: SEED_NOW } })).toBe(0);
    expect(await Booking.countDocuments({ createdAt: { $gt: SEED_NOW } })).toBe(0);
    expect(await Booking.countDocuments({ decidedAt: { $gt: SEED_NOW } })).toBe(0);
    expect(await AuditLog.countDocuments({ createdAt: { $gt: SEED_NOW } })).toBe(0);
    expect(await Notification.countDocuments({ createdAt: { $gt: SEED_NOW } })).toBe(0);
  });

  it('satisfies the same occupancy invariants as the API', async () => {
    const holders = await Booking.find({ holdsSlots: true }).lean();
    const byResource = new Map<string, typeof holders>();
    for (const b of holders) byResource.set(b.resource.toString(), [...(byResource.get(b.resource.toString()) ?? []), b]);
    for (const list of byResource.values()) {
      list.sort((a, b) => a.start.getTime() - b.start.getTime());
      for (let i = 1; i < list.length; i++) {
        expect(intervalsOverlap(list[i - 1]!.start, list[i - 1]!.end, list[i]!.start, list[i]!.end)).toBe(false);
      }
    }
    const lockCounts = await SlotLock.aggregate<{ _id: unknown; n: number }>([{ $match: { kind: 'BOOKING' } }, { $group: { _id: '$booking', n: { $sum: 1 } } }]);
    const byBooking = new Map(lockCounts.map((l) => [String(l._id), l.n]));
    for (const b of holders) expect(byBooking.get(b._id.toString())).toBe(enumerateSlots(b.start, b.end).length);
  });

  it('includes the guided placement-drive scenario and labels the data as synthetic', async () => {
    const override = await Booking.findOne({ isOverrideRequest: true, status: 'PENDING' }).lean();
    expect(override!.title).toContain('Pre-placement talk');
    expect(override!.holdsSlots).toBe(false);
    const club = await Booking.findById(override!.conflictsWith[0]).lean();
    expect(club).toMatchObject({ status: 'APPROVED', priority: 'NORMAL' });
    expect(await Booking.countDocuments({ status: 'DISPLACED' })).toBeGreaterThanOrEqual(1);
    const meta = await mongoose.connection.collection('app_meta').findOne({ key: 'dataset' });
    expect(meta!.synthetic).toBe(true);
  });

  it('creates working demo accounts for all three roles', async () => {
    for (const [email, role] of [['admin@intellireserve.dev', 'ADMIN'], ['clubs@intellireserve.dev', 'COORDINATOR'], ['faculty@intellireserve.dev', 'FACULTY']]) {
      const res = await request(app).post('/api/auth/login').set(CSRF).send({ email, password: summary.password });
      expect(res.status).toBe(200);
      expect(res.body.data.user.role).toBe(role);
    }
  });
});
