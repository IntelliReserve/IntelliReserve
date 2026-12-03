import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayOfWeek,
  enumerateSlots,
  intervalsOverlap,
  isIsoDate,
  istDayBounds,
  istToUtc,
  isSlotAligned,
  todayIst,
  utcToIst,
} from './time.js';

const d = (iso: string) => new Date(iso);

describe('IST conversion', () => {
  it('converts IST wall-clock time to UTC using the fixed +05:30 offset', () => {
    expect(istToUtc('2026-03-10', '09:00').toISOString()).toBe('2026-03-10T03:30:00.000Z');
    expect(istToUtc('2026-03-10', '00:00').toISOString()).toBe('2026-03-09T18:30:00.000Z');
  });

  it('round-trips UTC -> IST parts', () => {
    const parts = utcToIst(d('2026-03-09T18:30:00.000Z'));
    expect(parts).toEqual({ date: '2026-03-10', time: '00:00', dayOfWeek: 2, minutesOfDay: 0 });
  });

  it('computes today in IST across the UTC date boundary', () => {
    // 20:00 UTC on 9 March is 01:30 IST on 10 March.
    expect(todayIst(d('2026-03-09T20:00:00Z'))).toBe('2026-03-10');
  });

  it('returns IST day bounds as a 24h half-open interval', () => {
    const { start, end } = istDayBounds('2026-03-10');
    expect(start.toISOString()).toBe('2026-03-09T18:30:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(24 * 3600 * 1000);
  });

  it('validates calendar dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-3')).toBe(false);
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(dayOfWeek('2026-12-04')).toBe(5);
  });
});

describe('slots', () => {
  it('detects slot alignment', () => {
    expect(isSlotAligned(istToUtc('2026-03-10', '09:30'))).toBe(true);
    expect(isSlotAligned(d('2026-03-10T03:45:00Z'))).toBe(false);
  });

  it('enumerates the half-hour slots covering a booking', () => {
    const slots = enumerateSlots(istToUtc('2026-03-10', '09:00'), istToUtc('2026-03-10', '10:30'));
    expect(slots.map((s) => utcToIst(s).time)).toEqual(['09:00', '09:30', '10:00']);
  });

  it('rejects unaligned or empty ranges', () => {
    expect(() => enumerateSlots(d('2026-03-10T03:31:00Z'), d('2026-03-10T05:00:00Z'))).toThrow();
    const t = istToUtc('2026-03-10', '09:00');
    expect(() => enumerateSlots(t, t)).toThrow();
  });
});

describe('intervalsOverlap', () => {
  const at = (t: string) => istToUtc('2026-03-10', t);

  it('detects partial overlaps in both directions', () => {
    expect(intervalsOverlap(at('09:00'), at('10:00'), at('09:30'), at('11:00'))).toBe(true);
    expect(intervalsOverlap(at('09:30'), at('11:00'), at('09:00'), at('10:00'))).toBe(true);
  });

  it('detects containment and identical intervals', () => {
    expect(intervalsOverlap(at('09:00'), at('12:00'), at('10:00'), at('10:30'))).toBe(true);
    expect(intervalsOverlap(at('09:00'), at('10:00'), at('09:00'), at('10:00'))).toBe(true);
  });

  it('treats adjacent intervals as non-overlapping', () => {
    expect(intervalsOverlap(at('09:00'), at('10:00'), at('10:00'), at('11:00'))).toBe(false);
    expect(intervalsOverlap(at('10:00'), at('11:00'), at('09:00'), at('10:00'))).toBe(false);
  });
});
