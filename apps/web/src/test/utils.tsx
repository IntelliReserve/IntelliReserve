import type { SessionDto, UserDto } from '@intellireserve/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthProvider';
import { TooltipProvider } from '@/components/ui/tooltip';

export const user = (over: Partial<UserDto> = {}): UserDto => ({
  id: 'u1',
  name: 'Arjun Nair',
  email: 'clubs@example.test',
  role: 'COORDINATOR',
  department: { id: 'd1', code: 'SAC', name: 'Student Activities Council' },
  isActive: true,
  isDemo: false,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown } | undefined;

/** Replace fetch with a tiny router. Unmatched requests fail the test loudly. */
export function mockApi(session: SessionDto | null, handler: Handler = () => undefined) {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    calls.push({ url, init });
    const custom = handler(url, init);
    const result =
      custom ??
      (url.pathname === '/api/auth/session'
        ? session
          ? { body: { data: session } }
          : {
              status: 401,
              body: { error: { code: 'UNAUTHENTICATED', message: 'Sign in required' } },
            }
        : url.pathname === '/api/notifications/unread-count'
          ? { body: { data: { count: 0 } } }
          : undefined);
    if (!result) throw new Error(`Unmocked request: ${init.method ?? 'GET'} ${url.pathname}`);
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export function renderRoutes(routes: RouteObject[], initialPath: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  const result = render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...result, router, client };
}

export function renderPage(element: ReactElement, path = '/', pattern = '/') {
  return renderRoutes(
    [
      { path: pattern, element },
      { path: '*', element: <p>Elsewhere</p> },
    ],
    path,
  );
}
