/**
 * Priority rules. Priority is never trusted from the client as-is: the API runs
 * every requested priority through `checkRequestedPriority` for the caller's role.
 *
 * - FACULTY cannot create bookings at all.
 * - COORDINATOR may request NORMAL, or HIGH with a written justification.
 *   CRITICAL is reserved for administrators.
 * - ADMIN may assign any priority.
 *
 * Overrides: a request can displace existing bookings only when it is at least
 * HIGH and strictly outranks every booking it conflicts with. Equal priority never
 * displaces (first come, first served), and maintenance blocks are never displaced.
 */
import { BOOKING_LIMITS, PRIORITY_RANK, type Priority, type Role } from './constants.js';

export function allowedPrioritiesFor(role: Role): Priority[] {
  switch (role) {
    case 'ADMIN':
      return ['NORMAL', 'HIGH', 'CRITICAL'];
    case 'COORDINATOR':
      return ['NORMAL', 'HIGH'];
    case 'FACULTY':
      return [];
  }
}

export type PriorityCheck =
  | { ok: true }
  | { ok: false; code: 'PRIORITY_NOT_ALLOWED' | 'VALIDATION_ERROR'; message: string };

export function checkRequestedPriority(
  role: Role,
  priority: Priority,
  justification?: string | null,
): PriorityCheck {
  if (!allowedPrioritiesFor(role).includes(priority)) {
    return {
      ok: false,
      code: 'PRIORITY_NOT_ALLOWED',
      message: `Your role cannot request ${priority} priority`,
    };
  }
  if (
    role !== 'ADMIN' &&
    priority !== 'NORMAL' &&
    (justification ?? '').trim().length < BOOKING_LIMITS.minJustificationLength
  ) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: `A ${priority} priority request needs a justification of at least ${BOOKING_LIMITS.minJustificationLength} characters`,
    };
  }
  return { ok: true };
}

export function outranks(a: Priority, b: Priority): boolean {
  return PRIORITY_RANK[a] > PRIORITY_RANK[b];
}

export type OverrideCheck =
  | { ok: true }
  | { ok: false; reason: string; blockingPriorities: Priority[] };

/**
 * Decide whether a request of `requestPriority` may displace bookings with the
 * given priorities. An empty conflict list is trivially allowed.
 */
export function checkOverride(requestPriority: Priority, conflicting: Priority[]): OverrideCheck {
  if (conflicting.length === 0) return { ok: true };
  if (PRIORITY_RANK[requestPriority] < PRIORITY_RANK.HIGH) {
    return {
      ok: false,
      reason: 'Only HIGH or CRITICAL requests can override existing bookings',
      blockingPriorities: conflicting,
    };
  }
  const blocking = conflicting.filter((p) => !outranks(requestPriority, p));
  if (blocking.length > 0) {
    return {
      ok: false,
      reason: `A ${requestPriority} request cannot displace bookings of equal or higher priority`,
      blockingPriorities: blocking,
    };
  }
  return { ok: true };
}
