/** Shared Recharts styling: recessive axes and grid, one tooltip style. */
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

/** Chart entry animations are skipped for users who prefer reduced motion. */
export const ANIMATE =
  typeof window === 'undefined' || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
