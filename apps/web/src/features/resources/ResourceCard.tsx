import type { ResourceDto } from '@intellireserve/shared';
import { Accessibility, Users } from 'lucide-react';
import { Link } from 'react-router';
import { FacilityChips } from '@/components/FacilityChips';
import { typeLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

const STATUS = {
  ACTIVE: null,
  MAINTENANCE: { label: 'Maintenance', className: 'bg-zinc-800 text-white' },
  INACTIVE: { label: 'Inactive', className: 'bg-zinc-200 text-zinc-700' },
} as const;

export function ResourceCard({ resource }: { resource: ResourceDto }) {
  const status = STATUS[resource.status];
  return (
    <Link
      to={`/resources/${resource.id}`}
      className={cn(
        'group flex h-full flex-col rounded-lg border bg-card p-4 transition-all hover:border-primary/30 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        resource.status !== 'ACTIVE' && 'opacity-75',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-muted-foreground">{resource.code}</p>
          <h3 className="mt-0.5 truncate text-sm font-semibold group-hover:text-primary">
            {resource.name}
          </h3>
        </div>
        {status && (
          <span
            className={cn(
              'shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium',
              status.className,
            )}
          >
            {status.label}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {typeLabel(resource.type)} · {resource.building.code}, wing {resource.wing}, floor{' '}
        {resource.floor}
      </p>
      <div className="mt-3 flex items-center gap-3 text-xs">
        <span className="tabular inline-flex items-center gap-1 font-medium">
          <Users className="size-3.5 text-muted-foreground" aria-hidden /> {resource.capacity} seats
        </span>
        {resource.accessibility.wheelchairAccessible && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Accessibility className="size-3.5" aria-hidden /> Step-free
          </span>
        )}
        <span className="ml-auto text-muted-foreground tabular">
          {resource.operatingHours.open}–{resource.operatingHours.close}
        </span>
      </div>
      <FacilityChips facilities={resource.facilities} max={4} className="mt-3" />
    </Link>
  );
}
