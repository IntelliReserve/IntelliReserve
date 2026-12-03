import type { AuditLogDto } from '@intellireserve/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, FileClock, Lock } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { Pagination } from '@/components/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebounced } from '@/hooks/use-debounced';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const ENTITY_TYPES = [
  'Booking',
  'Resource',
  'User',
  'MaintenanceBlock',
  'Department',
  'Building',
  'Report',
];

const humanize = (action: string) =>
  action.charAt(0) + action.slice(1).toLowerCase().replace(/_/g, ' ');

function entityLink(a: AuditLogDto) {
  if (a.entityType === 'Booking') return `/bookings/${a.entityId}`;
  if (a.entityType === 'Resource') return `/resources/${a.entityId}`;
  return null;
}

function Json({ value }: { value: unknown }) {
  if (value === null || value === undefined)
    return <span className="text-muted-foreground">—</span>;
  return (
    <pre className="max-h-48 overflow-auto rounded bg-muted/60 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function AuditPage() {
  const [action, setAction] = useState('');
  const debouncedAction = useDebounced(action);
  const [entityType, setEntityType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['audit', debouncedAction, entityType, from, to, page],
    queryFn: () =>
      api.page<AuditLogDto>('/api/audit-logs', {
        action: debouncedAction.toUpperCase().replace(/\s+/g, '_'),
        entityType,
        from,
        to,
        page,
        pageSize: 25,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Audit log"
        description={
          <span className="inline-flex items-center gap-1.5">
            <Lock className="size-3.5" aria-hidden /> Append-only. Entries are written in the same
            transaction as the change they describe and cannot be edited or deleted.
          </span>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2 lg:flex">
        <Input
          placeholder="Action starts with… e.g. booking"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          aria-label="Action"
          className="col-span-2 lg:w-64"
        />
        <NativeSelect
          aria-label="Entity type"
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          className="lg:w-48"
        >
          <option value="">All entities</option>
          {ENTITY_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </NativeSelect>
        <div className="flex gap-2">
          <Input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </div>
      <div className="rounded-lg border bg-card">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : q.data!.data.length === 0 ? (
          <EmptyState icon={FileClock} title="No entries match" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pl-4 font-medium">When (IST)</th>
                    <th className="py-2.5 font-medium">Actor</th>
                    <th className="py-2.5 font-medium">Action</th>
                    <th className="py-2.5 font-medium">Entity</th>
                    <th className="py-2.5 font-medium">Reason</th>
                    <th className="w-10 py-2.5 pr-4" />
                  </tr>
                </thead>
                <tbody>
                  {q.data!.data.map((a) => {
                    const link = entityLink(a);
                    const expanded = open === a.id;
                    return (
                      <Fragment key={a.id}>
                        <tr className={cn('border-b align-top', expanded && 'bg-muted/30')}>
                          <td className="tabular py-2.5 pl-4 whitespace-nowrap">
                            {fmtDateTime(a.createdAt)}
                          </td>
                          <td className="py-2.5">
                            {a.actor?.name ?? 'System'}
                            <span className="block text-xs text-muted-foreground">
                              {a.actorRole.toLowerCase()}
                            </span>
                          </td>
                          <td className="py-2.5">
                            <span className="font-mono text-xs">{a.action}</span>
                            <span className="block text-xs text-muted-foreground">
                              {humanize(a.action)}
                            </span>
                          </td>
                          <td className="py-2.5">
                            {link ? (
                              <Link to={link} className="hover:underline">
                                {a.entityType}
                              </Link>
                            ) : (
                              a.entityType
                            )}
                            <span className="block font-mono text-[11px] text-muted-foreground">
                              {a.entityId.slice(-8)}
                            </span>
                          </td>
                          <td className="max-w-72 py-2.5 text-muted-foreground">
                            <span className="line-clamp-2">{a.reason || '—'}</span>
                          </td>
                          <td className="py-2.5 pr-4">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-expanded={expanded}
                              aria-label="Show details"
                              onClick={() => setOpen(expanded ? null : a.id)}
                            >
                              <ChevronDown
                                className={cn(
                                  'size-4 transition-transform',
                                  expanded && 'rotate-180',
                                )}
                              />
                            </Button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="border-b bg-muted/30">
                            <td colSpan={6} className="px-4 pb-4">
                              <div className="grid gap-3 md:grid-cols-2">
                                <div>
                                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                                    Before
                                  </p>
                                  <Json value={a.before} />
                                </div>
                                <div>
                                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                                    After
                                  </p>
                                  <Json value={a.after} />
                                </div>
                              </div>
                              {a.requestId && (
                                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                                  request {a.requestId}
                                </p>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination meta={q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}
