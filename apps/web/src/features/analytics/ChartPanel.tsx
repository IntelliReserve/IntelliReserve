import { Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export const AXIS = {
  tickLine: false,
  axisLine: false,
  fontSize: 11,
  stroke: 'var(--muted-foreground)',
} as const;
export const GRID_STROKE = 'var(--border)';
export const TOOLTIP_STYLE = {
  borderRadius: 8,
  border: '1px solid var(--border)',
  fontSize: 12,
  boxShadow: '0 4px 16px rgb(0 0 0 / 0.06)',
};
export const CURSOR = { fill: 'var(--muted)', opacity: 0.6 };

export function Legend({
  items,
}: {
  items: Array<{ label: string; color: string; dashed?: boolean }>;
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span
            className="inline-block h-0.5 w-4 rounded"
            style={{
              background: i.dashed
                ? `repeating-linear-gradient(90deg, ${i.color} 0 4px, transparent 4px 7px)`
                : i.color,
            }}
            aria-hidden
          />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Chart card with a title, a definition line and a data-table view so values never
 * depend on colour or on hovering.
 */
export function ChartPanel({
  title,
  definition,
  legend,
  table,
  children,
  className,
}: {
  title: string;
  definition?: ReactNode;
  legend?: ReactNode;
  table: { columns: string[]; rows: Array<Array<string | number>> };
  children: ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={`min-w-0 rounded-lg border bg-card ${className ?? ''}`}>
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {definition && <p className="mt-0.5 text-xs text-muted-foreground">{definition}</p>}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
        >
          <Table2 className="size-3.5" /> {showTable ? 'Chart' : 'Table'}
        </Button>
      </div>
      {legend && !showTable && <div className="px-4 pt-2">{legend}</div>}
      <div className="p-2 pb-3">
        {showTable ? (
          <div className="max-h-72 overflow-auto px-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  {table.columns.map((c) => (
                    <th key={c} className="py-2 pr-3 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular">
                {table.rows.map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {r.map((v, j) => (
                      <td key={j} className="py-1.5 pr-3">
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

/** Chart entry animations are skipped for users who prefer reduced motion. */
export const ANIMATE =
  typeof window === 'undefined' || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
