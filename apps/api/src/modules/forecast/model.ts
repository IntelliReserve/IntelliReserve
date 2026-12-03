/**
 * Seven-day demand forecast from historical daily request counts.
 * Pure functions; see docs/API_DOCUMENTATION.md (Forecast) for the method.
 *
 * Model: day-of-week mean. The prediction for a date is the mean count of all
 * training days that fall on the same weekday (falling back to the overall mean
 * if that weekday never occurs in training).
 *
 * Baseline: 7-day moving average. The prediction for every future date is the mean
 * of the last 7 training days — a flat forecast with no weekly pattern.
 *
 * Evaluation: chronological split. The final `testDays` days are held out; both
 * methods are fitted on the earlier days only and scored with MAE on the held-out
 * days, so no information from the test period leaks into the predictions.
 */
import { addDays, dayOfWeek } from '@intellireserve/shared';

export interface DailyCount {
  date: string;
  count: number;
}

export function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

export function meanAbsoluteError(actual: number[], predicted: number[]): number {
  if (actual.length !== predicted.length) throw new Error('Series lengths differ');
  if (actual.length === 0) throw new Error('Cannot compute MAE of an empty series');
  return mean(actual.map((a, i) => Math.abs(a - predicted[i]!)));
}

/** Fill missing dates with zero so every calendar day is represented exactly once. */
export function densify(series: DailyCount[], from: string, to: string): DailyCount[] {
  const byDate = new Map(series.map((s) => [s.date, s.count]));
  const out: DailyCount[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, count: byDate.get(d) ?? 0 });
  return out;
}

export function fitDayOfWeekMeans(train: DailyCount[]): (date: string) => number {
  const buckets = new Map<number, number[]>();
  for (const day of train) {
    const dow = dayOfWeek(day.date);
    buckets.set(dow, [...(buckets.get(dow) ?? []), day.count]);
  }
  const overall = mean(train.map((d) => d.count));
  return (date) => {
    const values = buckets.get(dayOfWeek(date));
    return values && values.length ? mean(values) : overall;
  };
}

export function fitMovingAverage(train: DailyCount[], window = 7): () => number {
  const tail = train.slice(-window).map((d) => d.count);
  const value = mean(tail);
  return () => value;
}

export interface Evaluation {
  trainDays: number;
  testDays: number;
  modelMae: number | null;
  baselineMae: number | null;
}

export function evaluate(series: DailyCount[], testDays: number, minTrainDays = 28): Evaluation {
  if (series.length < minTrainDays + testDays) {
    return { trainDays: Math.max(0, series.length - testDays), testDays: 0, modelMae: null, baselineMae: null };
  }
  const train = series.slice(0, series.length - testDays);
  const test = series.slice(series.length - testDays);
  const model = fitDayOfWeekMeans(train);
  const baseline = fitMovingAverage(train);
  const actual = test.map((d) => d.count);
  return {
    trainDays: train.length,
    testDays: test.length,
    modelMae: meanAbsoluteError(actual, test.map((d) => model(d.date))),
    baselineMae: meanAbsoluteError(actual, test.map(() => baseline())),
  };
}

export function forecastNext(series: DailyCount[], fromDate: string, horizon = 7) {
  const model = fitDayOfWeekMeans(series);
  return Array.from({ length: horizon }, (_, i) => {
    const date = addDays(fromDate, i);
    return { date, dayOfWeek: dayOfWeek(date), predicted: Math.round(model(date) * 100) / 100 };
  });
}
