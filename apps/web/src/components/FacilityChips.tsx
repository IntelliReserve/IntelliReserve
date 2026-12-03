import type { Facility } from '@intellireserve/shared';
import { facilityLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

export function FacilityChips({
  facilities,
  highlight = [],
  max,
  className,
}: {
  facilities: Facility[];
  highlight?: Facility[];
  max?: number;
  className?: string;
}) {
  const shown = max ? facilities.slice(0, max) : facilities;
  const rest = facilities.length - shown.length;
  return (
    <ul className={cn('flex flex-wrap gap-1', className)} aria-label="Facilities">
      {shown.map((f) => (
        <li
          key={f}
          className={cn(
            'rounded-md px-1.5 py-0.5 text-[11px] ring-1 ring-inset',
            highlight.includes(f)
              ? 'bg-primary/8 text-primary ring-primary/20'
              : 'text-muted-foreground ring-border',
          )}
        >
          {facilityLabel(f)}
        </li>
      ))}
      {rest > 0 && <li className="px-1 py-0.5 text-[11px] text-muted-foreground">+{rest}</li>}
    </ul>
  );
}
