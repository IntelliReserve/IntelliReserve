import { describe, expect, it } from 'vitest';
import { allowedPrioritiesFor, checkOverride, checkRequestedPriority, outranks } from './priority.js';

const justification = 'Campus placement drive with an external recruiter';

describe('requested priority rules', () => {
  it('lets coordinators request NORMAL without justification', () => {
    expect(checkRequestedPriority('COORDINATOR', 'NORMAL')).toEqual({ ok: true });
  });

  it('requires a justification for coordinator HIGH requests', () => {
    expect(checkRequestedPriority('COORDINATOR', 'HIGH', 'short')).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    expect(checkRequestedPriority('COORDINATOR', 'HIGH', justification)).toEqual({ ok: true });
  });

  it('never lets coordinators request CRITICAL', () => {
    expect(checkRequestedPriority('COORDINATOR', 'CRITICAL', justification)).toMatchObject({
      ok: false,
      code: 'PRIORITY_NOT_ALLOWED',
    });
  });

  it('gives faculty no booking priorities and admins all of them', () => {
    expect(allowedPrioritiesFor('FACULTY')).toEqual([]);
    expect(checkRequestedPriority('FACULTY', 'NORMAL').ok).toBe(false);
    expect(checkRequestedPriority('ADMIN', 'CRITICAL')).toEqual({ ok: true });
  });
});

describe('override rules', () => {
  it('allows a strictly higher priority to displace lower ones', () => {
    expect(checkOverride('HIGH', ['NORMAL', 'NORMAL'])).toEqual({ ok: true });
    expect(checkOverride('CRITICAL', ['HIGH', 'NORMAL'])).toEqual({ ok: true });
  });

  it('never displaces equal or higher priority', () => {
    const result = checkOverride('HIGH', ['NORMAL', 'HIGH']);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blockingPriorities).toEqual(['HIGH']);
    expect(checkOverride('HIGH', ['CRITICAL']).ok).toBe(false);
  });

  it('does not let NORMAL requests override anything', () => {
    expect(checkOverride('NORMAL', ['NORMAL']).ok).toBe(false);
  });

  it('allows an override with no conflicts', () => {
    expect(checkOverride('NORMAL', [])).toEqual({ ok: true });
  });

  it('ranks priorities', () => {
    expect(outranks('CRITICAL', 'HIGH')).toBe(true);
    expect(outranks('HIGH', 'HIGH')).toBe(false);
  });
});
