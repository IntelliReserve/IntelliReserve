import type { BookingDto } from '@intellireserve/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, GitCompareArrows, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { fmtRange, fmtRelative } from '@/lib/format';

function Section({
  title,
  description,
  query,
  render,
  empty,
}: {
  title: string;
  description: string;
  query: ReturnType<typeof useQuery<{ data: BookingDto[] }>>;
  render: (b: BookingDto) => React.ReactNode;
  empty: string;
}) {
  return (
    <section className="rounded-lg border bg-card">
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold">
          {title}
          {query.data && (
            <span className="ml-2 text-muted-foreground tabular">{query.data.data.length}</span>
          )}
        </h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {query.isError ? (
        <ErrorState error={query.error} compact onRetry={() => query.refetch()} />
      ) : query.isLoading ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : query.data!.data.length === 0 ? (
        <EmptyState compact icon={ShieldCheck} title={empty} />
      ) : (
        <ul className="divide-y">
          {query.data!.data.map((b) => (
            <li key={b.id}>{render(b)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ConflictsPage() {
  const overrides = useQuery({
    queryKey: ['bookings', 'conflicts', 'overrides'],
    queryFn: () =>
      api.page<BookingDto>('/api/bookings', {
        scope: 'all',
        status: 'PENDING',
        overrideOnly: true,
        sort: 'start_asc',
        pageSize: 50,
      }),
  });
  const displaced = useQuery({
    queryKey: ['bookings', 'conflicts', 'displaced'],
    queryFn: () =>
      api.page<BookingDto>('/api/bookings', {
        scope: 'all',
        status: 'DISPLACED',
        sort: 'start_asc',
        pageSize: 50,
      }),
  });

  return (
    <>
      <PageHeader
        title="Conflicts"
        description="Priority override requests waiting for a decision, and displaced events that still need a room."
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <Section
          title="Override requests"
          description="A higher-priority request wants a slot that is already taken."
          query={overrides}
          empty="No override requests"
          render={(b) => (
            <div className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium">{b.title}</p>
                  <PriorityBadge priority={b.priority} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {b.resource.code} · {fmtRange(b.start, b.end)} · {b.conflictsWith.length}{' '}
                  conflicting
                </p>
              </div>
              <Button size="sm" asChild>
                <Link to={`/conflicts/${b.id}`}>
                  Review <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </div>
          )}
        />
        <Section
          title="Displaced events"
          description="Their organisers were sent ranked alternatives. You can also pick one for them."
          query={displaced}
          empty="No displaced events"
          render={(b) => (
            <div className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium">{b.title}</p>
                  <StatusBadge status={b.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {b.resource.code} · {fmtRange(b.start, b.end)} ·{' '}
                  {b.department?.code ?? b.requestedBy.name}
                  {b.displacedAt ? ` · displaced ${fmtRelative(b.displacedAt)}` : ''}
                </p>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link to={`/bookings/${b.id}/reallocate`}>
                  <GitCompareArrows className="size-3.5" /> Alternatives
                </Link>
              </Button>
            </div>
          )}
        />
      </div>
    </>
  );
}
