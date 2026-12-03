import {
  addDays,
  todayIst,
  type AvailabilityDto,
  type ResourceDto,
  type ResourceStatus,
} from '@intellireserve/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Accessibility,
  ArrowLeft,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Ear,
  MoreHorizontal,
  Pencil,
  PlusCircle,
  Power,
  Users,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthProvider';
import { ErrorState } from '@/components/ErrorState';
import { FacilityChips } from '@/components/FacilityChips';
import { FullPageSpinner } from '@/components/FullPageSpinner';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { ReasonDialog } from '@/components/ReasonDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { WeekGrid } from '@/features/calendar/WeekGrid';
import { MaintenanceDialog } from '@/features/resources/MaintenanceDialog';
import { ResourceFormDialog } from '@/features/resources/ResourceFormDialog';
import { api, errorMessage } from '@/lib/api';
import { fmtDays, fmtRange, typeLabel } from '@/lib/format';

interface ResourceDetail {
  resource: ResourceDto;
  upcomingBookings: number;
  maintenance: Array<{ id: string; start: string; end: string; reason: string }>;
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Users;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm">{children}</div>
      </div>
    </div>
  );
}

export function ResourceDetailPage() {
  const { id = '' } = useParams();
  const { hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const canBook = hasRole('ADMIN', 'COORDINATOR');
  const qc = useQueryClient();
  const [weekOffset, setWeekOffset] = useState(0);
  const [editing, setEditing] = useState(false);
  const [maintaining, setMaintaining] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState<ResourceStatus>('INACTIVE');

  const detail = useQuery({
    queryKey: ['resource', id],
    queryFn: () => api.get<ResourceDetail>(`/api/resources/${id}`),
  });
  const from = addDays(todayIst(), weekOffset * 7);
  const week = useQuery({
    queryKey: ['availability', 'resource', id, from],
    queryFn: () =>
      api.get<AvailabilityDto>('/api/availability', { date: from, days: 7, resourceId: id }),
  });

  const setStatus = useMutation({
    mutationFn: (reason: string) =>
      api.send('PATCH', `/api/resources/${id}/status`, { status: nextStatus, reason }),
    onSuccess: () => {
      toast.success('Status updated');
      setStatusOpen(false);
      void qc.invalidateQueries({ queryKey: ['resource', id] });
      void qc.invalidateQueries({ queryKey: ['resources'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (detail.isLoading) return <FullPageSpinner />;
  if (detail.isError) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />;
  const { resource: r, maintenance, upcomingBookings } = detail.data!;

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-2">
        <Link to="/resources">
          <ArrowLeft className="size-4" /> Resources
        </Link>
      </Button>
      <PageHeader
        eyebrow={<span className="font-mono">{r.code}</span>}
        title={r.name}
        description={`${typeLabel(r.type)} in ${r.building.name}`}
        actions={
          <>
            {canBook && r.status === 'ACTIVE' && (
              <Button asChild>
                <Link to={`/bookings/new?resource=${r.id}`}>
                  <PlusCircle className="size-4" /> Book this room
                </Link>
              </Button>
            )}
            {isAdmin && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Resource actions">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil className="size-4" /> Edit details
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMaintaining(true)}>
                    <Wrench className="size-4" /> Schedule maintenance
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setNextStatus(r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
                      setStatusOpen(true);
                    }}
                  >
                    <Power className="size-4" /> Change status
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      {r.status !== 'ACTIVE' && (
        <div className="mb-5 rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm">
          <span className="font-medium">
            {r.status === 'MAINTENANCE' ? 'Under maintenance' : 'Deactivated'}
          </span>
          {r.statusReason && <span className="text-muted-foreground"> — {r.statusReason}</span>}
          <span className="block text-xs text-muted-foreground">
            Not bookable. Past bookings and reports keep their history.
          </span>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
        <aside className="space-y-4">
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <Fact icon={Users} label="Capacity">
              <span className="tabular font-medium">{r.capacity}</span> seats
            </Fact>
            <Fact icon={Building2} label="Location">
              {r.building.name}, wing {r.wing},{' '}
              {r.floor === 0 ? 'ground floor' : `floor ${r.floor}`}
            </Fact>
            <Fact icon={Clock} label="Opening hours">
              <span className="tabular">
                {r.operatingHours.open}–{r.operatingHours.close}
              </span>{' '}
              · {fmtDays(r.operatingHours.days)}
            </Fact>
            <Fact icon={Accessibility} label="Accessibility">
              {r.accessibility.wheelchairAccessible ? 'Step-free access' : 'Not step-free'}
              {r.accessibility.notes && (
                <span className="block text-xs text-muted-foreground">{r.accessibility.notes}</span>
              )}
            </Fact>
            {r.accessibility.hearingLoop && (
              <Fact icon={Ear} label="Hearing support">
                Induction loop installed
              </Fact>
            )}
            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">Facilities</p>
              <FacilityChips facilities={r.facilities} />
            </div>
            {r.description && (
              <p className="border-t pt-3 text-sm text-muted-foreground">{r.description}</p>
            )}
          </div>
          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Upcoming maintenance</h2>
              {isAdmin && (
                <Button variant="ghost" size="sm" onClick={() => setMaintaining(true)}>
                  Schedule
                </Button>
              )}
            </div>
            {maintenance.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">None scheduled.</p>
            ) : (
              <ul className="divide-y">
                {maintenance.map((m) => (
                  <li key={m.id} className="px-4 py-3 text-sm">
                    <p className="font-medium">{fmtRange(m.start, m.end)}</p>
                    <p className="text-xs text-muted-foreground">{m.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {isAdmin && (
            <p className="px-1 text-xs text-muted-foreground tabular">
              {upcomingBookings} upcoming pending/approved booking(s)
            </p>
          )}
        </aside>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Next 7 days</h2>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous week"
                disabled={weekOffset === 0}
                onClick={() => setWeekOffset((w) => w - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next week"
                onClick={() => setWeekOffset((w) => w + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
          {week.isError ? (
            <ErrorState error={week.error} compact />
          ) : week.data?.resources[0] ? (
            <WeekGrid
              days={week.data.days}
              entry={week.data.resources[0]}
              canBook={canBook && r.status === 'ACTIVE'}
            />
          ) : (
            <Skeleton className="h-96" />
          )}
        </section>
      </div>

      {isAdmin && (
        <>
          <ResourceFormDialog open={editing} onOpenChange={setEditing} resource={r} />
          <MaintenanceDialog resource={r} open={maintaining} onOpenChange={setMaintaining} />
          <ReasonDialog
            open={statusOpen}
            onOpenChange={setStatusOpen}
            title={`Change status of ${r.code}`}
            description="Deactivating keeps all history. It is refused while upcoming bookings still use the room — schedule maintenance instead to displace them with alternatives."
            confirmLabel="Update status"
            pending={setStatus.isPending}
            onConfirm={(reason) => setStatus.mutate(reason)}
          >
            <div className="space-y-1.5">
              <label htmlFor="next-status" className="text-sm font-medium">
                New status
              </label>
              <NativeSelect
                id="next-status"
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as ResourceStatus)}
              >
                <option value="ACTIVE">Active</option>
                <option value="MAINTENANCE">Maintenance (indefinite)</option>
                <option value="INACTIVE">Inactive (deactivated)</option>
              </NativeSelect>
            </div>
          </ReasonDialog>
        </>
      )}
    </>
  );
}
