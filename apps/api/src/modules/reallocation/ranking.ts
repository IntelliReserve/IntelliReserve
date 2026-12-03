/**
 * Deterministic, explainable weighted ranking of alternative resources.
 * Pure functions only — no I/O — so every score is unit-testable.
 * See docs/REALLOCATION_ALGORITHM.md for the formulas and their rationale.
 *
 *   score = 0.40·capacityFit + 0.20·floorProximity + 0.10·buildingProximity
 *         + 0.30·utilizationFairness                    (every component in [0, 1])
 */
import type { Facility, ResourceStatus, ScoreBreakdown } from '@intellireserve/shared';
import { checkResourceFit, type Constraint } from '../bookings/rules.js';

export const WEIGHTS: Readonly<ScoreBreakdown> = {
  capacityFit: 0.4,
  floorProximity: 0.2,
  buildingProximity: 0.1,
  utilizationFairness: 0.3,
};

/** Floors apart at which floor proximity reaches 0. */
export const MAX_FLOOR_GAP = 4;
/** Distance (metres) between buildings at which inter-building proximity reaches 0. */
export const MAX_BUILDING_DISTANCE_M = 800;
/** Proximity for a different wing of the same building. */
export const SAME_BUILDING_OTHER_WING = 0.6;
/** Upper bound of proximity for a different building (at distance 0). */
export const OTHER_BUILDING_MAX = 0.4;

export interface Location {
  buildingId: string;
  buildingPosition: { x: number; y: number };
  wing: string;
  floor: number;
}

export interface Candidate {
  id: string;
  code: string;
  name: string;
  status: ResourceStatus;
  capacity: number;
  facilities: Facility[];
  accessibility: { wheelchairAccessible: boolean };
  operatingHours: { open: string; close: string; days: number[] };
  location: Location;
  /** True if any slot in the requested window is already locked. */
  occupied: boolean;
  /** Booked hours / open hours over the trailing window, in [0, 1]. */
  utilizationRate: number;
}

export interface Requirement {
  start: Date;
  end: Date;
  attendees: number;
  requiredFacilities: Facility[];
  accessibilityRequired: boolean;
  /** The resource being replaced; excluded from candidates. */
  originResourceId: string;
  origin: Location;
}

export type HardConstraint = Constraint | 'SAME_RESOURCE' | 'OCCUPIED';

export interface RankedCandidate {
  rank: number;
  candidate: Candidate;
  score: number;
  components: ScoreBreakdown;
  weighted: ScoreBreakdown;
  explanation: string[];
}

export interface RankingResult {
  evaluated: number;
  eligible: number;
  rejectedByConstraint: Partial<Record<HardConstraint, number>>;
  ranked: RankedCandidate[];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Round to 6 decimals so floating-point noise never decides a tie. */
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** attendees / capacity: 1 for a perfect fit, smaller as seats are wasted. 0 if too small. */
export function capacityFitScore(attendees: number, capacity: number): number {
  if (capacity <= 0 || attendees <= 0 || attendees > capacity) return 0;
  return attendees / capacity;
}

/** 1 − |Δfloor| / MAX_FLOOR_GAP in the same building (clamped at 0); 0 in another building. */
export function floorProximityScore(origin: Location, candidate: Location): number {
  if (origin.buildingId !== candidate.buildingId) return 0;
  const gap = Math.abs(origin.floor - candidate.floor);
  return clamp01(1 - Math.min(gap, MAX_FLOOR_GAP) / MAX_FLOOR_GAP);
}

export function buildingDistance(a: Location, b: Location): number {
  return Math.hypot(a.buildingPosition.x - b.buildingPosition.x, a.buildingPosition.y - b.buildingPosition.y);
}

/**
 * Same building & wing → 1; same building, other wing → 0.6;
 * other building → 0.4 · (1 − min(d, 800 m) / 800 m).
 */
export function buildingProximityScore(origin: Location, candidate: Location): number {
  if (origin.buildingId === candidate.buildingId) {
    return origin.wing === candidate.wing ? 1 : SAME_BUILDING_OTHER_WING;
  }
  const d = buildingDistance(origin, candidate);
  return OTHER_BUILDING_MAX * clamp01(1 - Math.min(d, MAX_BUILDING_DISTANCE_M) / MAX_BUILDING_DISTANCE_M);
}

/** 1 − utilisation: favours under-used rooms so load is spread fairly. */
export function utilizationFairnessScore(utilizationRate: number): number {
  if (!Number.isFinite(utilizationRate)) return 0;
  return 1 - clamp01(utilizationRate);
}

/** Hard constraints in a fixed order; returns the first violated one or null. */
export function violatedConstraint(req: Requirement, c: Candidate): HardConstraint | null {
  if (c.id === req.originResourceId) return 'SAME_RESOURCE';
  const fit = checkResourceFit(c, req);
  if (!fit.ok) return fit.constraint;
  if (c.occupied) return 'OCCUPIED';
  return null;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function explain(req: Requirement, c: Candidate, components: ScoreBreakdown): string[] {
  const lines: string[] = [];
  lines.push(
    `Seats ${c.capacity} for ${req.attendees} attendees (${pct(components.capacityFit)} of seats used)`,
  );
  const sameBuilding = req.origin.buildingId === c.location.buildingId;
  if (sameBuilding) {
    const gap = Math.abs(req.origin.floor - c.location.floor);
    lines.push(gap === 0 ? 'Same building and floor as the original room' : `Same building, ${gap} floor${gap > 1 ? 's' : ''} away`);
    lines.push(c.location.wing === req.origin.wing ? 'Same wing' : `Different wing (${c.location.wing})`);
  } else {
    lines.push(`Different building, about ${Math.round(buildingDistance(req.origin, c.location))} m away`);
  }
  lines.push(`Booked for ${pct(c.utilizationRate)} of its open hours over the last 28 days`);
  return lines;
}

export function scoreCandidate(req: Requirement, c: Candidate) {
  const components: ScoreBreakdown = {
    capacityFit: round6(capacityFitScore(req.attendees, c.capacity)),
    floorProximity: round6(floorProximityScore(req.origin, c.location)),
    buildingProximity: round6(buildingProximityScore(req.origin, c.location)),
    utilizationFairness: round6(utilizationFairnessScore(c.utilizationRate)),
  };
  const weighted: ScoreBreakdown = {
    capacityFit: round6(components.capacityFit * WEIGHTS.capacityFit),
    floorProximity: round6(components.floorProximity * WEIGHTS.floorProximity),
    buildingProximity: round6(components.buildingProximity * WEIGHTS.buildingProximity),
    utilizationFairness: round6(components.utilizationFairness * WEIGHTS.utilizationFairness),
  };
  const score = round6(
    weighted.capacityFit + weighted.floorProximity + weighted.buildingProximity + weighted.utilizationFairness,
  );
  return { score, components, weighted, explanation: explain(req, c, components) };
}

/**
 * Deterministic total order: higher score, then better capacity fit, then fewer
 * seats, then resource code (lexicographic). No two distinct resources compare equal.
 */
export function compareRanked(
  a: { score: number; components: ScoreBreakdown; candidate: Candidate },
  b: { score: number; components: ScoreBreakdown; candidate: Candidate },
): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.components.capacityFit !== b.components.capacityFit) {
    return b.components.capacityFit - a.components.capacityFit;
  }
  if (a.candidate.capacity !== b.candidate.capacity) return a.candidate.capacity - b.candidate.capacity;
  return a.candidate.code < b.candidate.code ? -1 : a.candidate.code > b.candidate.code ? 1 : 0;
}

/** O(n log n) in the number of candidates. */
export function rankCandidates(req: Requirement, candidates: Candidate[], limit = 5): RankingResult {
  const rejectedByConstraint: Partial<Record<HardConstraint, number>> = {};
  const eligible: Array<Omit<RankedCandidate, 'rank'>> = [];
  for (const c of candidates) {
    const violated = violatedConstraint(req, c);
    if (violated) {
      rejectedByConstraint[violated] = (rejectedByConstraint[violated] ?? 0) + 1;
      continue;
    }
    eligible.push({ candidate: c, ...scoreCandidate(req, c) });
  }
  eligible.sort(compareRanked);
  return {
    evaluated: candidates.length,
    eligible: eligible.length,
    rejectedByConstraint,
    ranked: eligible.slice(0, Math.max(0, limit)).map((r, i) => ({ ...r, rank: i + 1 })),
  };
}
