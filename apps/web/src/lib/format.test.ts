import { describe, expect, it } from 'vitest';
import { fmtDays, fmtPct, fmtRange, fmtRelative } from './format';

describe('formatting', () => {
  it('shows UTC instants in IST', () => {
    // 04:30Z = 10:00 IST
    expect(fmtRange('2026-03-10T04:30:00.000Z', '2026-03-10T06:30:00.000Z')).toBe(
      'Tue, 10 Mar, 2026 · 10:00–12:00 IST',
    );
  });
  it('formats percentages and missing values', () => {
    expect(fmtPct(0.4567)).toBe('46%');
    expect(fmtPct(0.4567, 1)).toBe('45.7%');
    expect(fmtPct(null)).toBe('—');
  });
  it('summarises opening days', () => {
    expect(fmtDays([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(fmtDays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(fmtDays([6, 1])).toBe('Mon, Sat');
  });
  it('formats relative times', () => {
    const now = Date.parse('2026-03-10T10:00:00Z');
    expect(fmtRelative('2026-03-10T09:58:00Z', now)).toBe('2 minutes ago');
    expect(fmtRelative('2026-03-12T10:00:00Z', now)).toBe('in 2 days');
  });
});
