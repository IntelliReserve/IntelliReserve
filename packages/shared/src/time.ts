/**
 * Time helpers. All instants are stored and transmitted as UTC; the business
 * calendar (dates, opening hours, slot boundaries shown to users) is Asia/Kolkata.
 *
 * IST is a fixed UTC+05:30 offset with no daylight saving, so conversions are a
 * constant shift. Because 330 minutes is a multiple of 30, a UTC instant is on a
 * 30-minute slot boundary exactly when the IST wall-clock time is.
 */
import { IST_OFFSET_MINUTES, SLOT_MS, TIMEZONE } from './constants.js';

const OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isIsoDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

export function isHhMm(value: string): boolean {
  return TIME_RE.test(value);
}

/** Minutes since midnight for an `HH:mm` string. */
export function hhmmToMinutes(value: string): number {
  const m = TIME_RE.exec(value);
  if (!m) throw new Error(`Invalid time: ${value}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToHhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Convert an IST wall-clock date (`YYYY-MM-DD`) and time (`HH:mm`) to a UTC instant. */
export function istToUtc(date: string, time: string): Date {
  if (!isIsoDate(date)) throw new Error(`Invalid date: ${date}`);
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const minutes = time === '24:00' ? 24 * 60 : hhmmToMinutes(time);
  return new Date(Date.UTC(y, mo - 1, d) + minutes * 60_000 - OFFSET_MS);
}

export interface IstParts {
  /** `YYYY-MM-DD` in IST */
  date: string;
  /** `HH:mm` in IST */
  time: string;
  /** 0 = Sunday … 6 = Saturday, in IST */
  dayOfWeek: number;
  /** Minutes since IST midnight */
  minutesOfDay: number;
}

export function utcToIst(instant: Date): IstParts {
  const shifted = new Date(instant.getTime() + OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const mo = shifted.getUTCMonth() + 1;
  const d = shifted.getUTCDate();
  const minutesOfDay = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return {
    date: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    time: minutesToHhmm(minutesOfDay),
    dayOfWeek: shifted.getUTCDay(),
    minutesOfDay,
  };
}

/** Today's date in IST. */
export function todayIst(now: Date = new Date()): string {
  return utcToIst(now).date;
}

/** Add whole days to an ISO date string (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, mo - 1, d) + days * DAY_MS);
  return next.toISOString().slice(0, 10);
}

/** Day of week (0 = Sunday) for an ISO date. */
export function dayOfWeek(date: string): number {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

/** UTC bounds of an IST calendar day: [start, end). */
export function istDayBounds(date: string): { start: Date; end: Date } {
  const start = istToUtc(date, '00:00');
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Whole days between two ISO dates (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((istToUtc(b, '00:00').getTime() - istToUtc(a, '00:00').getTime()) / DAY_MS);
}

export function isSlotAligned(instant: Date): boolean {
  return instant.getTime() % SLOT_MS === 0;
}

/**
 * Start instants of every 30-minute slot covered by [start, end).
 * Both bounds must be slot-aligned and start < end.
 */
export function enumerateSlots(start: Date, end: Date): Date[] {
  if (!isSlotAligned(start) || !isSlotAligned(end)) {
    throw new Error('Slot bounds must be aligned to 30-minute boundaries');
  }
  if (end.getTime() <= start.getTime()) throw new Error('End must be after start');
  const slots: Date[] = [];
  for (let t = start.getTime(); t < end.getTime(); t += SLOT_MS) slots.push(new Date(t));
  return slots;
}

/**
 * Half-open interval overlap: [aStart, aEnd) and [bStart, bEnd) overlap when each
 * starts before the other ends. Adjacent intervals (aEnd === bStart) do not overlap.
 */
export function intervalsOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export function durationMinutes(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 60_000);
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatIstDateTime(instant: Date | string): string {
  return dateTimeFormatter.format(new Date(instant));
}
export function formatIstDate(instant: Date | string): string {
  return dateFormatter.format(new Date(instant));
}
export function formatIstTime(instant: Date | string): string {
  return timeFormatter.format(new Date(instant));
}
