import { istToUtc } from '@intellireserve/shared';
import { describe, expect, it } from 'vitest';
import {
  buildingProximityScore,
  capacityFitScore,
  compareRanked,
  floorProximityScore,
  MAX_BUILDING_DISTANCE_M,
  rankCandidates,
  scoreCandidate,
  utilizationFairnessScore,
  violatedConstraint,
  WEIGHTS,
  type Candidate,
  type Location,
  type Requirement,
} from './ranking.js';

const origin: Location = { buildingId: 'B1', buildingPosition: { x: 0, y: 0 }, wing: 'A', floor: 2 };
const loc = (over: Partial<Location> = {}): Location => ({ ...origin, ...over });

const requirement: Requirement = {
  start: istToUtc('2026-03-10', '10:00'),
  end: istToUtc('2026-03-10', '12:00'),
  attendees: 60,
  requiredFacilities: ['PROJECTOR'],
  accessibilityRequired: false,
  originResourceId: 'origin',
  origin,
};

const candidate = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  code: id.toUpperCase(),
  name: id,
  status: 'ACTIVE',
  capacity: 80,
  facilities: ['PROJECTOR', 'WIFI'],
  accessibility: { wheelchairAccessible: true },
  operatingHours: { open: '08:00', close: '20:00', days: [0, 1, 2, 3, 4, 5, 6] },
  location: loc(),
  occupied: false,
  utilizationRate: 0.2,
  ...over,
});

describe('weights', () => {
  it('sum to exactly 1 so scores stay in [0, 1]', () => {
    const sum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });
});

describe('capacityFitScore', () => {
  it('is 1 for an exact fit and shrinks with wasted seats', () => {
    expect(capacityFitScore(60, 60)).toBe(1);
    expect(capacityFitScore(60, 120)).toBe(0.5);
    expect(capacityFitScore(60, 600)).toBeCloseTo(0.1);
  });
  it('is 0 when the room is too small or inputs are invalid', () => {
    expect(capacityFitScore(61, 60)).toBe(0);
    expect(capacityFitScore(0, 60)).toBe(0);
    expect(capacityFitScore(10, 0)).toBe(0);
  });
});

describe('floorProximityScore', () => {
  it('decreases linearly by 0.25 per floor in the same building', () => {
    expect(floorProximityScore(origin, loc({ floor: 2 }))).toBe(1);
    expect(floorProximityScore(origin, loc({ floor: 3 }))).toBe(0.75);
    expect(floorProximityScore(origin, loc({ floor: 0 }))).toBe(0.5);
  });
  it('clamps at 0 beyond the maximum gap', () => {
    expect(floorProximityScore(origin, loc({ floor: 6 }))).toBe(0);
    expect(floorProximityScore(origin, loc({ floor: 12 }))).toBe(0);
  });
  it('is 0 in a different building (floors are not comparable)', () => {
    expect(floorProximityScore(origin, loc({ buildingId: 'B2', floor: 2 }))).toBe(0);
  });
});

describe('buildingProximityScore', () => {
  it('ranks same wing > same building > other building', () => {
    expect(buildingProximityScore(origin, loc())).toBe(1);
    expect(buildingProximityScore(origin, loc({ wing: 'B' }))).toBe(0.6);
    const near = buildingProximityScore(origin, loc({ buildingId: 'B2', buildingPosition: { x: 0, y: 0 } }));
    expect(near).toBe(0.4);
  });
  it('decays with distance between buildings and reaches 0 at the cap', () => {
    const half = buildingProximityScore(origin, loc({ buildingId: 'B2', buildingPosition: { x: MAX_BUILDING_DISTANCE_M / 2, y: 0 } }));
    expect(half).toBeCloseTo(0.2);
    const far = buildingProximityScore(origin, loc({ buildingId: 'B2', buildingPosition: { x: 3000, y: 4000 } }));
    expect(far).toBe(0);
  });
});

describe('utilizationFairnessScore', () => {
  it('is 1 − utilisation, clamped to [0, 1]', () => {
    expect(utilizationFairnessScore(0)).toBe(1);
    expect(utilizationFairnessScore(0.25)).toBe(0.75);
    expect(utilizationFairnessScore(1.4)).toBe(0);
    expect(utilizationFairnessScore(-0.2)).toBe(1);
    expect(utilizationFairnessScore(Number.NaN)).toBe(0);
  });
});

describe('hard constraints', () => {
  it.each([
    ['SAME_RESOURCE', candidate('origin')],
    ['STATUS', candidate('x', { status: 'MAINTENANCE' })],
    ['OPERATING_HOURS', candidate('x', { operatingHours: { open: '08:00', close: '11:00', days: [0, 1, 2, 3, 4, 5, 6] } })],
    ['OPERATING_HOURS', candidate('x', { operatingHours: { open: '08:00', close: '20:00', days: [0] } })],
    ['CAPACITY', candidate('x', { capacity: 59 })],
    ['FACILITIES', candidate('x', { facilities: ['WIFI'] })],
    ['OCCUPIED', candidate('x', { occupied: true })],
  ])('rejects with %s', (constraint, c) => {
    expect(violatedConstraint(requirement, c)).toBe(constraint);
  });

  it('enforces accessibility only when required', () => {
    const stairs = candidate('x', { accessibility: { wheelchairAccessible: false } });
    expect(violatedConstraint(requirement, stairs)).toBeNull();
    expect(violatedConstraint({ ...requirement, accessibilityRequired: true }, stairs)).toBe('ACCESSIBILITY');
  });

  it('accepts a room exactly at capacity and closing exactly at the end time', () => {
    const exact = candidate('x', { capacity: 60, operatingHours: { open: '10:00', close: '12:00', days: [2] } });
    expect(violatedConstraint(requirement, exact)).toBeNull();
  });
});

describe('scoreCandidate', () => {
  it('computes the documented weighted sum', () => {
    const c = candidate('x', { capacity: 120, location: loc({ floor: 3, wing: 'B' }), utilizationRate: 0.5 });
    const s = scoreCandidate(requirement, c);
    expect(s.components).toEqual({ capacityFit: 0.5, floorProximity: 0.75, buildingProximity: 0.6, utilizationFairness: 0.5 });
    expect(s.score).toBeCloseTo(0.4 * 0.5 + 0.2 * 0.75 + 0.1 * 0.6 + 0.3 * 0.5, 6);
    expect(s.weighted.capacityFit).toBeCloseTo(0.2, 6);
    expect(s.explanation).toEqual([
      'Seats 120 for 60 attendees (50% of seats used)',
      'Same building, 1 floor away',
      'Different wing (B)',
      'Booked for 50% of its open hours over the last 28 days',
    ]);
  });

  it('gives a perfect candidate a score of 1', () => {
    expect(scoreCandidate(requirement, candidate('x', { capacity: 60, utilizationRate: 0 })).score).toBe(1);
  });
});

describe('rankCandidates', () => {
  it('filters, ranks, limits and reports rejected counts', () => {
    const result = rankCandidates(
      requirement,
      [
        candidate('perfect', { capacity: 60, utilizationRate: 0 }),
        candidate('busy', { capacity: 60, utilizationRate: 0.9 }),
        candidate('far', { capacity: 60, utilizationRate: 0, location: loc({ buildingId: 'B9', buildingPosition: { x: 400, y: 0 } }) }),
        candidate('tiny', { capacity: 10 }),
        candidate('taken', { occupied: true }),
      ],
      2,
    );
    expect(result.evaluated).toBe(5);
    expect(result.eligible).toBe(3);
    expect(result.rejectedByConstraint).toEqual({ CAPACITY: 1, OCCUPIED: 1 });
    expect(result.ranked.map((r) => [r.rank, r.candidate.id])).toEqual([
      [1, 'perfect'],
      [2, 'busy'],
    ]);
  });

  it('breaks ties deterministically: capacity fit, then fewer seats, then code', () => {
    // Identical scores and capacities: order must come from the resource code, regardless of input order.
    const a = candidate('b-room', { capacity: 80 });
    const b = candidate('a-room', { capacity: 80 });
    const forward = rankCandidates(requirement, [a, b]).ranked.map((r) => r.candidate.id);
    const backward = rankCandidates(requirement, [b, a]).ranked.map((r) => r.candidate.id);
    expect(forward).toEqual(['a-room', 'b-room']);
    expect(backward).toEqual(forward);
  });

  it('prefers the better capacity fit when total scores tie', () => {
    const x = { score: 0.5, components: { capacityFit: 0.9, floorProximity: 0, buildingProximity: 0, utilizationFairness: 0 }, candidate: candidate('x', { capacity: 70 }) };
    const y = { score: 0.5, components: { capacityFit: 0.8, floorProximity: 0, buildingProximity: 0, utilizationFairness: 0 }, candidate: candidate('y', { capacity: 60 }) };
    expect(compareRanked(x, y)).toBeLessThan(0);
    const z = { ...y, components: x.components };
    expect(compareRanked(x, z)).toBeGreaterThan(0); // equal fit → fewer seats (60) wins
  });

  it('returns an empty ranking when nothing is eligible', () => {
    const result = rankCandidates(requirement, [candidate('tiny', { capacity: 1 })]);
    expect(result.ranked).toEqual([]);
    expect(result.eligible).toBe(0);
  });
});
