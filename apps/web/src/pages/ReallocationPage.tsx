import type {
  BookingDto,
  ReallocationCandidateDto,
  ReallocationSuggestionsDto,
  ScoreBreakdown,
} from '@intellireserve/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Filter, Info, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { useCurrentUser } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { FacilityChips } from '@/components/FacilityChips';
import { FullPageSpinner } from '@/components/FullPageSpinner';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { api, errorMessage } from '@/lib/api';
import { fmtPct, fmtRange, fmtRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

const COMPONENTS: Array<{
  key: keyof ScoreBreakdown;
  label: string;
  weight: number;
  color: string;
}> = [
  { key: 'capacityFit', label: 'Capacity fit', weight: 0.4, color: 'bg-chart-1' },
  { key: 'utilizationFairness', label: 'Fairness', weight: 0.3, color: 'bg-chart-2' },
  { key: 'floorProximity', label: 'Floor', weight: 0.2, color: 'bg-chart-3' },
  { key: 'buildingProximity', label: 'Building', weight: 0.1, color: 'bg-chart-4' },
];

const CONSTRAINT_LABEL: Record<string, string> = {
  SAME_RESOURCE: 'original room',
  STATUS: 'not active',
  OPERATING_HOURS: 'closed at that time',
  CAPACITY: 'too small',
  FACILITIES: 'missing facilities',
  ACCESSIBILITY: 'not step-free',
  OCCUPIED: 'already booked',
};

function ScoreBar({ c }: { c: ReallocationCandidateDto }) {
  return (
    <div>
      <div
        className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`Score ${c.score.toFixed(3)} out of 1`}
      >
        {COMPONENTS.map((k) => (
          <div key={k.key} className={k.color} style={{ width: `${c.weighted[k.key] * 100}%` }} />
        ))}
      </div>
    </div>
  );
}

function CandidateCard({
  c,
  best,
  canChoose,
  onChoose,
}: {
  c: ReallocationCandidateDto;
  best: boolean;
  canChoose: boolean;
  onChoose: () => void;
}) {
  return (
    <article
      className={cn(
        'flex flex-col rounded-lg border bg-card p-4',
        best && 'border-primary/50 ring-1 ring-primary/20',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="tabular flex size-6 items-center justify-center rounded-full bg-muted text-xs font-semibold">
              {c.rank}
            </span>
            {best && (
              <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                <Trophy className="size-3" aria-hidden /> Best match
              </span>
            )}
          </div>
          <Link
            to={`/resources/${c.resource.id}`}
            className="mt-2 block font-semibold hover:underline"
          >
            {c.resource.code} · {c.resource.name}
          </Link>
          <p className="text-xs text-muted-foreground">
            {c.resource.building.name}, wing {c.resource.wing}, floor {c.resource.floor} ·{' '}
            {c.resource.capacity} seats
          </p>
        </div>
        <div className="text-right">
          <p className="tabular text-2xl font-semibold tracking-tight">{c.score.toFixed(3)}</p>
          <p className="text-[11px] text-muted-foreground">score / 1.000</p>
        </div>
      </div>
      <div className="mt-4">
        <ScoreBar c={c} />
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          {COMPONENTS.map((k) => (
            <div key={k.key} className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-1.5 text-muted-foreground">
                <span className={cn('size-2 rounded-sm', k.color)} aria-hidden /> {k.label}
              </dt>
              <dd className="tabular">
                {c.components[k.key].toFixed(2)} × {k.weight} ={' '}
                <span className="font-medium">{c.weighted[k.key].toFixed(3)}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <ul className="mt-4 space-y-1 border-t pt-3 text-xs text-muted-foreground">
        {c.explanation.map((e) => (
          <li key={e} className="flex gap-1.5">
            <CheckCircle2 className="mt-px size-3.5 shrink-0 text-success" aria-hidden /> {e}
          </li>
        ))}
      </ul>
      <FacilityChips facilities={c.resource.facilities} max={5} className="mt-3" />
      {canChoose && (
        <Button className="mt-4 w-full" variant={best ? 'default' : 'outline'} onClick={onChoose}>
          Move event here
        </Button>
      )}
    </article>
  );
}

export function ReallocationPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [choice, setChoice] = useState<ReallocationCandidateDto | null>(null);

  const q = useQuery({
    queryKey: ['alternatives', id],
    queryFn: () =>
      api.get<ReallocationSuggestionsDto>(`/api/bookings/${id}/alternatives`, { limit: 6 }),
  });
  const accept = useMutation({
    mutationFn: (resourceId: string) =>
      api.send<BookingDto>('POST', `/api/bookings/${id}/reallocate`, { resourceId }),
    onSuccess: (b) => {
      toast.success(
        `Moved to ${b.resource.code}. ${b.status === 'APPROVED' ? 'Your approval carried over.' : 'Awaiting approval.'}`,
      );
      void qc.invalidateQueries();
      navigate(`/bookings/${b.id}`);
    },
    onError: (err) => {
      toast.error(errorMessage(err));
      setChoice(null);
      void q.refetch();
    },
  });

  if (q.isLoading) return <FullPageSpinner label="Ranking alternatives" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data!;
  const b = s.booking;
  const canChoose =
    b.status === 'DISPLACED' && (user.role === 'ADMIN' || b.requestedBy.id === user.id);
  const rejected = Object.entries(s.rejectedByConstraint);

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-2">
        <Link to={`/bookings/${b.id}`}>
          <ArrowLeft className="size-4" /> Booking
        </Link>
      </Button>
      <PageHeader
        title="Compare alternatives"
        description={
          <>
            For <span className="font-medium text-foreground">{b.title}</span> · {b.attendees}{' '}
            attendees · {fmtRange(b.start, b.end)}
          </>
        }
        actions={<StatusBadge status={b.status} />}
      />

      <div className="mb-6 grid gap-3 lg:grid-cols-[1fr_1fr]">
        <div className="rounded-lg border bg-card p-4 text-sm">
          <p className="flex items-center gap-1.5 font-medium">
            <Info className="size-4 text-muted-foreground" aria-hidden /> How rooms are ranked
          </p>
          <p className="mt-1 text-muted-foreground">
            Deterministic weighted score: capacity fit 40%, fairness (less-used rooms first) 30%,
            floor proximity 20%, building/wing proximity 10%. Ties break on capacity fit, then fewer
            seats, then room code.
          </p>
        </div>
        <div className="rounded-lg border bg-card p-4 text-sm">
          <p className="flex items-center gap-1.5 font-medium">
            <Filter className="size-4 text-muted-foreground" aria-hidden /> Hard constraints
          </p>
          <p className="mt-1 text-muted-foreground">
            {s.evaluatedCount} rooms checked, {s.eligibleCount} eligible.
            {rejected.length > 0 &&
              ' Excluded: ' +
                rejected
                  .map(([k, n]) => `${n} ${CONSTRAINT_LABEL[k] ?? k.toLowerCase()}`)
                  .join(', ') +
                '.'}
          </p>
        </div>
      </div>

      {b.status !== 'DISPLACED' && (
        <p className="mb-4 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          This booking is {b.status.toLowerCase()}, so these are informational. Alternatives can be
          accepted only after a booking is displaced.
        </p>
      )}

      {s.candidates.length === 0 ? (
        <div className="rounded-lg border bg-card">
          <EmptyState
            icon={Filter}
            title="No room satisfies every requirement"
            description="Try a different time, or ask an administrator for help. Your event stays displaced until you decide."
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {s.candidates.map((c, i) => (
            <CandidateCard
              key={c.resource.id}
              c={c}
              best={i === 0}
              canChoose={canChoose}
              onChoose={() => setChoice(c)}
            />
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        Generated {fmtRelative(s.generatedAt)} · utilisation measured over the previous 28 days (
        {s.candidates[0] ? `top pick ${fmtPct(s.candidates[0].utilizationRate)} used` : 'n/a'}).
      </p>

      <AlertDialog open={Boolean(choice)} onOpenChange={(o) => !o && setChoice(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Move “{b.title}” to {choice?.resource.code}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The new room is claimed in a single transaction. If someone takes it first, you’ll see
              an error and the list will refresh — your event stays displaced, nothing is lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={accept.isPending}>Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={accept.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (choice) accept.mutate(choice.resource.id);
              }}
            >
              {accept.isPending ? 'Moving…' : 'Confirm move'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
