import { Bell, LogOut, Menu, Settings as SettingsIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useCurrentUser, useAuth } from '@/auth/AuthProvider';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useUnreadCount } from '@/hooks/use-badges';
import { Logo, SidebarNav } from './Sidebar';

const ROLE_LABEL = {
  ADMIN: 'Administrator',
  COORDINATOR: 'Student coordinator',
  FACULTY: 'Faculty',
} as const;

function initials(name: string) {
  return name
    .replace(/^Dr\.?\s+/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

export function AppShell() {
  const user = useCurrentUser();
  const { logout, demoReadOnly } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const unread = useUnreadCount();

  const signOut = async () => {
    await logout();
    navigate('/login', { replace: true });
    toast.success('Signed out');
  };

  return (
    <div className="min-h-dvh lg:flex">
      <a
        href="#main"
        className="sr-only z-50 rounded bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="hidden w-64 shrink-0 bg-sidebar lg:block">
        <aside className="sticky top-0 flex h-dvh flex-col px-3 py-5">
          <Logo className="px-2" />
          <div className="mt-8 flex-1 overflow-y-auto">
            <SidebarNav role={user.role} />
          </div>
          <div className="mt-4 rounded-lg border border-sidebar-border bg-white/[0.03] p-3 text-xs text-sidebar-muted">
            <p className="font-medium text-sidebar-foreground">{ROLE_LABEL[user.role]}</p>
            <p className="truncate">{user.department?.name ?? 'No department'}</p>
          </div>
        </aside>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          className="w-72 border-none bg-sidebar p-4 text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation</SheetDescription>
          <Logo className="px-2 pt-1" />
          <div className="mt-8">
            <SidebarNav role={user.role} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="size-5" />
          </Button>
          <div className="flex-1">
            {demoReadOnly && (
              <span className="rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-600/20">
                Read-only public demo · changes are disabled
              </span>
            )}
          </div>
          <Button variant="ghost" size="icon" asChild className="relative">
            <Link
              to="/notifications"
              aria-label={`Notifications${unread.data ? `, ${unread.data} unread` : ''}`}
            >
              <Bell className="size-[18px]" />
              {unread.data ? (
                <span className="absolute top-2 right-2 size-2 rounded-full bg-primary ring-2 ring-background" />
              ) : null}
            </Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="flex items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Account menu"
              >
                <Avatar className="size-8">
                  <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                    {initials(user.name)}
                  </AvatarFallback>
                </Avatar>
                <span className="hidden text-left text-sm leading-tight sm:block">
                  <span className="block font-medium">{user.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {ROLE_LABEL[user.role]}
                  </span>
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-normal">
                <p className="text-sm font-medium">{user.name}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate('/settings')}>
                <SettingsIcon className="size-4" /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={signOut}>
                <LogOut className="size-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
