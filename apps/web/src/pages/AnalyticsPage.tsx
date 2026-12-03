import {
  addDays,
  todayIst,
  type AnalyticsOverviewDto,
  type ForecastDto,
} from '@intellireserve/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FlaskConical, Info } from 'lucide-react';
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { StatCard } from '@/components/StatCard';
import { STATUS_LABEL } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip as UiTooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ChartPanel, Legend } from '@/features/analytics/ChartPanel';
import {
  ANIMATE,
  AXIS,
  CURSOR,
  GRID_STROKE,
  TOOLTIP_STYLE,
} from '@/features/analytics/chart-theme';
import { api, errorMessage } from '@/lib/api';
import { DAY_SHORT, fmtDate, fmtNumber, fmtPct } from '@/lib/format';
import { cn } from '@/lib/utils';

const PRESETS = [
  { label: '7 days', days: 7 },
  { label: '28 days', days: 28 },
  { label: '90 days', days: 90 },
];

const DEFINITIONS = {
  requests: 'Booking requests created in the range by a person (reallocation copies excluded).',
  approval:
    'Requests approved at any point ÷ (approved + rejected). Pending and cancelled requests are excluded.',
  utilization:
    'Approved or completed booked hours ÷ open hours of every active room, over the range.',
  capacity: 'Attendees ÷ seats, summed over approved or completed bookings in the range.',
  reallocation:
    'Displaced bookings that were moved to an alternative ÷ all bookings displaced in the range.',
  overrides: 'Requests that asked an administrator to override an existing booking.',
};

const short = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

function Kpi({
  label,
  value,
  definition,
  loading,
  hint,
}: {
  label: string;
  value: string;
  definition: string;
  loading: boolean;
  hint?: string;
}) {
  return (
    <div className="relative">
      <StatCard label={label} value={value} loading={loading} hint={hint} />
      <UiTooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="absolute top-3.5 right-3.5 text-muted-foreground hover:text-foreground"
            aria-label={`How ${label} is calculated`}
          >
            <Info className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{definition}</TooltipContent>
      </UiTooltip>
    </div>
  );
}

function ForecastPanel() {
  const q = useQuery({
    queryKey: ['analytics', 'forecast'],
    queryFn: () => api.get<ForecastDto>('/api/analytics/forecast'),
  });
  if (q.isError) return <ErrorState error={q.error} compact onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-80" />;
  const f = q.data;
  const recent = f.history.slice(-28);
  const data = [
    ...recent.map((h) => ({ date: h.date, actual: h.count, forecast: null as number | null })),
    ...f.forecast.map((p) => ({
      date: p.date,
      actual: null as number | null,
      forecast: p.predicted,
    })),
  ];
  // Join the two lines at the last observed day.
  if (recent.length && data[recent.length - 1])
    data[recent.length - 1]!.forecast = recent.at(-1)!.count;
  const e = f.evaluation;

  return (
    <ChartPanel
      title="Seven-day demand forecast"
      definition={`${f.method}, compared with a ${f.baseline.toLowerCase()} baseline.`}
      legend={
        <Legend
          items={[
            { label: 'Requests per day (actual)', color: 'var(--chart-1)' },
            { label: 'Forecast', color: 'var(--chart-2)', dashed: true },
          ]}
        />
      }
      table={{
        columns: ['Date', 'Day', 'Predicted requests'],
        rows: f.forecast.map((p) => [p.date, DAY_SHORT[p.dayOfWeek]!, p.predicted.toFixed(1)]),
      }}
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ left: -16, right: 12, top: 8 }}>
              <CartesianGrid vertical={false} stroke={GRID_STROKE} />
              <XAxis dataKey="date" tickFormatter={short} {...AXIS} minTickGap={20} />
              <YAxis allowDecimals={false} {...AXIS} />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(d) => fmtDate(`${String(d)}T06:30:00Z`)}
                formatter={(v) => (typeof v === 'number' ? v.toFixed(1) : v)}
              />
              <Line
                isAnimationActive={ANIMATE}
                type="monotone"
                dataKey="actual"
                name="Actual"
                stroke="var(--chart-1)"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
                connectNulls={false}
              />
              <Line
                isAnimationActive={ANIMATE}
                type="monotone"
                dataKey="forecast"
                name="Forecast"
                stroke="var(--chart-2)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3, strokeWidth: 2, stroke: 'var(--card)', fill: 'var(--chart-2)' }}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="space-y-3 px-2 text-sm">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Backtest
          </p>
          {e.modelMae === null ? (
            <p className="text-muted-foreground">
              Not enough history for a chronological backtest yet.
            </p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Model MAE</dt>
                  <dd className="tabular text-xl font-semibold">{e.modelMae.toFixed(2)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Baseline MAE</dt>
                  <dd className="tabular text-xl font-semibold">{e.baselineMae?.toFixed(2)}</dd>
                </div>
              </dl>
              <p className="text-xs text-muted-foreground">
                Trained on {e.trainDays} days ({e.trainRange?.from} → {e.trainRange?.to}), tested on
                the following {e.testDays} days ({e.testRange?.from} → {e.testRange?.to}). MAE is in
                requests per day; lower is better.
              </p>
            </>
          )}
          {f.syntheticData && (
            <p className="flex gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
              <FlaskConical className="mt-px size-3.5 shrink-0" aria-hidden />
              <span>{f.note}</span>
            </p>
          )}
        </div>
      </div>
    </ChartPanel>
  );
}

export function AnalyticsPage() {
  const yesterday = addDays(todayIst(), -1);
  const [range, setRange] = useState({ from: addDays(yesterday, -27), to: yesterday });
  const [exporting, setExporting] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['analytics', 'overview', range.from, range.to],
    queryFn: () => api.get<AnalyticsOverviewDto>('/api/analytics/overview', range),
    placeholderData: keepPreviousData,
    enabled: range.from <= range.to,
  });
  const d = q.data;
  const loading = q.isLoading;

  const download = async (report: 'bookings' | 'utilization') => {
    setExporting(report);
    try {
      await api.download(
        '/api/analytics/export',
        { report, ...range },
        `${report}-${range.from}-${range.to}.csv`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  const util = d
    ? [...d.utilizationByResource].sort((a, b) => b.utilization - a.utilization).slice(0, 10)
    : [];
  const peak = d?.peakHours.filter((p) => p.hour >= 7 && p.hour <= 21) ?? [];
  const depts = d
    ? [...d.departmentUsage].sort((a, b) => b.bookedHours - a.bookedHours).slice(0, 8)
    : [];

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Computed from stored booking records with database aggregations. Dates are IST calendar days."
        actions={
          <div id="export" className="flex gap-2">
            <Button
              variant="outline"
              disabled={exporting !== null}
              onClick={() => download('bookings')}
            >
              <Download className="size-4" />{' '}
              {exporting === 'bookings' ? 'Exporting…' : 'Bookings CSV'}
            </Button>
            <Button
              variant="outline"
              disabled={exporting !== null}
              onClick={() => download('utilization')}
            >
              <Download className="size-4" />{' '}
              {exporting === 'utilization' ? 'Exporting…' : 'Utilisation CSV'}
            </Button>
          </div>
        }
      />
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div
          className="inline-flex rounded-md border p-0.5"
          role="group"
          aria-label="Range presets"
        >
          {PRESETS.map((p) => {
            const from = addDays(yesterday, -(p.days - 1));
            const active = range.from === from && range.to === yesterday;
            return (
              <button
                key={p.days}
                type="button"
                aria-pressed={active}
                onClick={() => setRange({ from, to: yesterday })}
                className={cn(
                  'rounded px-3 py-1 text-sm',
                  active ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            aria-label="From"
            value={range.from}
            max={range.to}
            onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))}
            className="w-40"
          />
          <span className="text-muted-foreground">–</span>
          <Input
            type="date"
            aria-label="To"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))}
            className="w-40"
          />
        </div>
      </div>

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div
          className={cn('space-y-6 transition-opacity', q.isFetching && !loading && 'opacity-70')}
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi
              label="Requests"
              value={d ? fmtNumber(d.totals.requests) : '—'}
              definition={DEFINITIONS.requests}
              loading={loading}
              hint={d ? `${d.totals.pendingNow} still pending` : undefined}
            />
            <Kpi
              label="Approval rate"
              value={fmtPct(d?.approvalRate)}
              definition={DEFINITIONS.approval}
              loading={loading}
              hint={d ? `${d.totals.approved} approved · ${d.totals.rejected} rejected` : undefined}
            />
            <Kpi
              label="Utilisation"
              value={fmtPct(d?.overallUtilization, 1)}
              definition={DEFINITIONS.utilization}
              loading={loading}
            />
            <Kpi
              label="Seat fill"
              value={fmtPct(d?.capacityEfficiency)}
              definition={DEFINITIONS.capacity}
              loading={loading}
            />
            <Kpi
              label="Reallocation accepted"
              value={fmtPct(d?.reallocationAcceptanceRate)}
              definition={DEFINITIONS.reallocation}
              loading={loading}
              hint={d ? `${d.totals.reallocated} of ${d.totals.displaced} displaced` : undefined}
            />
            <Kpi
              label="Override requests"
              value={d ? String(d.totals.overrideRequests) : '—'}
              definition={DEFINITIONS.overrides}
              loading={loading}
            />
          </div>

          {loading || !d ? (
            <Skeleton className="h-72" />
          ) : (
            <>
              <div className="grid gap-6 xl:grid-cols-2">
                <ChartPanel
                  title="Requests per day"
                  definition="By the IST date the request was created."
                  legend={
                    <Legend
                      items={[
                        { label: 'Requests', color: 'var(--chart-1)' },
                        { label: 'Approved', color: 'var(--chart-2)' },
                      ]}
                    />
                  }
                  table={{
                    columns: ['Date', 'Requests', 'Approved'],
                    rows: d.trend.map((t) => [t.date, t.requests, t.approved]),
                  }}
                >
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={d.trend} margin={{ left: -16, right: 12, top: 8 }}>
                        <CartesianGrid vertical={false} stroke={GRID_STROKE} />
                        <XAxis dataKey="date" tickFormatter={short} {...AXIS} minTickGap={20} />
                        <YAxis allowDecimals={false} {...AXIS} />
                        <Tooltip
                          contentStyle={TOOLTIP_STYLE}
                          labelFormatter={(v) => fmtDate(`${String(v)}T06:30:00Z`)}
                        />
                        <Line
                          isAnimationActive={ANIMATE}
                          type="monotone"
                          dataKey="requests"
                          name="Requests"
                          stroke="var(--chart-1)"
                          strokeWidth={2}
                          dot={false}
                          activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
                        />
                        <Line
                          isAnimationActive={ANIMATE}
                          type="monotone"
                          dataKey="approved"
                          name="Approved"
                          stroke="var(--chart-2)"
                          strokeWidth={2}
                          dot={false}
                          activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </ChartPanel>
                <ChartPanel
                  title="Peak hours"
                  definition="Booked 30-minute slots by IST hour of day (approved and completed)."
                  table={{
                    columns: ['Hour', 'Booked slots'],
                    rows: peak.map((p) => [`${String(p.hour).padStart(2, '0')}:00`, p.bookedSlots]),
                  }}
                >
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={peak}
                        margin={{ left: -16, right: 12, top: 8 }}
                        barCategoryGap={2}
                      >
                        <CartesianGrid vertical={false} stroke={GRID_STROKE} />
                        <XAxis dataKey="hour" tickFormatter={(h: number) => `${h}`} {...AXIS} />
                        <YAxis allowDecimals={false} {...AXIS} />
                        <Tooltip
                          cursor={CURSOR}
                          contentStyle={TOOLTIP_STYLE}
                          labelFormatter={(h) =>
                            `${String(h).padStart(2, '0')}:00–${String(Number(h) + 1).padStart(2, '0')}:00 IST`
                          }
                        />
                        <Bar
                          isAnimationActive={ANIMATE}
                          dataKey="bookedSlots"
                          name="Booked slots"
                          fill="var(--chart-1)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </ChartPanel>
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <ChartPanel
                  title="Most-used rooms"
                  definition="Top 10 by utilisation: booked hours ÷ open hours in the range."
                  table={{
                    columns: ['Room', 'Booked h', 'Open h', 'Utilisation'],
                    rows: [...d.utilizationByResource]
                      .sort((a, b) => b.utilization - a.utilization)
                      .map((u) => [
                        u.code,
                        u.bookedHours,
                        u.availableHours,
                        fmtPct(u.utilization, 1),
                      ]),
                  }}
                >
                  <div style={{ height: Math.max(160, util.length * 30) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={util}
                        layout="vertical"
                        margin={{ left: 8, right: 48, top: 4 }}
                        barCategoryGap={4}
                      >
                        <XAxis type="number" hide domain={[0, 'dataMax']} />
                        <YAxis type="category" dataKey="code" width={84} {...AXIS} />
                        <Tooltip
                          cursor={CURSOR}
                          contentStyle={TOOLTIP_STYLE}
                          formatter={(v) => fmtPct(Number(v), 1)}
                        />
                        <Bar
                          isAnimationActive={ANIMATE}
                          dataKey="utilization"
                          name="Utilisation"
                          fill="var(--chart-1)"
                          radius={[0, 4, 4, 0]}
                        >
                          <LabelList
                            dataKey="utilization"
                            position="right"
                            formatter={(v: unknown) => fmtPct(Number(v), 1)}
                            style={{ fontSize: 11, fill: 'var(--foreground)' }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </ChartPanel>
                <ChartPanel
                  title="Usage by department"
                  definition="Booked hours of approved and completed bookings."
                  table={{
                    columns: ['Department', 'Bookings', 'Booked h'],
                    rows: d.departmentUsage.map((x) => [x.name, x.bookings, x.bookedHours]),
                  }}
                >
                  <div style={{ height: Math.max(160, depts.length * 30) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={depts}
                        layout="vertical"
                        margin={{ left: 8, right: 48, top: 4 }}
                        barCategoryGap={4}
                      >
                        <XAxis type="number" hide />
                        <YAxis type="category" dataKey="code" width={64} {...AXIS} />
                        <Tooltip
                          cursor={CURSOR}
                          contentStyle={TOOLTIP_STYLE}
                          labelFormatter={(c) => depts.find((x) => x.code === c)?.name ?? String(c)}
                        />
                        <Bar
                          isAnimationActive={ANIMATE}
                          dataKey="bookedHours"
                          name="Booked hours"
                          fill="var(--chart-1)"
                          radius={[0, 4, 4, 0]}
                        >
                          <LabelList
                            dataKey="bookedHours"
                            position="right"
                            style={{ fontSize: 11, fill: 'var(--foreground)' }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </ChartPanel>
              </div>

              <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
                <section className="rounded-lg border bg-card">
                  <h2 className="border-b px-4 py-3 text-sm font-semibold">
                    Requests by current status
                  </h2>
                  <table className="w-full text-sm">
                    <tbody className="tabular">
                      {d.statusBreakdown.map((s) => (
                        <tr key={s.status} className="border-b last:border-0">
                          <td className="px-4 py-2">{STATUS_LABEL(s.status)}</td>
                          <td className="px-4 py-2 text-right font-medium">{s.count}</td>
                          <td className="w-24 px-4 py-2 text-right text-muted-foreground">
                            {d.totals.requests ? fmtPct(s.count / d.totals.requests) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
                <section className="rounded-lg border bg-card">
                  <h2 className="border-b px-4 py-3 text-sm font-semibold">
                    Busiest rooms by bookings
                  </h2>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="px-4 py-2 font-medium">Room</th>
                        <th className="px-4 py-2 text-right font-medium">Bookings</th>
                        <th className="px-4 py-2 text-right font-medium">Booked hours</th>
                      </tr>
                    </thead>
                    <tbody className="tabular">
                      {d.topResources.map((r) => (
                        <tr key={r.resourceId} className="border-b last:border-0">
                          <td className="px-4 py-2">
                            <span className="font-medium">{r.code}</span>{' '}
                            <span className="text-muted-foreground">· {r.name}</span>
                          </td>
                          <td className="px-4 py-2 text-right">{r.bookings}</td>
                          <td className="px-4 py-2 text-right">{r.bookedHours}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </div>
            </>
          )}
          <ForecastPanel />
        </div>
      )}
    </>
  );
}
