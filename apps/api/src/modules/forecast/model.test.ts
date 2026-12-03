import { describe, expect, it } from 'vitest';
import { densify, evaluate, fitDayOfWeekMeans, fitMovingAverage, forecastNext, mean, meanAbsoluteError } from './model.js';

// 2026-03-02 is a Monday.
const weekly = (weeks: number, pattern: number[]) =>
  Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 2, 1 + i)); // starts on Sunday 1 March
    return { date: d.toISOString().slice(0, 10), count: pattern[i % 7]! };
  });

describe('forecast model', () => {
  it('computes means and MAE', () => {
    expect(mean([])).toBe(0);
    expect(mean([1, 2, 3])).toBe(2);
    expect(meanAbsoluteError([1, 2, 3], [2, 2, 5])).toBe(1);
    expect(() => meanAbsoluteError([1], [1, 2])).toThrow();
    expect(() => meanAbsoluteError([], [])).toThrow();
  });

  it('densifies missing days with zero', () => {
    expect(densify([{ date: '2026-03-02', count: 4 }], '2026-03-01', '2026-03-03')).toEqual([
      { date: '2026-03-01', count: 0 },
      { date: '2026-03-02', count: 4 },
      { date: '2026-03-03', count: 0 },
    ]);
  });

  it('learns day-of-week means and falls back to the overall mean', () => {
    const model = fitDayOfWeekMeans([
      { date: '2026-03-02', count: 10 }, // Mon
      { date: '2026-03-09', count: 20 }, // Mon
      { date: '2026-03-03', count: 4 }, // Tue
    ]);
    expect(model('2026-03-16')).toBe(15);
    expect(model('2026-03-17')).toBe(4);
    expect(model('2026-03-18')).toBeCloseTo(34 / 3); // no Wednesdays: overall mean
  });

  it('uses only the last seven days for the moving-average baseline', () => {
    const series = [100, 1, 1, 1, 1, 1, 1, 8].map((count, i) => ({ date: `2026-03-${String(i + 1).padStart(2, '0')}`, count }));
    expect(fitMovingAverage(series)()).toBe(2);
  });

  it('evaluates chronologically and beats the baseline on a weekly pattern', () => {
    const series = weekly(12, [0, 10, 12, 11, 9, 6, 2]);
    const result = evaluate(series, 14);
    expect(result.trainDays).toBe(70);
    expect(result.testDays).toBe(14);
    expect(result.modelMae).toBe(0);
    expect(result.baselineMae!).toBeGreaterThan(3);
  });

  it('refuses to evaluate with too little history', () => {
    expect(evaluate(weekly(3, [1, 1, 1, 1, 1, 1, 1]), 14)).toMatchObject({ testDays: 0, modelMae: null, baselineMae: null });
  });

  it('forecasts the next seven days by weekday', () => {
    const f = forecastNext(weekly(4, [0, 10, 12, 11, 9, 6, 2]), '2026-04-05');
    expect(f.map((p) => p.predicted)).toEqual([0, 10, 12, 11, 9, 6, 2]);
    expect(f[0]).toMatchObject({ date: '2026-04-05', dayOfWeek: 0 });
  });
});
