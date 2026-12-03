import { addDays, todayIst, type AnalyticsOverviewDto } from '@intellireserve/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Legend } from '@/features/analytics/ChartPanel';
import { ANIMATE, AXIS, GRID_STROKE, TOOLTIP_STYLE } from '@/features/analytics/chart-theme';
import { api } from '@/lib/api';
import { fmtDate, fmtPct } from '@/lib/format';
import { Panel } from './Panel';

export function AdminTrend() {
  const to = addDays(todayIst(), -1);
  const from = addDays(to, -27);
  const q = useQuery({
    queryKey: ['analytics', 'overview', from, to],
    queryFn: () => api.get<AnalyticsOverviewDto>('/api/analytics/overview', { from, to }),
  });
  return (
    <Panel
      title="Requests, last 28 days"
      description={
        q.data
          ? `Approval rate ${fmtPct(q.data.approvalRate)} · utilisation ${fmtPct(q.data.overallUtilization, 1)}`
          : undefined
      }
      action={
        <Button variant="ghost" size="sm" asChild>
          <Link to="/analytics">
            Analytics <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      }
    >
      <div className="px-4 pt-3">
        <Legend
          items={[
            { label: 'Requests', color: 'var(--chart-1)' },
            { label: 'Approved', color: 'var(--chart-2)' },
          ]}
        />
      </div>
      <div className="h-52 px-2 pt-2 pb-2">
        {q.isLoading ? (
          <Skeleton className="mx-2 h-full" />
        ) : q.isError ? (
          <ErrorState error={q.error} compact onRetry={() => q.refetch()} />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={q.data!.trend} margin={{ left: -16, right: 12, top: 4 }}>
              <CartesianGrid vertical={false} stroke={GRID_STROKE} />
              <XAxis
                dataKey="date"
                tickFormatter={(d: string) => d.slice(8)}
                {...AXIS}
                minTickGap={16}
              />
              <YAxis allowDecimals={false} {...AXIS} />
              <Tooltip
                labelFormatter={(d) => fmtDate(`${String(d)}T06:30:00Z`)}
                contentStyle={TOOLTIP_STYLE}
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
        )}
      </div>
    </Panel>
  );
}
