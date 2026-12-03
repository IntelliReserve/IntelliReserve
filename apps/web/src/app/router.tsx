import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Outlet } from 'react-router';
import { RequireAuth, RequireRole } from '@/auth/guards';
import { FullPageSpinner } from '@/components/FullPageSpinner';
import { AppShell } from '@/components/layout/AppShell';
import { RouteError } from '@/components/RouteError';
import { BookingDetailPage } from '@/pages/BookingDetailPage';
import { BookingsPage } from '@/pages/BookingsPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

// Admin-only and chart-heavy screens are split out of the main bundle.
const AnalyticsPage = lazy(() =>
  import('@/pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
);
const ApprovalsPage = lazy(() =>
  import('@/pages/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage })),
);
const AuditPage = lazy(() => import('@/pages/AuditPage').then((m) => ({ default: m.AuditPage })));
const CalendarPage = lazy(() =>
  import('@/pages/CalendarPage').then((m) => ({ default: m.CalendarPage })),
);
const ConflictsPage = lazy(() =>
  import('@/pages/ConflictsPage').then((m) => ({ default: m.ConflictsPage })),
);
const NewBookingPage = lazy(() =>
  import('@/pages/NewBookingPage').then((m) => ({ default: m.NewBookingPage })),
);
const NotificationsPage = lazy(() =>
  import('@/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const OverrideReviewPage = lazy(() =>
  import('@/pages/OverrideReviewPage').then((m) => ({ default: m.OverrideReviewPage })),
);
const ReallocationPage = lazy(() =>
  import('@/pages/ReallocationPage').then((m) => ({ default: m.ReallocationPage })),
);
const ResourceDetailPage = lazy(() =>
  import('@/pages/ResourceDetailPage').then((m) => ({ default: m.ResourceDetailPage })),
);
const ResourcesPage = lazy(() =>
  import('@/pages/ResourcesPage').then((m) => ({ default: m.ResourcesPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const UsersPage = lazy(() => import('@/pages/UsersPage').then((m) => ({ default: m.UsersPage })));

const admin = (el: ReactNode) => <RequireRole roles={['ADMIN']}>{el}</RequireRole>;
const booker = (el: ReactNode) => <RequireRole roles={['ADMIN', 'COORDINATOR']}>{el}</RequireRole>;

export const routes = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    errorElement: <RouteError />,
    children: [
      {
        element: (
          <Suspense fallback={<FullPageSpinner />}>
            <Outlet />
          </Suspense>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'calendar', element: <CalendarPage /> },
          { path: 'resources', element: <ResourcesPage /> },
          { path: 'resources/:id', element: <ResourceDetailPage /> },
          { path: 'bookings', element: booker(<BookingsPage />) },
          { path: 'bookings/new', element: booker(<NewBookingPage />) },
          { path: 'bookings/:id', element: <BookingDetailPage /> },
          { path: 'bookings/:id/reallocate', element: booker(<ReallocationPage />) },
          { path: 'approvals', element: admin(<ApprovalsPage />) },
          { path: 'conflicts', element: admin(<ConflictsPage />) },
          { path: 'conflicts/:id', element: admin(<OverrideReviewPage />) },
          { path: 'analytics', element: admin(<AnalyticsPage />) },
          { path: 'users', element: admin(<UsersPage />) },
          { path: 'audit', element: admin(<AuditPage />) },
          { path: 'notifications', element: <NotificationsPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);
