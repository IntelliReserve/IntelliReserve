import type { DashboardSummaryDto } from '@intellireserve/shared';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthProvider';
import { api } from '@/lib/api';

export function useUnreadCount() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => api.get<{ count: number }>('/api/notifications/unread-count'),
    enabled: Boolean(user),
    refetchInterval: 60_000,
    select: (d) => d.count,
  });
}

export function useDashboard() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get<DashboardSummaryDto>('/api/dashboard'),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });
}
