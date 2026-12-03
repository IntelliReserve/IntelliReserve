import { describe, expect, it } from 'vitest';
import { BOOKING_STATUSES } from './constants.js';
import {
  assertTransition,
  BOOKING_TRANSITIONS,
  canTransition,
  InvalidTransitionError,
  isTerminal,
  TERMINAL_BOOKING_STATUSES,
} from './state-machine.js';

describe('booking state machine', () => {
  it('allows the documented transitions', () => {
    expect(canTransition('PENDING', 'APPROVED')).toBe(true);
    expect(canTransition('PENDING', 'REJECTED')).toBe(true);
    expect(canTransition('PENDING', 'CANCELLED')).toBe(true);
    expect(canTransition('PENDING', 'DISPLACED')).toBe(true);
    expect(canTransition('APPROVED', 'COMPLETED')).toBe(true);
    expect(canTransition('APPROVED', 'CANCELLED')).toBe(true);
    expect(canTransition('APPROVED', 'DISPLACED')).toBe(true);
    expect(canTransition('DISPLACED', 'REALLOCATED')).toBe(true);
    expect(canTransition('DISPLACED', 'CANCELLED')).toBe(true);
  });

  it('rejects undocumented transitions', () => {
    expect(canTransition('APPROVED', 'PENDING')).toBe(false);
    expect(canTransition('REJECTED', 'APPROVED')).toBe(false);
    expect(canTransition('DISPLACED', 'APPROVED')).toBe(false);
    expect(canTransition('PENDING', 'REALLOCATED')).toBe(false);
    expect(canTransition('APPROVED', 'APPROVED')).toBe(false);
    expect(() => assertTransition('COMPLETED', 'CANCELLED')).toThrow(InvalidTransitionError);
  });

  it('has exactly four terminal states, none of which can transition', () => {
    expect([...TERMINAL_BOOKING_STATUSES].sort()).toEqual(
      ['CANCELLED', 'COMPLETED', 'REALLOCATED', 'REJECTED'].sort(),
    );
    for (const status of TERMINAL_BOOKING_STATUSES) {
      expect(isTerminal(status)).toBe(true);
      for (const to of BOOKING_STATUSES) expect(canTransition(status, to)).toBe(false);
    }
  });

  it('only references known statuses', () => {
    for (const [from, targets] of Object.entries(BOOKING_TRANSITIONS)) {
      expect(BOOKING_STATUSES).toContain(from);
      for (const t of targets) expect(BOOKING_STATUSES).toContain(t);
    }
  });
});
