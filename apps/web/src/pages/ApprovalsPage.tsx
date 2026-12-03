import type { BookingDto } from '@intellireserve/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, ClipboardCheck, GitCompareArrows, Users, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Pagination } from '@/components/Pagination';
import { ReasonDialog } from '@/components/ReasonDialog';
import { PriorityBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useBookingActions } from '@/features/bookings/useBookingActions';
import { api } from '@/lib/api';
import { fmtRange, fmtRelative } from '@/lib/format';

export function ApprovalsPage() {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['bookings', 'approvals', page],
    queryFn: () =>
      api.page<BookingDto>('/api/bookings', {
        scope: 'all',
        status: 'PENDING',
        sort: 'start_asc',
        page,
        pageSize: 20,
      }),
  });
  const { approve, reject } = useBookingActions();
  const [rejecting, setRejecting] = useState<BookingDto | null>(null);

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Pending requests, soonest event first. Each request already holds its slots, so approving never conflicts."
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : q.data!.data.length === 0 ? (
        <div className="rounded-lg border bg-card">
          <EmptyState
            icon={ClipboardCheck}
            title="Inbox zero"
            description="No requests are waiting for a decision."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {q.data!.data.map((b) => (
            <article key={b.id} className="rounded-lg border bg-card p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/bookings/${b.id}`} className="font-medium hover:underline">
                      {b.title}
                    </Link>
                    <PriorityBadge priority={b.priority} />
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {b.reference}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{b.resource.code}</span> ·{' '}
                    {fmtRange(b.start, b.end)}
                  </p>
                  <p className="mt-1 text-sm">
                    {b.requestedBy.name}
                    {b.department && (
                      <span className="text-muted-foreground"> · {b.department.code}</span>
                    )}
                    <span className="text-muted-foreground">
                      {' '}
                      · requested {fmtRelative(b.createdAt)}
                    </span>
                    <span className="ml-2 inline-flex items-center gap-1 text-muted-foreground tabular">
                      <Users className="size-3.5" aria-hidden /> {b.attendees}/{b.resource.capacity}
                    </span>
                  </p>
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{b.purpose}</p>
                  {b.priorityJustification && (
                    <p className="mt-1 text-sm text-amber-900">
                      Justification: {b.priorityJustification}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  {b.isOverrideRequest ? (
                    <Button asChild>
                      <Link to={`/conflicts/${b.id}`}>
                        <GitCompareArrows className="size-4" /> Review override
                      </Link>
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        onClick={() => setRejecting(b)}
                        aria-label={`Reject ${b.title}`}
                      >
                        <X className="size-4" /> Reject
                      </Button>
                      <Button
                        disabled={approve.isPending && approve.variables?.id === b.id}
                        onClick={() => approve.mutate({ id: b.id })}
                        aria-label={`Approve ${b.title}`}
                      >
                        <Check className="size-4" /> Approve
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
          <div className="rounded-lg border bg-card">
            <Pagination meta={q.data!.meta} onPage={setPage} />
          </div>
        </div>
      )}
      <ReasonDialog
        open={Boolean(rejecting)}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={`Reject “${rejecting?.title ?? ''}”?`}
        description="The requester is notified with your reason and the held slots are released."
        confirmLabel="Reject request"
        destructive
        pending={reject.isPending}
        onConfirm={(reason) =>
          rejecting &&
          reject.mutate({ id: rejecting.id, reason }, { onSuccess: () => setRejecting(null) })
        }
      />
    </>
  );
}
