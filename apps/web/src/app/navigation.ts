import type { Role } from '@intellireserve/shared';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileClock,
  GitCompareArrows,
  LayoutDashboard,
  ListChecks,
  PlusCircle,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  badge?: 'pending' | 'conflicts' | 'notifications';
  end?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const ALL: Role[] = ['ADMIN', 'COORDINATOR', 'FACULTY'];

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ALL, end: true },
      { to: '/calendar', label: 'Availability', icon: CalendarDays, roles: ALL },
      { to: '/resources', label: 'Resources', icon: Building2, roles: ALL },
      {
        to: '/bookings/new',
        label: 'New booking',
        icon: PlusCircle,
        roles: ['ADMIN', 'COORDINATOR'],
      },
      {
        to: '/bookings',
        label: 'My bookings',
        icon: ListChecks,
        roles: ['COORDINATOR'],
        end: true,
      },
      {
        to: '/notifications',
        label: 'Notifications',
        icon: Bell,
        roles: ALL,
        badge: 'notifications',
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      {
        to: '/approvals',
        label: 'Approvals',
        icon: ClipboardCheck,
        roles: ['ADMIN'],
        badge: 'pending',
      },
      {
        to: '/conflicts',
        label: 'Conflicts',
        icon: GitCompareArrows,
        roles: ['ADMIN'],
        badge: 'conflicts',
      },
      { to: '/bookings', label: 'All bookings', icon: ListChecks, roles: ['ADMIN'], end: true },
      { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['ADMIN'] },
      { to: '/users', label: 'Users', icon: Users, roles: ['ADMIN'] },
      { to: '/audit', label: 'Audit log', icon: FileClock, roles: ['ADMIN'] },
    ],
  },
  {
    label: 'Account',
    items: [{ to: '/settings', label: 'Settings', icon: Settings, roles: ALL }],
  },
];

export function navFor(role: Role): NavGroup[] {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.roles.includes(role)),
  })).filter((g) => g.items.length > 0);
}
