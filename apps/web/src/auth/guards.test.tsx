import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderRoutes, user } from '@/test/utils';
import { RequireAuth, RequireRole } from './guards';

afterEach(() => vi.unstubAllGlobals());

describe('route guards', () => {
  it('sends anonymous visitors to the sign-in page', async () => {
    mockApi(null);
    const { router } = renderRoutes(
      [
        {
          path: '/secret',
          element: (
            <RequireAuth>
              <p>Secret</p>
            </RequireAuth>
          ),
        },
        { path: '/login', element: <p>Login page</p> },
      ],
      '/secret?tab=2',
    );
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(router.state.location.state).toEqual({ from: '/secret?tab=2' });
  });

  it('hides admin screens from other roles', async () => {
    mockApi({ user: user({ role: 'FACULTY' }), demoReadOnly: false });
    renderRoutes(
      [
        {
          path: '/',
          element: (
            <RequireAuth>
              <RequireRole roles={['ADMIN']}>
                <p>Admin only</p>
              </RequireRole>
            </RequireAuth>
          ),
        },
      ],
      '/',
    );
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    expect(screen.queryByText('Admin only')).not.toBeInTheDocument();
  });

  it('renders the page for an allowed role', async () => {
    mockApi({ user: user({ role: 'ADMIN' }), demoReadOnly: false });
    renderRoutes(
      [
        {
          path: '/',
          element: (
            <RequireAuth>
              <RequireRole roles={['ADMIN']}>
                <p>Admin only</p>
              </RequireRole>
            </RequireAuth>
          ),
        },
      ],
      '/',
    );
    expect(await screen.findByText('Admin only')).toBeInTheDocument();
  });
});
