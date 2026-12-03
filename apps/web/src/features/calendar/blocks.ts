import { hhmmToMinutes, utcToIst, type OccupancyBlockDto } from '@intellireserve/shared';

export const BLOCK_STYLES: Record<string, string> = {
  APPROVED: 'bg-primary/90 text-primary-foreground border-primary',
  COMPLETED: 'bg-slate-300 text-slate-800 border-slate-400',
  PENDING: 'bg-amber-100 text-amber-900 border-amber-400 border-dashed',
  MAINTENANCE:
    'bg-[repeating-linear-gradient(135deg,var(--color-zinc-700)_0_6px,var(--color-zinc-800)_6px_12px)] text-white border-zinc-900',
};

/** Minutes since IST midnight of `date` for an ISO instant, clamped to [0, 1440]. */
export function minutesOnDay(iso: string, date: string): number {
  const p = utcToIst(new Date(iso));
  if (p.date < date) return 0;
  if (p.date > date) return 1440;
  return hhmmToMinutes(p.time);
}

export function blocksOnDay(blocks: OccupancyBlockDto[], date: string) {
  return blocks
    .map((b) => ({
      block: b,
      startMin: minutesOnDay(b.start, date),
      endMin: minutesOnDay(b.end, date),
    }))
    .filter((x) => x.endMin > x.startMin);
}

export const LEGEND = [
  { label: 'Approved', className: 'bg-primary/90' },
  { label: 'Pending (slot held)', className: 'bg-amber-100 border border-dashed border-amber-400' },
  { label: 'Completed', className: 'bg-slate-300' },
  { label: 'Maintenance', className: BLOCK_STYLES.MAINTENANCE },
  { label: 'Closed', className: 'bg-muted' },
];
