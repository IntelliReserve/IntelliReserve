import { canTransition, type BookingDto } from '@intellireserve/shared';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  Copy,
  GitCompareArrows,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { useCurrentUser } from '@/auth/AuthProvider';
import { ErrorState } from '@/components/ErrorState';
import { FacilityChips } from '@/components/FacilityChips';
import { FullPageSpinner } from '@/components/FullPageSpinner';
import { PageHeader } from '@/components/layout/PageHeader';
import { ReasonDialog } from '@/components/ReasonDialog';
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { useBookingActions } from '@/features/bookings/useBookingActions';
import { api } from '@/lib/api';
import { fmtDateTime, fmtRange, fmtRelative } from '@/lib/format';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-3 py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="col-span-2">{children}</dd>
    </div>
  );
}

export function BookingDetailPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const q = useQuery({
    queryKey: ['booking', id],
    queryFn: () => api.get<BookingDto>(`/api/bookings/${id}`),
  });
  const { approve, reject, cancel } = useBookingActions();
  const [dialog, setDialog] = useState<'reject' | 'cancel' | null>(null);
  // Captured once per visit; the actions re-check the time on the server anyway.
  const [now] = useState(() => Date.now());

  if (q.isLoading) return <FullPageSpinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const b = q.data!;
  const isAdmin = user.role === 'ADMIN';
  const isOwner = b.requestedBy.id === user.id;
  const upcoming = new Date(b.start).getTime() > now;
  const canApprove = isAdmin && b.status === 'PENDING' && !b.isOverrideRequest && upcoming;
  const canCancel = (isAdmin || isOwner) && canTransition(b.status, 'CANCELLED') && upcoming;

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-2">
        <Link to={isAdmin ? '/bookings' : '/bookings'}>
          <ArrowLeft className="size-4" /> Bookings
        </Link>
      </Button>
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 font-mono hover:text-foreground"
              onClick={() => {
                void navigator.clipboard?.writeText(b.reference);
                toast.success('Reference copied');
              }}
              aria-label={`Copy reference ${b.reference}`}
            >
              {b.reference} <Copy className="size-3" aria-hidden />
            </button>
          </span>
        }
        title={b.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={b.status} />
            <PriorityBadge priority={b.priority} />
            {b.isOverrideRequest && (
              <span className="rounded bg-primary/8 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                Override request
              </span>
            )}
          </span>
        }
        actions={
          <>
            {canApprove && (
              <>
                <Button variant="outline" onClick={() => setDialog('reject')}>
                  <X className="size-4" /> Reject
                </Button>
                <Button disabled={approve.isPending} onClick={() => approve.mutate({ id: b.id })}>
                  <Check className="size-4" /> Approve
                </Button>
              </>
            )}
            {isAdmin && b.isOverrideRequest && b.status === 'PENDING' && (
              <Button asChild>
                <Link to={`/conflicts/${b.id}`}>
                  <GitCompareArrows className="size-4" /> Review override
                </Link>
              </Button>
            )}
            {canCancel && (
              <Button variant="outline" onClick={() => setDialog('cancel')}>
                Cancel booking
              </Button>
            )}
          </>
        }
      />

      {b.status === 'DISPLACED' && (
        <div className="mb-6 flex flex-col gap-3 rounded-lg border border-orange-300/70 bg-orange-50/70 p-4 sm:flex-row sm:items-center">
          <AlertTriangle className="size-5 shrink-0 text-orange-600" aria-hidden />
          <div className="flex-1 text-sm text-orange-900">
            <p className="font-medium">
              This event lost its room{b.displacedAt ? ` ${fmtRelative(b.displacedAt)}` : ''}.
            </p>
            <p className="text-orange-900/80">
              {b.decisionReason || 'A higher-priority booking or maintenance took precedence.'}{' '}
              Choose an alternative to keep the event; it keeps its previous approval status.
            </p>
          </div>
          {(isOwner || isAdmin) && (
            <Button asChild>
              <Link to={`/bookings/${b.id}/reallocate`}>
                Compare alternatives <ArrowRight className="size-4" />
              </Link>
            </Button>
          )}
        </div>
      )}
      {b.reallocatedTo && (
        <div className="mb-6 rounded-lg border bg-violet-50/60 px-4 py-3 text-sm text-violet-900">
          This event moved to a new room.{' '}
          <Link to={`/bookings/${b.reallocatedTo}`} className="font-medium underline">
            View the new booking
          </Link>
        </div>
      )}
      {b.reallocatedFrom && (
        <div className="mb-6 rounded-lg border bg-violet-50/60 px-4 py-3 text-sm text-violet-900">
          Created by reallocation from{' '}
          <Link to={`/bookings/${b.reallocatedFrom}`} className="font-medium underline">
            the original booking
          </Link>
          .
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <section className="rounded-lg border bg-card px-5 py-2">
          <dl className="divide-y">
            <Row label="When">
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
                {fmtRange(b.start, b.end)}
              </span>
            </Row>
            <Row label="Room">
              <Link
                to={`/resources/${b.resource.id}`}
                className="inline-flex items-center gap-1.5 font-medium hover:underline"
              >
                <Building2 className="size-4 text-muted-foreground" aria-hidden />
                {b.resource.code} · {b.resource.name}
              </Link>
              <span className="block text-xs text-muted-foreground">
                {b.resource.building.name}, wing {b.resource.wing}, floor {b.resource.floor} ·{' '}
                {b.resource.capacity} seats
              </span>
            </Row>
            <Row label="Attendees">
              <span className="inline-flex items-center gap-1.5 tabular">
                <Users className="size-4 text-muted-foreground" aria-hidden /> {b.attendees}
              </span>
            </Row>
            <Row label="Requested by">
              {b.requestedBy.name}
              {b.department && (
                <span className="text-muted-foreground"> · {b.department.name}</span>
              )}
              <span className="block text-xs text-muted-foreground">
                {fmtDateTime(b.createdAt)} IST
              </span>
            </Row>
            <Row label="Purpose">
              <p className="whitespace-pre-line">{b.purpose}</p>
            </Row>
            {b.priorityJustification && (
              <Row label="Priority justification">
                <p className="whitespace-pre-line">{b.priorityJustification}</p>
              </Row>
            )}
            <Row label="Requirements">
              {b.requiredFacilities.length ? (
                <FacilityChips facilities={b.requiredFacilities} />
              ) : (
                <span className="text-muted-foreground">No specific facilities</span>
              )}
              {b.accessibilityRequired && (
                <span className="mt-1 block text-xs">Step-free access required</span>
              )}
            </Row>
            {b.decidedBy && (
              <Row label="Decision">
                {b.decidedBy.name} · {b.decidedAt ? fmtDateTime(b.decidedAt) : ''}
                {b.decisionReason && (
                  <span className="block text-muted-foreground">“{b.decisionReason}”</span>
                )}
              </Row>
            )}
            <Row label="Slot hold">
              {b.holdsSlots
                ? 'Holding its time slots'
                : b.isOverrideRequest && b.status === 'PENDING'
                  ? 'Not holding slots until an administrator authorises the override'
                  : 'Not holding slots'}
            </Row>
          </dl>
        </section>

        <section className="rounded-lg border bg-card">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">History</h2>
          <ol className="px-4 py-4">
            {[...b.history].reverse().map((h, i) => (
              <li key={i} className="relative pb-5 pl-6 last:pb-0">
                <span
                  className="absolute top-1.5 left-0 size-2.5 rounded-full border-2 border-primary bg-card"
                  aria-hidden
                />
                {i < b.history.length - 1 && (
                  <span
                    className="absolute top-4 bottom-0 left-[4.5px] w-px bg-border"
                    aria-hidden
                  />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={h.to} />
                  <span className="text-xs text-muted-foreground">{fmtDateTime(h.at)}</span>
                </div>
                <p className="mt-1 text-sm">{h.by ? h.by.name : 'System'}</p>
                {h.reason && <p className="text-xs text-muted-foreground">{h.reason}</p>}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <ReasonDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Reject “${b.title}”?`}
        description="The requester is notified with your reason and the held slots are released immediately."
        confirmLabel="Reject request"
        destructive
        pending={reject.isPending}
        onConfirm={(reason) =>
          reject.mutate({ id: b.id, reason }, { onSuccess: () => setDialog(null) })
        }
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Cancel “${b.title}”?`}
        description="The room is released for others. This cannot be undone — you would need to request it again."
        confirmLabel="Cancel booking"
        destructive
        pending={cancel.isPending}
        onConfirm={(reason) =>
          cancel.mutate({ id: b.id, reason }, { onSuccess: () => setDialog(null) })
        }
      />
    </>
  );
}
