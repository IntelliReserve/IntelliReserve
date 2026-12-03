/**
 * Deterministic synthetic data generator.
 *
 * Given the same reference date (an IST calendar date, default: today) the seed
 * produces exactly the same campus, users, booking history and demo scenario:
 * randomness comes from a fixed-seed PRNG, and object ids are derived from a
 * counter. Every generated booking that holds a resource also gets its slot locks,
 * so the seeded database satisfies the same invariants as one built through the API.
 */
import {
  addDays,
  dayOfWeek,
  enumerateSlots,
  hhmmToMinutes,
  istToUtc,
  minutesToHhmm,
  todayIst,
  type BookingStatus,
  type Facility,
  type Priority,
} from '@intellireserve/shared';
import mongoose, { Types } from 'mongoose';
import { syncAllIndexes } from '../lib/db.js';
import { hashPassword } from '../modules/auth/password.js';
import {
  BOOKING_PROFILES,
  BUILDINGS,
  DEMO_PASSWORD,
  DEPARTMENTS,
  HOURS,
  RESOURCES,
  USERS,
  type SeedResource,
} from './data.js';

/** mulberry32: tiny, fast, deterministic PRNG. */
function createRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof createRng>;

export interface SeedOptions {
  referenceDate?: string;
  historyDays?: number;
  futureDays?: number;
  /** Scale the amount of generated history (1 = default). */
  volume?: number;
  /** Extra generated resources, used by benchmarks to test larger catalogues. */
  extraResources?: number;
  /**
   * The clock used to split history from upcoming bookings. Output is deterministic for a
   * given reference date and clock; tests pin it, the CLI uses the current time.
   */
  now?: Date;
}

export interface SeedSummary {
  referenceDate: string;
  scenarioDate: string;
  counts: Record<string, number>;
  accounts: Array<{ email: string; role: string; department: string }>;
  password: string;
}

const WEEKEND: number[] = [0, 6];
/** Typical number of requests per weekday (Sun..Sat) across the whole campus. */
const BASE_DEMAND = [2, 32, 36, 34, 30, 22, 8];

export async function seedDatabase(options: SeedOptions = {}): Promise<SeedSummary> {
  const rng = createRng(20261204);
  const referenceDate = options.referenceDate ?? todayIst();
  const historyDays = options.historyDays ?? 84;
  const futureDays = options.futureDays ?? 21;
  const volume = options.volume ?? 1;
  const refEpoch = Math.floor(istToUtc(referenceDate, '00:00').getTime() / 1000);
  let counter = 0;
  const oid = () => new Types.ObjectId(refEpoch.toString(16).padStart(8, '0') + (counter++).toString(16).padStart(16, '0'));
  const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const reference = () => `IR-${Array.from({ length: 8 }, () => rng.pick(REF_ALPHABET.split(''))).join('')}`;

  // Empty every collection instead of dropping the database: indexes survive (including
  // the session store's TTL index when the API is running) and existing sessions are
  // removed, because the seeded accounts replace whoever was signed in.
  const db = mongoose.connection.db!;
  for (const collection of await db.collections()) await collection.deleteMany({});
  await syncAllIndexes();

  /* ------------------------------ Campus ------------------------------ */
  const departments = DEPARTMENTS.map((d) => ({ _id: oid(), ...d, createdAt: new Date(), updatedAt: new Date() }));
  const deptByCode = new Map(departments.map((d) => [d.code, d]));
  const buildings = BUILDINGS.map((b) => ({ _id: oid(), ...b, wings: [...b.wings], createdAt: new Date(), updatedAt: new Date() }));
  const buildingByCode = new Map(buildings.map((b) => [b.code, b]));

  const resourceSpecs: SeedResource[] = [...RESOURCES];
  for (let i = 0; i < (options.extraResources ?? 0); i++) {
    const b = rng.pick(BUILDINGS);
    resourceSpecs.push({
      code: `GEN-${String(i + 1).padStart(4, '0')}`,
      name: `Generated Room ${i + 1}`,
      type: rng.pick(['CLASSROOM', 'CLASSROOM', 'LAB', 'SEMINAR_HALL'] as const),
      building: b.code,
      wing: rng.pick(b.wings),
      floor: rng.int(0, b.floors - 1),
      capacity: rng.pick([30, 40, 45, 60, 75, 90, 120, 150]),
      facilities: rng.pick([['PROJECTOR', 'WIFI'], ['PROJECTOR', 'PA_SYSTEM', 'WIFI'], ['COMPUTERS', 'WIFI']] as Facility[][]),
      wheelchair: rng.chance(0.7),
      hours: 'ACADEMIC',
    });
  }
  const resources = resourceSpecs.map((r) => ({
    _id: oid(),
    code: r.code,
    name: r.name,
    type: r.type,
    building: buildingByCode.get(r.building)!._id,
    wing: r.wing,
    floor: r.floor,
    capacity: r.capacity,
    facilities: r.facilities,
    accessibility: { wheelchairAccessible: r.wheelchair, hearingLoop: r.type === 'AUDITORIUM', notes: r.wheelchair ? 'Step-free access' : '' },
    operatingHours: { ...HOURS[r.hours], days: [...HOURS[r.hours].days] as number[] },
    status: r.status ?? 'ACTIVE',
    statusReason: r.statusReason ?? '',
    description: r.description ?? '',
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  const resByCode = new Map(resources.map((r) => [r.code, r]));

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const users = USERS.map((u) => ({
    _id: oid(),
    key: u.key,
    name: u.name,
    email: u.email,
    passwordHash,
    role: u.role,
    department: deptByCode.get(u.department)!._id,
    isActive: true,
    isDemo: true,
    sessionVersion: 0,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  const userByKey = new Map(users.map((u) => [u.key, u]));
  const admins = users.filter((u) => u.role === 'ADMIN');

  /* --------------------------- Occupancy model --------------------------- */
  const occupied = new Map<string, Set<number>>();
  const slotsOf = (start: Date, end: Date) => enumerateSlots(start, end).map((d) => d.getTime());
  const isFree = (resourceId: Types.ObjectId, start: Date, end: Date) => {
    const set = occupied.get(resourceId.toString());
    return !set || slotsOf(start, end).every((s) => !set.has(s));
  };
  const occupy = (resourceId: Types.ObjectId, start: Date, end: Date) => {
    const key = resourceId.toString();
    if (!occupied.has(key)) occupied.set(key, new Set());
    for (const s of slotsOf(start, end)) occupied.get(key)!.add(s);
  };

  type BookingRow = Record<string, unknown> & {
    _id: Types.ObjectId;
    resource: Types.ObjectId;
    start: Date;
    end: Date;
    status: BookingStatus;
    holdsSlots: boolean;
    requestedBy: Types.ObjectId;
    createdAt: Date;
    history: Array<{ at: Date; from: BookingStatus | null; to: BookingStatus; by: Types.ObjectId | null; reason: string }>;
  };
  const bookings: BookingRow[] = [];
  const locks: Array<Record<string, unknown>> = [];
  const maintenance: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];

  const minutes = (n: number) => n * 60_000;

  function addBooking(spec: {
    resource: (typeof resources)[number];
    user: (typeof users)[number];
    title: string;
    purpose?: string;
    start: Date;
    end: Date;
    attendees: number;
    facilities?: Facility[];
    priority?: Priority;
    justification?: string;
    createdAt: Date;
    path: BookingStatus[];
    decider?: (typeof users)[number];
    reason?: string;
    holdsSlots?: boolean;
    extra?: Record<string, unknown>;
  }): BookingRow {
    const id = (spec.extra?._id as Types.ObjectId | undefined) ?? oid();
    const history: BookingRow['history'] = [{ at: spec.createdAt, from: null, to: 'PENDING', by: spec.user._id, reason: 'Request submitted' }];
    let at = spec.createdAt;
    let prev: BookingStatus = 'PENDING';
    for (const to of spec.path) {
      // Decisions happen 1–30 h after the previous step, but never after the event starts
      // (minus 30 min) or after the seed clock, and never before the previous step.
      const latest = Math.min(spec.start.getTime() - minutes(30), now.getTime());
      at =
        to === 'COMPLETED'
          ? spec.end
          : new Date(Math.max(at.getTime(), Math.min(at.getTime() + minutes(rng.int(60, 1800)), latest)));
      const by = to === 'COMPLETED' ? null : to === 'CANCELLED' && !spec.reason ? spec.user._id : spec.decider?._id ?? null;
      history.push({ at, from: prev, to, by, reason: to === 'COMPLETED' ? 'Event finished' : to === 'APPROVED' ? 'Approved' : spec.reason ?? '' });
      prev = to;
    }
    const status = prev;
    const holds = spec.holdsSlots ?? ['PENDING', 'APPROVED', 'COMPLETED'].includes(status);
    const decision = history.find((h) => h.to === 'APPROVED' || h.to === 'REJECTED');
    const row: BookingRow = {
      _id: id,
      reference: reference(),
      resource: spec.resource._id,
      title: spec.title,
      purpose: spec.purpose ?? `${spec.title} organised by ${spec.user.name}.`,
      department: spec.user.department,
      requestedBy: spec.user._id,
      attendees: spec.attendees,
      requiredFacilities: spec.facilities ?? [],
      accessibilityRequired: false,
      priority: spec.priority ?? 'NORMAL',
      priorityJustification: spec.justification ?? '',
      status,
      start: spec.start,
      end: spec.end,
      holdsSlots: holds,
      isOverrideRequest: false,
      conflictsWith: [],
      decisionReason: status === 'REJECTED' || status === 'CANCELLED' || status === 'DISPLACED' ? spec.reason ?? '' : '',
      decidedBy: decision?.by ?? null,
      decidedAt: decision?.at ?? null,
      displacedBy: null,
      displacedAt: null,
      statusBeforeDisplacement: null,
      reallocatedTo: null,
      reallocatedFrom: null,
      idempotencyKey: null,
      history,
      createdAt: spec.createdAt,
      updatedAt: at,
      ...spec.extra,
    };
    bookings.push(row);
    if (holds) {
      occupy(spec.resource._id, spec.start, spec.end);
      for (const slot of enumerateSlots(spec.start, spec.end)) {
        locks.push({ _id: oid(), resource: spec.resource._id, slot, kind: 'BOOKING', booking: id, maintenance: null, createdAt: spec.createdAt });
      }
    }
    if (decision && decision.by) {
      audits.push({
        _id: oid(),
        actor: decision.by,
        actorRole: 'ADMIN',
        action: decision.to === 'APPROVED' ? 'BOOKING_APPROVED' : 'BOOKING_REJECTED',
        entityType: 'Booking',
        entityId: id,
        reason: decision.reason,
        before: { status: 'PENDING' },
        after: { status: decision.to },
        requestId: 'seed',
        createdAt: decision.at,
      });
    }
    return row;
  }

  const activeOfType = (types: string[], date: string) =>
    resources.filter((r) => r.status === 'ACTIVE' && types.includes(r.type) && r.operatingHours.days.includes(dayOfWeek(date)));

  function randomSlot(resource: (typeof resources)[number], date: string, rngLocal: Rng) {
    const open = hhmmToMinutes(resource.operatingHours.open);
    const close = Math.min(hhmmToMinutes(resource.operatingHours.close), 18 * 60);
    const duration = rngLocal.pick([60, 60, 90, 120, 120, 180]);
    const latest = close - duration;
    if (latest < open) return null;
    const startMin = open + Math.floor(rngLocal.int(0, Math.floor((latest - open) / 30))) * 30;
    return { start: istToUtc(date, minutesToHhmm(startMin)), end: istToUtc(date, minutesToHhmm(startMin + duration)) };
  }

  const coordinatorKeys = Object.keys(BOOKING_PROFILES);
  const weighted = coordinatorKeys.flatMap((k) => Array.from({ length: BOOKING_PROFILES[k]!.weight }, () => k));

  function generateOne(date: string, mode: 'past' | 'future', daysAhead = 0) {
    const key = rng.pick(weighted);
    const profile = BOOKING_PROFILES[key]!;
    const user = userByKey.get(key)!;
    const type = rng.pick(profile.types);
    const candidates = activeOfType([type], date);
    if (candidates.length === 0) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const resource = rng.pick(candidates);
      const slot = randomSlot(resource, date, rng);
      if (!slot || !isFree(resource._id, slot.start, slot.end)) continue;
      const facilities = rng.pick(profile.facilities).filter((f) => resource.facilities.includes(f));
      const attendees = Math.max(5, Math.round(resource.capacity * (0.45 + rng.next() * 0.5)));
      // Requests are made 1–21 days ahead. Future events whose request date has not
      // arrived yet are simply not generated, so demand thins out naturally further ahead.
      const createdAt = new Date(slot.start.getTime() - minutes(rng.int(1, 21) * 24 * 60 + rng.int(0, 600)));
      if (createdAt.getTime() >= now.getTime()) return;
      const decider = rng.pick(admins);
      const title = rng.pick(profile.titles);
      const r = rng.next();
      if (mode === 'past') {
        if (r < 0.08) addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt, path: ['REJECTED'], decider, reason: rng.pick(['Room reserved for examinations', 'Insufficient justification for the requested slot', 'Please book a smaller room']) });
        else if (r < 0.15) addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt, path: ['APPROVED', 'CANCELLED'], decider, reason: 'Event postponed by organisers' });
        else if (r < 0.19 && (type === 'SEMINAR_HALL' || type === 'CLASSROOM')) generateDisplacement(resource, user, title, slot, attendees, facilities, createdAt, decider, date);
        else addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt, path: ['APPROVED', 'COMPLETED'], decider });
      } else {
        const created = createdAt;
        if (slot.end.getTime() <= now.getTime()) {
          // Earlier today: already happened.
          addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt: created, path: ['APPROVED', 'COMPLETED'], decider });
        } else if (slot.start.getTime() <= now.getTime()) {
          addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt: created, path: ['APPROVED'], decider });
        } else if (r < 0.28 + Math.min(0.3, daysAhead * 0.02)) addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt: created, path: [] });
        else if (r < 0.32) addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt: created, path: ['CANCELLED'], reason: '' });
        else addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt: created, path: ['APPROVED'], decider });
      }
      return;
    }
  }

  /** A historical override: placement displaced a booking, which was reallocated or cancelled. */
  function generateDisplacement(
    resource: (typeof resources)[number],
    user: (typeof users)[number],
    title: string,
    slot: { start: Date; end: Date },
    attendees: number,
    facilities: Facility[],
    createdAt: Date,
    decider: (typeof users)[number],
    date: string,
  ) {
    const placement = userByKey.get('placement')!;
    if (user._id.equals(placement._id)) {
      addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt, path: ['APPROVED', 'COMPLETED'], decider });
      return;
    }
    const reason = 'Recruiter visit rescheduled at short notice';
    const overrideId = oid();
    const victim = addBooking({ resource, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt, path: ['APPROVED'], decider, holdsSlots: false });
    const displacedAt = new Date(slot.start.getTime() - minutes(rng.int(1, 3) * 24 * 60));
    victim.history.push({ at: displacedAt, from: 'APPROVED', to: 'DISPLACED', by: decider._id, reason });
    Object.assign(victim, { displacedBy: overrideId, displacedAt, statusBeforeDisplacement: 'APPROVED', decisionReason: reason });
    addBooking({
      resource, user: placement, title: 'Pre-placement talk', start: slot.start, end: slot.end,
      attendees: Math.min(resource.capacity, attendees + 10), facilities, priority: 'HIGH',
      justification: 'Recruiter visit confirmed for this slot only', createdAt: new Date(displacedAt.getTime() - minutes(120)),
      path: ['APPROVED', 'COMPLETED'], decider, extra: { _id: overrideId, isOverrideRequest: true, conflictsWith: [victim._id] },
    });
    audits.push({ _id: oid(), actor: decider._id, actorRole: 'ADMIN', action: 'BOOKING_OVERRIDE_AUTHORIZED', entityType: 'Booking', entityId: overrideId, reason, before: { status: 'PENDING' }, after: { status: 'APPROVED', displaced: [victim._id.toString()] }, requestId: 'seed', createdAt: displacedAt });
    audits.push({ _id: oid(), actor: decider._id, actorRole: 'ADMIN', action: 'BOOKING_DISPLACED', entityType: 'Booking', entityId: victim._id, reason, before: { status: 'APPROVED' }, after: { status: 'DISPLACED' }, requestId: 'seed', createdAt: displacedAt });

    const alternatives = activeOfType([resource.type], date).filter(
      (r) => !r._id.equals(resource._id) && r.capacity >= attendees && facilities.every((f) => r.facilities.includes(f)) && isFree(r._id, slot.start, slot.end),
    );
    const accepted = alternatives.length > 0 && rng.chance(0.75);
    if (accepted) {
      const alt = alternatives.sort((a, b) => a.capacity - b.capacity)[0]!;
      const acceptedAt = new Date(displacedAt.getTime() + minutes(rng.int(20, 600)));
      const moved = addBooking({ resource: alt, user, title, start: slot.start, end: slot.end, attendees, facilities, createdAt: acceptedAt, path: ['COMPLETED'], extra: { reallocatedFrom: victim._id } });
      moved.history = [
        { at: acceptedAt, from: null, to: 'APPROVED', by: user._id, reason: `Reallocated from ${String(victim.reference)}` },
        { at: slot.end, from: 'APPROVED', to: 'COMPLETED', by: null, reason: 'Event finished' },
      ];
      victim.history.push({ at: acceptedAt, from: 'DISPLACED', to: 'REALLOCATED', by: user._id, reason: `Moved to ${alt.name}` });
      Object.assign(victim, { status: 'REALLOCATED', reallocatedTo: moved._id, updatedAt: acceptedAt });
      audits.push({ _id: oid(), actor: user._id, actorRole: 'COORDINATOR', action: 'BOOKING_REALLOCATED', entityType: 'Booking', entityId: victim._id, reason: '', before: { status: 'DISPLACED' }, after: { status: 'REALLOCATED', resource: alt._id.toString() }, requestId: 'seed', createdAt: acceptedAt });
    } else {
      const at = new Date(displacedAt.getTime() + minutes(rng.int(60, 900)));
      victim.history.push({ at, from: 'DISPLACED', to: 'CANCELLED', by: user._id, reason: 'No suitable alternative for our event' });
      Object.assign(victim, { status: 'CANCELLED', decisionReason: 'No suitable alternative for our event', updatedAt: at });
    }
  }

  const now = options.now ?? new Date();

  /* ----------------------- Guided demo scenario ----------------------- */
  // First weekday at least two days ahead, so the scenario stays in the future for a while.
  let scenarioDate = addDays(referenceDate, 2);
  while (WEEKEND.includes(dayOfWeek(scenarioDate))) scenarioDate = addDays(scenarioDate, 1);
  const at = (date: string, time: string) => istToUtc(date, time);
  const sh2 = resByCode.get('AB2-SH2')!;
  const clubs = userByKey.get('clubs')!;
  const placement = userByKey.get('placement')!;
  const admin = userByKey.get('admin')!;
  const clubCreated = new Date(now.getTime() - minutes(5 * 24 * 60));
  const clubBooking = addBooking({
    resource: sh2, user: clubs, title: 'Coding Club — Hackathon Kickoff',
    purpose: 'Opening session of the 24-hour campus hackathon: problem statements, team formation and rules briefing.',
    start: at(scenarioDate, '10:00'), end: at(scenarioDate, '13:00'), attendees: 110,
    facilities: ['PROJECTOR', 'PA_SYSTEM'], createdAt: clubCreated, path: ['APPROVED'], decider: admin,
  });
  const overrideRequest = addBooking({
    resource: sh2, user: placement, title: 'Pre-placement talk — campus recruitment drive',
    purpose: 'Company presentation and Q&A for final-year students ahead of on-campus interviews.',
    start: at(scenarioDate, '10:30'), end: at(scenarioDate, '12:30'), attendees: 140,
    facilities: ['PROJECTOR', 'PA_SYSTEM', 'VIDEO_CONFERENCING'], priority: 'HIGH',
    justification: 'The recruiter can only visit on this date; Seminar Hall 2 is the only hall with live-streaming for remote panelists.',
    createdAt: new Date(now.getTime() - minutes(18 * 60)), path: [], holdsSlots: false,
    extra: { isOverrideRequest: true, conflictsWith: [clubBooking._id] },
  });
  // An occupied candidate so hard-constraint filtering is visible in the comparison view.
  addBooking({
    resource: resByCode.get('AB1-SH1')!, user: userByKey.get('cse')!, title: 'Guest lecture: distributed systems',
    start: at(scenarioDate, '09:30'), end: at(scenarioDate, '12:00'), attendees: 95,
    facilities: ['PROJECTOR'], createdAt: new Date(now.getTime() - minutes(7 * 24 * 60)), path: ['APPROVED'], decider: admin,
  });
  // Keep the best alternatives free during the scenario window (not stored, only reserved here).
  for (const code of ['AB2-SH3', 'CC-MINI', 'CC-CONF']) occupy(resByCode.get(code)!._id, at(scenarioDate, '09:00'), at(scenarioDate, '14:00'));

  // Maintenance displacing an ECE workshop the day after the scenario.
  let maintenanceDate = addDays(scenarioDate, 1);
  while (WEEKEND.includes(dayOfWeek(maintenanceDate))) maintenanceDate = addDays(maintenanceDate, 1);
  const ecl1 = resByCode.get('LC-ECL1')!;
  const ece = userByKey.get('ece')!;
  const ops = userByKey.get('ops')!;
  const workshop = addBooking({
    resource: ecl1, user: ece, title: 'PCB design workshop',
    purpose: 'Hands-on workshop on PCB layout for second-year students.',
    start: at(maintenanceDate, '14:00'), end: at(maintenanceDate, '16:00'), attendees: 30,
    facilities: ['LAB_BENCHES'], createdAt: new Date(now.getTime() - minutes(6 * 24 * 60)), path: ['APPROVED'], decider: ops, holdsSlots: false,
  });
  const maintId = oid();
  const maintStart = at(maintenanceDate, '08:00');
  const maintEnd = at(maintenanceDate, '21:00');
  const maintCreated = new Date(now.getTime() - minutes(26 * 60));
  maintenance.push({ _id: maintId, resource: ecl1._id, start: maintStart, end: maintEnd, reason: 'Electrical safety inspection and rewiring', status: 'ACTIVE', createdBy: ops._id, cancelledBy: null, cancelledAt: null, createdAt: maintCreated, updatedAt: maintCreated });
  occupy(ecl1._id, maintStart, maintEnd);
  for (const slot of enumerateSlots(maintStart, maintEnd)) {
    locks.push({ _id: oid(), resource: ecl1._id, slot, kind: 'MAINTENANCE', booking: null, maintenance: maintId, createdAt: maintCreated });
  }
  workshop.history.push({ at: maintCreated, from: 'APPROVED', to: 'DISPLACED', by: ops._id, reason: 'Electrical safety inspection and rewiring' });
  Object.assign(workshop, { status: 'DISPLACED', displacedAt: maintCreated, statusBeforeDisplacement: 'APPROVED', decisionReason: 'Electrical safety inspection and rewiring', updatedAt: maintCreated });
  occupy(resByCode.get('LC-ECL2')!._id, at(maintenanceDate, '13:00'), at(maintenanceDate, '17:00'));
  audits.push({ _id: oid(), actor: ops._id, actorRole: 'ADMIN', action: 'MAINTENANCE_SCHEDULED', entityType: 'MaintenanceBlock', entityId: maintId, reason: 'Electrical safety inspection and rewiring', before: null, after: { resource: ecl1._id.toString(), displaced: [workshop._id.toString()] }, requestId: 'seed', createdAt: maintCreated });
  audits.push({ _id: oid(), actor: ops._id, actorRole: 'ADMIN', action: 'BOOKING_DISPLACED', entityType: 'Booking', entityId: workshop._id, reason: 'Electrical safety inspection and rewiring', before: { status: 'APPROVED' }, after: { status: 'DISPLACED' }, requestId: 'seed', createdAt: maintCreated });

  /* ------------------------ History and future load ------------------------ */
  for (let i = historyDays; i >= 1; i--) {
    const date = addDays(referenceDate, -i);
    const base = BASE_DEMAND[dayOfWeek(date)]!;
    const n = Math.max(0, Math.round(base * volume * (0.8 + rng.next() * 0.4)));
    for (let k = 0; k < n; k++) generateOne(date, 'past');
  }
  // Today and the future use the same demand; generateOne() skips requests not yet made.
  for (let i = 0; i <= futureDays; i++) {
    const date = addDays(referenceDate, i);
    const base = BASE_DEMAND[dayOfWeek(date)]!;
    const n = Math.max(0, Math.round(base * volume * (0.8 + rng.next() * 0.4)));
    for (let k = 0; k < n; k++) generateOne(date, 'future', i);
  }

  /* --------------------------- Notifications --------------------------- */
  const recent = now.getTime() - minutes(7 * 24 * 60);
  for (const b of bookings) {
    for (const h of b.history) {
      if (h.at.getTime() < recent || h.at.getTime() > now.getTime()) continue;
      const read = h.at.getTime() < now.getTime() - minutes(2 * 24 * 60);
      const type =
        h.to === 'APPROVED' ? 'BOOKING_APPROVED' : h.to === 'REJECTED' ? 'BOOKING_REJECTED' : h.to === 'DISPLACED' ? 'BOOKING_DISPLACED' : h.to === 'REALLOCATED' ? 'BOOKING_REALLOCATED' : h.to === 'PENDING' ? 'BOOKING_SUBMITTED' : null;
      if (!type) continue;
      notifications.push({
        _id: oid(), user: b.requestedBy, type,
        title: `${String(b.reference)}: ${h.to === 'PENDING' ? 'request submitted' : h.to.toLowerCase()}`,
        message: `"${String(b.title)}" — ${h.reason || h.to.toLowerCase()}.`,
        booking: b._id, readAt: read ? h.at : null, createdAt: h.at,
      });
    }
    if (b.status === 'PENDING' && b.createdAt.getTime() >= recent) {
      for (const a of admins) {
        notifications.push({
          _id: oid(), user: a._id, type: 'BOOKING_REQUEST_RECEIVED',
          title: b.isOverrideRequest ? 'Priority override requested' : 'New booking request',
          message: `"${String(b.title)}" is awaiting review.`, booking: b._id, readAt: null, createdAt: b.createdAt,
        });
      }
    }
  }

  /* ------------------------------- Write ------------------------------- */
  const insert = async (name: string, docs: Array<Record<string, unknown>>) => {
    for (let i = 0; i < docs.length; i += 5000) {
      await db.collection(name).insertMany(docs.slice(i, i + 5000), { ordered: true });
    }
  };
  await insert('departments', departments);
  await insert('buildings', buildings);
  await insert('resources', resources);
  await insert('users', users.map(({ key: _k, ...u }) => u));
  await insert('bookings', bookings);
  await insert('slot_locks', locks);
  await insert('maintenance_blocks', maintenance);
  await insert('notifications', notifications);
  await insert('audit_logs', audits);
  await db.collection('app_meta').insertOne({
    key: 'dataset', synthetic: true, referenceDate, scenarioDate, seededAt: now,
    note: 'Synthetic demonstration data generated by apps/api/src/seed. Not real campus usage.',
  });

  void overrideRequest;
  return {
    referenceDate,
    scenarioDate,
    counts: {
      departments: departments.length,
      buildings: buildings.length,
      resources: resources.length,
      users: users.length,
      bookings: bookings.length,
      slotLocks: locks.length,
      maintenanceBlocks: maintenance.length,
      notifications: notifications.length,
      auditLogs: audits.length,
    },
    accounts: USERS.map((u) => ({ email: u.email, role: u.role, department: u.department })),
    password: DEMO_PASSWORD,
  };
}
