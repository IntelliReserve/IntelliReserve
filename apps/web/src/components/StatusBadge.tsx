import type { BookingStatus, Priority } from '@intellireserve/shared';
import { cn } from '@/lib/utils';

const STATUS_STYLES: Record<
  BookingStatus | 'MAINTENANCE',
  { label: string; className: string; dot: string }
> = {
  PENDING: {
    label: 'Pending',
    className: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    dot: 'bg-amber-500',
  },
  APPROVED: {
    label: 'Approved',
    className: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
    dot: 'bg-emerald-500',
  },
  REJECTED: {
    label: 'Rejected',
    className: 'bg-rose-50 text-rose-800 ring-rose-600/20',
    dot: 'bg-rose-500',
  },
  CANCELLED: {
    label: 'Cancelled',
    className: 'bg-zinc-100 text-zinc-700 ring-zinc-500/20',
    dot: 'bg-zinc-400',
  },
  COMPLETED: {
    label: 'Completed',
    className: 'bg-slate-100 text-slate-700 ring-slate-500/20',
    dot: 'bg-slate-500',
  },
  DISPLACED: {
    label: 'Displaced',
    className: 'bg-orange-50 text-orange-800 ring-orange-600/25',
    dot: 'bg-orange-500',
  },
  REALLOCATED: {
    label: 'Reallocated',
    className: 'bg-violet-50 text-violet-800 ring-violet-600/20',
    dot: 'bg-violet-500',
  },
  MAINTENANCE: {
    label: 'Maintenance',
    className: 'bg-zinc-800 text-zinc-50 ring-zinc-900/20',
    dot: 'bg-zinc-300',
  },
};

export function StatusBadge({
  status,
  className,
}: {
  status: BookingStatus | 'MAINTENANCE';
  className?: string;
}) {
  const s = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
        s.className,
        className,
      )}
    >
      <span className={cn('size-1.5 rounded-full', s.dot)} aria-hidden />
      {s.label}
    </span>
  );
}

const PRIORITY_STYLES: Record<Priority, string> = {
  NORMAL: 'text-muted-foreground ring-border',
  HIGH: 'text-amber-800 bg-amber-50 ring-amber-600/25',
  CRITICAL: 'text-red-800 bg-red-50 ring-red-600/25',
};

export function PriorityBadge({ priority, className }: { priority: Priority; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase ring-1 ring-inset',
        PRIORITY_STYLES[priority],
        className,
      )}
    >
      {priority === 'NORMAL' ? 'Normal' : priority === 'HIGH' ? 'High' : 'Critical'}
    </span>
  );
}

export const STATUS_LABEL = (s: BookingStatus) => STATUS_STYLES[s].label;
