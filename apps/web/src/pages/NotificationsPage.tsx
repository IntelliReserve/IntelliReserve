import type { NotificationDto, NotificationType } from '@intellireserve/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  GitCompareArrows,
  Inbox,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Pagination } from '@/components/Pagination';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { fmtDateTime, fmtRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

const ICONS: Partial<Record<NotificationType, { icon: typeof Bell; className: string }>> = {
  BOOKING_APPROVED: { icon: CheckCircle2, className: 'text-emerald-600 bg-emerald-50' },
  BOOKING_REJECTED: { icon: XCircle, className: 'text-rose-600 bg-rose-50' },
  BOOKING_DISPLACED: { icon: AlertTriangle, className: 'text-orange-600 bg-orange-50' },
  REALLOCATION_AVAILABLE: { icon: GitCompareArrows, className: 'text-violet-600 bg-violet-50' },
  BOOKING_REALLOCATED: { icon: GitCompareArrows, className: 'text-violet-600 bg-violet-50' },
  MAINTENANCE_SCHEDULED: { icon: Wrench, className: 'text-zinc-700 bg-zinc-100' },
  BOOKING_CANCELLED: { icon: BellOff, className: 'text-zinc-600 bg-zinc-100' },
};

export function NotificationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['notifications', 'list', filter, page],
    queryFn: () =>
      api.page<NotificationDto>('/api/notifications', {
        unread: filter === 'unread' ? 'true' : undefined,
        page,
        pageSize: 20,
      }),
    placeholderData: keepPreviousData,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['notifications'] });
  const markRead = useMutation({
    mutationFn: (id: string) => api.send('POST', `/api/notifications/${id}/read`),
    onSuccess: refresh,
  });
  const markAll = useMutation({
    mutationFn: () => api.send('POST', '/api/notifications/read-all'),
    onSuccess: refresh,
  });
  const unread = Number(q.data?.meta.unread ?? 0);

  const open = (n: NotificationDto) => {
    if (!n.readAt) markRead.mutate(n.id);
    if (n.bookingId)
      navigate(
        n.type === 'REALLOCATION_AVAILABLE' || n.type === 'BOOKING_DISPLACED'
          ? `/bookings/${n.bookingId}/reallocate`
          : `/bookings/${n.bookingId}`,
      );
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Decisions, displacements and reallocation suggestions for your bookings."
        actions={
          <Button
            variant="outline"
            disabled={!unread || markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            <CheckCheck className="size-4" /> Mark all read
          </Button>
        }
      />
      <Tabs
        value={filter}
        onValueChange={(v) => {
          setFilter(v as 'all' | 'unread');
          setPage(1);
        }}
        className="mb-4"
      >
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="unread">Unread{unread ? ` (${unread})` : ''}</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="rounded-lg border bg-card">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : q.data!.data.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          />
        ) : (
          <>
            <ul className="divide-y">
              {q.data!.data.map((n) => {
                const style = ICONS[n.type] ?? {
                  icon: Bell,
                  className: 'text-primary bg-primary/8',
                };
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => open(n)}
                      className={cn(
                        'flex w-full gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/50',
                        !n.readAt && 'bg-primary/[0.03]',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-full',
                          style.className,
                        )}
                      >
                        <style.icon className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={cn('text-sm', !n.readAt && 'font-semibold')}>
                            {n.title}
                          </span>
                          {!n.readAt && (
                            <span
                              className="size-1.5 rounded-full bg-primary"
                              aria-label="Unread"
                            />
                          )}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {n.message}
                        </span>
                        <time
                          className="mt-1 block text-xs text-muted-foreground"
                          dateTime={n.createdAt}
                          title={fmtDateTime(n.createdAt)}
                        >
                          {fmtRelative(n.createdAt)}
                        </time>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pagination meta={q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}
