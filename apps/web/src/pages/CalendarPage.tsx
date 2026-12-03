import {
  addDays,
  RESOURCE_TYPES,
  todayIst,
  type AvailabilityDto,
  type ResourceDto,
} from '@intellireserve/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LEGEND } from '@/features/calendar/blocks';
import { DayTimeline } from '@/features/calendar/DayTimeline';
import { WeekGrid } from '@/features/calendar/WeekGrid';
import { useBuildings } from '@/hooks/use-catalog';
import { api } from '@/lib/api';
import { fmtDate, typeLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

function weekStart(date: string) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7)); // Monday
}

export function CalendarPage() {
  const { hasRole } = useAuth();
  const canBook = hasRole('ADMIN', 'COORDINATOR');
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'week' ? 'week' : 'day';
  const date = params.get('date') ?? todayIst();
  const buildingId = params.get('building') ?? '';
  const type = params.get('type') ?? '';
  const resourceId = params.get('resource') ?? '';
  const minCapacity = params.get('minCapacity') ?? '';

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const resourcesForWeek = useQuery({
    queryKey: ['resources', 'all-for-picker'],
    queryFn: () => api.page<ResourceDto>('/api/resources', { pageSize: 100 }),
    enabled: view === 'week',
    staleTime: 5 * 60_000,
  });
  const weekResource = resourceId || resourcesForWeek.data?.data[0]?.id || '';
  const from = view === 'week' ? weekStart(date) : date;

  const q = useQuery({
    queryKey: [
      'availability',
      view,
      from,
      buildingId,
      type,
      minCapacity,
      view === 'week' ? weekResource : '',
    ],
    queryFn: ({ signal }) =>
      api.get<AvailabilityDto>(
        '/api/availability',
        view === 'week'
          ? { date: from, days: 7, resourceId: weekResource }
          : { date, days: 1, buildingId, type, minCapacity },
        signal,
      ),
    enabled: view === 'day' || Boolean(weekResource),
    placeholderData: keepPreviousData,
  });
  const buildings = useBuildings();

  const step = view === 'week' ? 7 : 1;
  const days = q.data?.days ?? [];

  return (
    <>
      <PageHeader
        title="Availability"
        description={
          canBook
            ? 'Click an empty slot to start a booking for that room and time. Times are IST.'
            : 'Read-only view of room schedules. Times are IST.'
        }
        actions={
          <Tabs value={view} onValueChange={(v) => update({ view: v === 'day' ? null : v })}>
            <TabsList>
              <TabsTrigger value="day">Day</TabsTrigger>
              <TabsTrigger value="week">Week</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label={`Previous ${view}`}
            onClick={() => update({ date: addDays(date, -step) })}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Input
            type="date"
            value={date}
            onChange={(e) => e.target.value && update({ date: e.target.value })}
            className="w-40"
            aria-label="Date"
          />
          <Button
            variant="outline"
            size="icon"
            aria-label={`Next ${view}`}
            onClick={() => update({ date: addDays(date, step) })}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => update({ date: null })}>
            Today
          </Button>
        </div>
        <p className="text-sm font-medium lg:ml-2">
          {view === 'week' && days.length
            ? `${fmtDate(`${days[0]}T06:30:00Z`)} – ${fmtDate(`${days.at(-1)}T06:30:00Z`)}`
            : fmtDate(`${date}T06:30:00Z`)}
        </p>
        <div className="grid grid-cols-2 gap-2 lg:ml-auto lg:flex">
          {view === 'day' ? (
            <>
              <NativeSelect
                aria-label="Building"
                value={buildingId}
                onChange={(e) => update({ building: e.target.value })}
                className="lg:w-44"
              >
                <option value="">All buildings</option>
                {buildings.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label="Type"
                value={type}
                onChange={(e) => update({ type: e.target.value })}
                className="lg:w-40"
              >
                <option value="">All types</option>
                {RESOURCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {typeLabel(t)}
                  </option>
                ))}
              </NativeSelect>
              <Input
                type="number"
                min={1}
                placeholder="Min seats"
                aria-label="Minimum seats"
                value={minCapacity}
                onChange={(e) => update({ minCapacity: e.target.value })}
                className="lg:w-28"
              />
            </>
          ) : (
            <NativeSelect
              aria-label="Resource"
              value={weekResource}
              onChange={(e) => update({ resource: e.target.value })}
              className="col-span-2 lg:w-72"
            >
              {resourcesForWeek.data?.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} · {r.name} ({r.capacity})
                </option>
              ))}
            </NativeSelect>
          )}
        </div>
      </div>

      <ul
        className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        aria-label="Legend"
      >
        {LEGEND.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <span className={cn('inline-block size-3 rounded-sm', l.className)} aria-hidden />{' '}
            {l.label}
          </li>
        ))}
      </ul>

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-96" />
      ) : q.data.resources.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No resources match"
          description="Clear a filter to see more rooms."
        />
      ) : (
        <div className={cn('transition-opacity', q.isFetching && 'opacity-70')}>
          {view === 'day' ? (
            <DayTimeline date={date} resources={q.data.resources} canBook={canBook} />
          ) : (
            <WeekGrid days={q.data.days} entry={q.data.resources[0]!} canBook={canBook} />
          )}
        </div>
      )}
    </>
  );
}
