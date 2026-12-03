import type { Role } from '@intellireserve/shared';
import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { FullPageSpinner } from '@/components/FullPageSpinner';
import { useAuth } from './AuthProvider';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, isLoading, signedOut } = useAuth();
  const location = useLocation();
  if (isLoading) return <FullPageSpinner />;
  if (!user)
    return (
      <Navigate
        to="/login"
        replace
        state={signedOut ? null : { from: location.pathname + location.search }}
      />
    );
  return <>{children}</>;
}

/**
 * Hides screens a role cannot use. This is a usability measure only — every
 * operation is authorised again by the API.
 */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { hasRole } = useAuth();
  if (!hasRole(...roles)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="You don't have access to this page"
        description="This area is limited to other roles. If you think this is a mistake, contact a campus administrator."
      />
    );
  }
  return <>{children}</>;
}
