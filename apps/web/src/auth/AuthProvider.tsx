import type { Role, SessionDto, UserDto } from '@intellireserve/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';

interface AuthState {
  user: UserDto | null;
  demoReadOnly: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<UserDto>;
  logout: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);
export const SESSION_KEY = ['session'] as const;

async function fetchSession(): Promise<SessionDto | null> {
  try {
    return await api.get<SessionDto>('/api/auth/session');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: 5 * 60_000 });

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await api.send<SessionDto>('POST', '/api/auth/login', { email, password });
      // Update the session in place (clearing the cache would detach this provider's
      // observer), then drop everything cached for the previous user.
      qc.setQueryData(SESSION_KEY, result);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
      return result.user;
    },
    [qc],
  );

  const logout = useCallback(async () => {
    try {
      await api.send('POST', '/api/auth/logout');
    } finally {
      qc.setQueryData(SESSION_KEY, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
    }
  }, [qc]);

  const value = useMemo<AuthState>(() => {
    const user = session.data?.user ?? null;
    return {
      user,
      demoReadOnly: session.data?.demoReadOnly ?? false,
      isLoading: session.isLoading,
      login,
      logout,
      hasRole: (...roles) => (user ? roles.includes(user.role) : false),
    };
  }, [session.data, session.isLoading, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** For components that only render inside authenticated routes. */
export function useCurrentUser(): UserDto {
  const { user } = useAuth();
  if (!user) throw new Error('No signed-in user');
  return user;
}
