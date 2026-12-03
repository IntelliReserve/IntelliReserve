import {
  PRIORITIES,
  type BookingDto,
  type OverridePreviewDto,
  type Priority,
} from '@intellireserve/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ArrowRight, Ban, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ErrorState } from '@/components/ErrorState';
import { FormField } from '@/components/FormField';
import { FullPageSpinner } from '@/components/FullPageSpinner';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { ReasonDialog } from '@/components/ReasonDialog';
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useBookingActions } from '@/features/bookings/useBookingActions';
import { api, errorMessage } from '@/lib/api';
import { fmtRange } from '@/lib/format';
import { cn } from '@/lib/utils';

function BookingCard({ b, tone }: { b: BookingDto; tone: 'incoming' | 'affected' }) {
  return (
    <div
      className={cn(
        'rounded-lg border bg-card p-4',
        tone === 'incoming' ? 'border-primary/40 ring-1 ring-primary/15' : 'border-orange-300/70',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/bookings/${b.id}`} className="text-sm font-semibold hover:underline">
          {b.title}
        </Link>
        <PriorityBadge priority={b.priority} />
        <StatusBadge status={b.status} />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {b.resource.code} · {fmtRange(b.start, b.end)}
      </p>
      <p className="mt-1 text-sm">
        {b.requestedBy.name}
        {b.department && (
          <span className="text-muted-foreground"> · {b.department.name}</span>
        )} · {b.attendees} attendees
      </p>
      {b.priorityJustification && (
        <p className="mt-2 rounded bg-muted/60 px-2 py-1.5 text-sm">“{b.priorityJustification}”</p>
      )}
    </div>
  );
}

export function OverrideReviewPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [elevateTo, setElevateTo] = useState<Priority | ''>('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const { reject } = useBookingActions();

  const preview = useQuery({
    queryKey: ['override-preview', id, elevateTo],
    queryFn: () =>
      api.get<OverridePreviewDto>(`/api/bookings/${id}/override-preview`, {
        elevateTo: elevateTo || undefined,
      }),
  });

  const authorize = useMutation({
    mutationFn: () =>
      api.send<BookingDto>('POST', `/api/bookings/${id}/override`, {
        reason: reason.trim(),
        confirm: true,
        ...(elevateTo ? { elevateTo } : {}),
      }),
    onSuccess: () => {
      toast.success(
        'Override authorised. Displaced organisers were notified with ranked alternatives.',
      );
      void qc.invalidateQueries();
      navigate(`/bookings/${id}`);
    },
    onError: (err) => {
      toast.error(errorMessage(err));
      void preview.refetch();
    },
  });

  if (preview.isLoading) return <FullPageSpinner />;
  if (preview.isError)
    return <ErrorState error={preview.error} onRetry={() => preview.refetch()} />;
  const p = preview.data!;
  const reasonOk = reason.trim().length >= 10;

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-2">
        <Link to="/conflicts">
          <ArrowLeft className="size-4" /> Conflicts
        </Link>
      </Button>
      <PageHeader
        title="Review priority override"
        description="Authorising is atomic: the request takes the slots and every affected booking becomes Displaced in one transaction. Nothing is cancelled silently."
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_auto_1fr]">
        <div>
          <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Incoming request
          </p>
          <BookingCard b={p.booking} tone="incoming" />
        </div>
        <ArrowRight
          className="mx-auto hidden size-5 text-muted-foreground lg:mt-24 lg:block"
          aria-hidden
        />
        <div>
          <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Will be displaced ({p.affected.length})
          </p>
          <div className="space-y-3">
            {p.affected.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                The conflicting bookings have since been released. Authorising will simply take the
                free slots.
              </div>
            ) : (
              p.affected.map((b) => <BookingCard key={b.id} b={b} tone="affected" />)
            )}
          </div>
        </div>
      </div>

      <section className="mt-6 max-w-2xl rounded-lg border bg-card p-5">
        {!p.allowed ? (
          <div role="alert" className="flex gap-3 text-sm">
            <Ban className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="font-medium">This override is not allowed</p>
              <p className="text-muted-foreground">{p.reason}</p>
              {p.booking.status === 'PENDING' && !p.blockedByMaintenance && (
                <div className="mt-3 flex items-end gap-2">
                  <FormField label="Elevate request priority to" className="w-60">
                    <NativeSelect
                      value={elevateTo}
                      onChange={(e) => setElevateTo(e.target.value as Priority | '')}
                    >
                      <option value="">Keep {p.booking.priority.toLowerCase()}</option>
                      {PRIORITIES.filter((x) => x !== 'NORMAL').map((x) => (
                        <option key={x} value={x}>
                          {x.charAt(0) + x.slice(1).toLowerCase()}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                </div>
              )}
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (reasonOk && confirmed) authorize.mutate();
            }}
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert className="size-4 text-primary" aria-hidden /> Authorise override
            </h2>
            <FormField
              label="Elevate request priority (optional)"
              hint="Recorded with the decision. Only needed if the request must outrank a HIGH booking."
            >
              <NativeSelect
                value={elevateTo}
                onChange={(e) => setElevateTo(e.target.value as Priority | '')}
              >
                <option value="">Keep {p.booking.priority.toLowerCase()}</option>
                {PRIORITIES.filter((x) => x !== 'NORMAL').map((x) => (
                  <option key={x} value={x}>
                    {x.charAt(0) + x.slice(1).toLowerCase()}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField
              label="Reason"
              required
              error={reason && !reasonOk ? 'At least 10 characters' : undefined}
              hint="Sent to every displaced organiser and stored in the audit log."
            >
              <Textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
              />
            </FormField>
            <label className="flex items-start gap-2 rounded-md border border-orange-300/70 bg-orange-50/60 p-3 text-sm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--primary)]"
              />
              <span>
                <AlertTriangle className="mr-1 inline size-3.5 text-orange-600" aria-hidden />I
                understand {p.affected.length} booking(s) will be displaced. Their organisers will
                be notified and offered ranked alternatives.
              </span>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRejecting(true)}>
                Reject request instead
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={!reasonOk || !confirmed || authorize.isPending}
              >
                {authorize.isPending
                  ? 'Authorising…'
                  : `Authorise and displace ${p.affected.length}`}
              </Button>
            </div>
          </form>
        )}
      </section>

      <ReasonDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title="Reject this override request?"
        description="The existing bookings keep their slots and the requester is notified."
        confirmLabel="Reject request"
        destructive
        pending={reject.isPending}
        onConfirm={(r) =>
          reject.mutate({ id, reason: r }, { onSuccess: () => navigate('/conflicts') })
        }
      />
    </>
  );
}
