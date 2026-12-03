import type { Role } from '@intellireserve/shared';
import { NavLink } from 'react-router';
import { navFor } from '@/app/navigation';
import { useDashboard, useUnreadCount } from '@/hooks/use-badges';
import { cn } from '@/lib/utils';

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div className="flex size-8 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
        <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
          <path
            d="M9 9h4v14H9zM15 9h5.5a4.5 4.5 0 0 1 1.6 8.7L25 23h-4.4l-2.5-5H19v5h-4zm4 3.4v2.8h1.4a1.4 1.4 0 0 0 0-2.8z"
            fill="currentColor"
          />
        </svg>
      </div>
      <div className="leading-tight">
        <p className="text-sm font-semibold tracking-tight text-white">IntelliReserve</p>
        <p className="text-[11px] text-sidebar-muted">Campus resources</p>
      </div>
    </div>
  );
}

export function SidebarNav({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  const unread = useUnreadCount();
  const dashboard = useDashboard();
  const counts = dashboard.data?.role === 'ADMIN' ? dashboard.data.counts : undefined;
  const badgeValue = (badge?: string) =>
    badge === 'notifications'
      ? unread.data
      : badge === 'pending'
        ? counts?.pending
        : badge === 'conflicts'
          ? counts
            ? (counts.overrides ?? 0) + (counts.displaced ?? 0)
            : undefined
          : undefined;

  return (
    <nav aria-label="Main" className="flex flex-col gap-6">
      {navFor(role).map((group) => (
        <div key={group.label}>
          <p className="mb-1.5 px-3 text-[11px] font-medium tracking-wider text-sidebar-muted uppercase">
            {group.label}
          </p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const value = badgeValue(item.badge);
              return (
                <li key={`${item.to}-${item.label}`}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/40',
                        isActive
                          ? 'bg-sidebar-accent text-white'
                          : 'text-sidebar-foreground hover:bg-white/5 hover:text-white',
                      )
                    }
                  >
                    <item.icon className="size-4 shrink-0 opacity-80" aria-hidden />
                    <span className="flex-1">{item.label}</span>
                    {value ? (
                      <span
                        className="tabular rounded-full bg-white/12 px-1.5 py-px text-[11px] font-medium text-white"
                        aria-label={`${value} items`}
                      >
                        {value > 99 ? '99+' : value}
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
