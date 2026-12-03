import type { BookingDto } from '@intellireserve/shared';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CalendarClock,
  CalendarRange,
  ClipboardCheck,
  GitCompareArrows,
  Inbox,
  PlusCircle,
  Wrench,
} from 'lucide-react';
import { lazy, Suspense, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useCurrentUser } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { BookingRow } from '@/features/bookings/BookingRow';
import { Panel } from '@/features/dashboard/Panel';
import { useDashboard } from '@/hooks/use-badges';
import { fmtDate } from '@/lib/format';

function BookingList({
  items,
  empty,
  loading,
  showRequester,
}: {
  items?: BookingDto[];
  empty: ReactNode;
  loading: boolean;
  showRequester?: boolean;
}) {
  if (loading) {
    return (
      <div className="space-y-3 p-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  if (!items?.length) return <>{empty}</>;
  return (
    <ul className="divide-y">
      {items.map((b) => (
        <li key={b.id}>
          <BookingRow booking={b} showRequester={showRequester} />
        </li>
      ))}
    </ul>
  );
}

function greeting() {
  const h = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const AdminTrend = lazy(() =>
  import('@/features/dashboard/AdminTrend').then((m) => ({ default: m.AdminTrend })),
);

export function DashboardPage() {
  const user = useCurrentUser();
  const q = useDashboard();
  const c = q.data?.counts ?? {};
  const loading = q.isLoading;
  const first = user.name.replace(/^Dr\.?\s+/, '').split(' ')[0];

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <>
      <PageHeader
        eyebrow={fmtDate(new Date())}
        title={`${greeting()}, ${first}`}
        description={
          user.role === 'ADMIN'
            ? 'Requests waiting for a decision and conflicts that need attention.'
            : user.role === 'COORDINATOR'
              ? 'Your requests, upcoming events, and anything that needs your action.'
              : 'Upcoming events in your department. Schedules are read-only for faculty.'
        }
        actions={
          user.role !== 'FACULTY' ? (
            <Button asChild>
              <Link to="/bookings/new">
                <PlusCircle className="size-4" /> New booking
              </Link>
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link to="/calendar">
                <CalendarRange className="size-4" /> Check availability
              </Link>
            </Button>
          )
        }
      />

      {user.role === 'ADMIN' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Awaiting approval"
              value={c.pending ?? 0}
              icon={ClipboardCheck}
              to="/approvals"
              loading={loading}
              tone={c.pending ? 'attention' : 'default'}
            />
            <StatCard
              label="Open conflicts"
              value={(c.overrides ?? 0) + (c.displaced ?? 0)}
              hint={`${c.overrides ?? 0} override · ${c.displaced ?? 0} displaced`}
              icon={GitCompareArrows}
              to="/conflicts"
              loading={loading}
            />
            <StatCard
              label="Events today"
              value={c.todayCount ?? 0}
              icon={CalendarClock}
              to="/calendar"
              loading={loading}
            />
            <StatCard
              label="Active resources"
              value={c.activeResources ?? 0}
              hint={`${c.inMaintenance ?? 0} under maintenance`}
              icon={Building2}
              to="/resources"
              loading={loading}
            />
          </div>
          <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <Panel
              title="Needs attention"
              description="Override requests first, then oldest pending"
              action={
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/approvals">
                    All approvals <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              }
            >
              <BookingList
                items={q.data?.attention}
                loading={loading}
                showRequester
                empty={
                  <EmptyState
                    compact
                    icon={Inbox}
                    title="Nothing waiting"
                    description="New requests will appear here."
                  />
                }
              />
            </Panel>
            <Suspense fallback={<Skeleton className="h-72" />}>
              <AdminTrend />
            </Suspense>
          </div>
          <div className="mt-6">
            <Panel title="Starting soon" description="Approved events in the next days">
              <BookingList
                items={q.data?.upcoming}
                loading={loading}
                showRequester
                empty={<EmptyState compact icon={CalendarClock} title="No upcoming events" />}
              />
            </Panel>
          </div>
        </>
      )}

      {user.role === 'COORDINATOR' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Pending requests"
              value={c.pending ?? 0}
              icon={ClipboardCheck}
              to="/bookings?status=PENDING"
              loading={loading}
            />
            <StatCard
              label="Upcoming approved"
              value={c.upcoming ?? 0}
              icon={CalendarClock}
              to="/bookings?status=APPROVED"
              loading={loading}
            />
            <StatCard
              label="Need a new room"
              value={c.displaced ?? 0}
              icon={AlertTriangle}
              to="/bookings?status=DISPLACED"
              loading={loading}
              tone={c.displaced ? 'attention' : 'default'}
            />
            <StatCard
              label="Unread notifications"
              value={c.unread ?? 0}
              icon={Bell}
              to="/notifications"
              loading={loading}
            />
          </div>
          {Boolean(c.displaced) && (
            <div className="mt-6 flex flex-col gap-3 rounded-lg border border-orange-300/60 bg-orange-50/60 p-4 sm:flex-row sm:items-center">
              <AlertTriangle className="size-5 shrink-0 text-orange-600" aria-hidden />
              <div className="flex-1 text-sm">
                <p className="font-medium text-orange-900">An event of yours was displaced</p>
                <p className="text-orange-900/80">
                  A higher-priority booking or maintenance took its room. Ranked alternatives are
                  ready — choosing one keeps your event's approval.
                </p>
              </div>
              {q.data?.attention[0] && (
                <Button size="sm" asChild>
                  <Link to={`/bookings/${q.data.attention[0].id}/reallocate`}>
                    Compare alternatives
                  </Link>
                </Button>
              )}
            </div>
          )}
          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <Panel title="Needs your action">
              <BookingList
                items={q.data?.attention}
                loading={loading}
                empty={<EmptyState compact icon={Inbox} title="You're all caught up" />}
              />
            </Panel>
            <Panel
              title="Upcoming"
              action={
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/bookings">
                    My bookings <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              }
            >
              <BookingList
                items={q.data?.upcoming}
                loading={loading}
                empty={
                  <EmptyState
                    compact
                    icon={CalendarClock}
                    title="No upcoming bookings"
                    action={
                      <Button size="sm" asChild>
                        <Link to="/bookings/new">Request a room</Link>
                      </Button>
                    }
                  />
                }
              />
            </Panel>
          </div>
        </>
      )}

      {user.role === 'FACULTY' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:max-w-lg">
            <StatCard
              label="Events today"
              value={c.todayCount ?? 0}
              icon={CalendarClock}
              to="/calendar"
              loading={loading}
            />
            <StatCard
              label="Bookable resources"
              value={c.activeResources ?? 0}
              icon={Building2}
              to="/resources"
              loading={loading}
            />
          </div>
          <div className="mt-6">
            <Panel
              title="Upcoming in your department"
              description="Read-only. Contact a coordinator or admin to request changes."
            >
              <BookingList
                items={q.data?.upcoming}
                loading={loading}
                empty={<EmptyState compact icon={Wrench} title="No upcoming events" />}
              />
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
