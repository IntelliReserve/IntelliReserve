import {
  FACILITIES,
  RESOURCE_TYPES,
  type Facility,
  type ResourceDto,
} from '@intellireserve/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Accessibility, Building2, Filter, Plus, Search, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { Pagination } from '@/components/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { ResourceCard } from '@/features/resources/ResourceCard';
import { ResourceFormDialog } from '@/features/resources/ResourceFormDialog';
import { useBuildings } from '@/hooks/use-catalog';
import { useDebounced } from '@/hooks/use-debounced';
import { api } from '@/lib/api';
import { facilityLabel, typeLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

export function ResourcesPage() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search);
  const [creating, setCreating] = useState(false);
  const buildings = useBuildings();

  const type = params.get('type') ?? '';
  const buildingId = params.get('building') ?? '';
  const minCapacity = params.get('minCapacity') ?? '';
  const facilities = (params.get('facilities') ?? '').split(',').filter(Boolean) as Facility[];
  const accessible = params.get('accessible') === 'true';
  const includeInactive = params.get('inactive') === 'true';
  const page = Number(params.get('page') ?? 1);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const query = useQuery({
    queryKey: [
      'resources',
      { q, type, buildingId, minCapacity, facilities, accessible, includeInactive, page },
    ],
    queryFn: ({ signal }) =>
      api.page<ResourceDto>(
        '/api/resources',
        {
          q,
          type,
          buildingId,
          minCapacity,
          facilities,
          accessible: accessible || undefined,
          includeInactive: includeInactive || undefined,
          page,
          pageSize: 24,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  const activeFilters =
    [type, buildingId, minCapacity, accessible ? '1' : '', includeInactive ? '1' : ''].filter(
      Boolean,
    ).length + facilities.length;

  return (
    <>
      <PageHeader
        title="Resources"
        description="Classrooms, seminar halls, labs and auditoriums across campus."
        actions={
          isAdmin && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Add resource
            </Button>
          )
        }
      />

      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or code"
            className="pl-8"
            aria-label="Search resources"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <NativeSelect
            aria-label="Type"
            value={type}
            onChange={(e) => update({ type: e.target.value })}
            className="sm:w-40"
          >
            <option value="">All types</option>
            {RESOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {typeLabel(t)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Building"
            value={buildingId}
            onChange={(e) => update({ building: e.target.value })}
            className="sm:w-48"
          >
            <option value="">All buildings</option>
            {buildings.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="justify-start">
              <Filter className="size-4" /> More filters
              {activeFilters > 0 && (
                <span className="tabular rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">
                  {activeFilters}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 space-y-4">
            <div>
              <label htmlFor="min-cap" className="text-xs font-medium">
                Minimum seats
              </label>
              <Input
                id="min-cap"
                type="number"
                min={1}
                value={minCapacity}
                onChange={(e) => update({ minCapacity: e.target.value })}
                className="mt-1"
              />
            </div>
            <fieldset>
              <legend className="text-xs font-medium">Facilities (all of)</legend>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {FACILITIES.map((f) => {
                  const on = facilities.includes(f);
                  return (
                    <button
                      type="button"
                      key={f}
                      aria-pressed={on}
                      onClick={() =>
                        update({
                          facilities: (on
                            ? facilities.filter((x) => x !== f)
                            : [...facilities, f]
                          ).join(','),
                        })
                      }
                      className={cn(
                        'rounded-md px-2 py-1 text-xs ring-1 ring-inset transition-colors',
                        on
                          ? 'bg-primary text-primary-foreground ring-primary'
                          : 'ring-border hover:bg-muted',
                      )}
                    >
                      {facilityLabel(f)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={accessible}
                onChange={(e) => update({ accessible: e.target.checked ? 'true' : null })}
                className="size-4 accent-[var(--primary)]"
              />
              <Accessibility className="size-4 text-muted-foreground" aria-hidden /> Step-free
              access only
            </label>
            {isAdmin && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => update({ inactive: e.target.checked ? 'true' : null })}
                  className="size-4 accent-[var(--primary)]"
                />
                Include deactivated resources
              </label>
            )}
          </PopoverContent>
        </Popover>
        {activeFilters > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
            <X className="size-3.5" /> Clear
          </Button>
        )}
      </div>

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : query.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : query.data!.data.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No resources match these filters"
          description="Try fewer facilities or a smaller minimum capacity."
        />
      ) : (
        <div className={cn('transition-opacity', query.isFetching && 'opacity-70')}>
          <p className="mb-3 text-xs text-muted-foreground tabular">
            {query.data!.meta.total} resources
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {query.data!.data.map((r) => (
              <ResourceCard key={r.id} resource={r} />
            ))}
          </div>
          <div className="mt-4 rounded-lg border">
            <Pagination meta={query.data!.meta} onPage={(p) => update({ page: String(p) })} />
          </div>
        </div>
      )}
      {isAdmin && <ResourceFormDialog open={creating} onOpenChange={setCreating} />}
    </>
  );
}
