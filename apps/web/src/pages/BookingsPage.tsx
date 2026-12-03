import { BOOKING_STATUSES, type BookingDto, type BookingStatus } from '@intellireserve/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, ListChecks, PlusCircle, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useCurrentUser } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { Pagination } from '@/components/Pagination';
import { PriorityBadge, STATUS_LABEL, StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useDebounced } from '@/hooks/use-debounced';
import { api } from '@/lib/api';
import { fmtDate, fmtTime } from '@/lib/format';
import { cn } from '@/lib/utils';

export function BookingsPage() {
  const user = useCurrentUser();
  const isAdmin = user.role === 'ADMIN';
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search);
  const scope = params.get('scope') ?? (isAdmin ? 'all' : 'mine');
  const status = params.get('status') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const sort = params.get('sort') ?? 'start_desc';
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
    queryKey: ['bookings', { scope, status, from, to, q, sort, page }],
    queryFn: ({ signal }) =>
      api.page<BookingDto>(
        '/api/bookings',
        { scope, status, from, to, q, sort, page, pageSize: 20 },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title={isAdmin ? 'All bookings' : 'My bookings'}
        description={
          isAdmin
            ? 'Every reservation request across campus.'
            : 'Track the status of your requests and your department’s events.'
        }
        actions={
          <>
            {isAdmin && (
              <Button variant="outline" asChild>
                <Link to="/analytics#export">
                  <Download className="size-4" /> Export
                </Link>
              </Button>
            )}
            <Button asChild>
              <Link to="/bookings/new">
                <PlusCircle className="size-4" /> New booking
              </Link>
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center">
        {!isAdmin && (
          <Tabs value={scope} onValueChange={(v) => update({ scope: v === 'mine' ? null : v })}>
            <TabsList>
              <TabsTrigger value="mine">Mine</TabsTrigger>
              <TabsTrigger value="department">My department</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <div className="relative lg:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Title or reference"
            className="pl-8"
            aria-label="Search bookings"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <NativeSelect
            aria-label="Status"
            value={status}
            onChange={(e) => update({ status: e.target.value })}
            className="sm:w-40"
          >
            <option value="">Any status</option>
            {BOOKING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL(s as BookingStatus)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Sort"
            value={sort}
            onChange={(e) => update({ sort: e.target.value })}
            className="sm:w-44"
          >
            <option value="start_desc">Latest event first</option>
            <option value="start_asc">Earliest event first</option>
            <option value="created_desc">Newest request first</option>
          </NativeSelect>
          <Input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) => update({ from: e.target.value })}
            className="sm:w-38"
          />
          <Input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) => update({ to: e.target.value })}
            className="sm:w-38"
          />
        </div>
      </div>

      <div className="rounded-lg border bg-card">
        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : query.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : query.data!.data.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="No bookings found"
            description="Adjust the filters or create a new request."
          />
        ) : (
          <div className={cn('transition-opacity', query.isFetching && 'opacity-70')}>
            {/* Mobile: cards; desktop: table */}
            <ul className="divide-y md:hidden">
              {query.data!.data.map((b) => (
                <li key={b.id}>
                  <Link to={`/bookings/${b.id}`} className="block px-4 py-3 hover:bg-muted/50">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium">{b.title}</p>
                      <StatusBadge status={b.status} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {b.resource.code} · {fmtDate(b.start)} · {fmtTime(b.start)}–{fmtTime(b.end)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Event</TableHead>
                  <TableHead>Room</TableHead>
                  <TableHead>When (IST)</TableHead>
                  {(isAdmin || scope !== 'mine') && <TableHead>Requested by</TableHead>}
                  <TableHead>Priority</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data!.data.map((b) => (
                  <TableRow
                    key={b.id}
                    className="cursor-pointer"
                    onClick={() => navigate(`/bookings/${b.id}`)}
                  >
                    <TableCell className="max-w-72 pl-4">
                      <Link
                        to={`/bookings/${b.id}`}
                        className="block truncate font-medium hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {b.title}
                      </Link>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {b.reference}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-medium">{b.resource.code}</span>
                      <span className="block text-xs text-muted-foreground">
                        {b.resource.building.code}
                      </span>
                    </TableCell>
                    <TableCell className="tabular whitespace-nowrap">
                      {fmtDate(b.start)}
                      <span className="block text-xs text-muted-foreground">
                        {fmtTime(b.start)}–{fmtTime(b.end)}
                      </span>
                    </TableCell>
                    {(isAdmin || scope !== 'mine') && (
                      <TableCell>
                        {b.requestedBy.name}
                        <span className="block text-xs text-muted-foreground">
                          {b.department?.code ?? '—'}
                        </span>
                      </TableCell>
                    )}
                    <TableCell>
                      <PriorityBadge priority={b.priority} />
                    </TableCell>
                    <TableCell className="pr-4">
                      <StatusBadge status={b.status} />
                      {b.isOverrideRequest && b.status === 'PENDING' && (
                        <span className="mt-1 block text-[11px] text-primary">
                          Override request
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pagination meta={query.data!.meta} onPage={(p) => update({ page: String(p) })} />
          </div>
        )}
      </div>
    </>
  );
}
