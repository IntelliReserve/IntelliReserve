import {
  formatIstDate,
  formatIstDateTime,
  formatIstTime,
  utcToIst,
  RESOURCE_TYPE_LABELS,
  FACILITY_LABELS,
  type Facility,
  type ResourceType,
} from '@intellireserve/shared';

export const fmtDate = (v: string | Date) => formatIstDate(v);
export const fmtDateTime = (v: string | Date) => formatIstDateTime(v);
export const fmtTime = (v: string | Date) => formatIstTime(v);

/** "Tue, 10 Mar 2026 · 10:00–12:00 IST" */
export function fmtRange(start: string, end: string): string {
  const s = utcToIst(new Date(start));
  const e = utcToIst(new Date(end));
  const sameDay = s.date === e.date;
  return sameDay
    ? `${formatIstDate(start)} · ${s.time}–${e.time} IST`
    : `${formatIstDateTime(start)} – ${formatIstDateTime(end)} IST`;
}

export function fmtRelative(iso: string, now = Date.now()): string {
  const diff = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 60) return rtf.format(diff, 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return formatIstDate(iso);
}

export const fmtPct = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : `${(v * 100).toFixed(digits)}%`;

export const fmtNumber = (v: number) => new Intl.NumberFormat('en-IN').format(v);

export const typeLabel = (t: ResourceType) => RESOURCE_TYPE_LABELS[t];
export const facilityLabel = (f: Facility) => FACILITY_LABELS[f];

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function fmtDays(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.join() === '1,2,3,4,5') return 'Mon–Fri';
  if (sorted.join() === '1,2,3,4,5,6') return 'Mon–Sat';
  return sorted.map((d) => DAY_SHORT[d]).join(', ');
}
