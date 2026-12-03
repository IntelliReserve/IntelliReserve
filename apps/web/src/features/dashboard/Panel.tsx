import type { ReactNode } from 'react';

export function Panel({
  title,
  action,
  children,
  description,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  description?: string;
}) {
  return (
    <section className="min-w-0 rounded-lg border bg-card">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
