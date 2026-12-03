import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderRoutes, user } from '@/test/utils';
import { LoginPage } from './LoginPage';

afterEach(() => vi.unstubAllGlobals());

const routes = [
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <p>Dashboard</p> },
];

describe('LoginPage', () => {
  it('validates input before calling the API', async () => {
    const { calls } = mockApi(null);
    renderRoutes(routes, '/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.url.pathname === '/api/auth/login')).toBe(false);
  });

  it('shows a generic message for wrong credentials', async () => {
    mockApi(null, (url) =>
      url.pathname === '/api/auth/login'
        ? {
            status: 401,
            body: { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } },
          }
        : undefined,
    );
    renderRoutes(routes, '/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'someone@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That email and password combination is not correct.',
    );
  });

  it('signs in and continues to the dashboard', async () => {
    const { calls } = mockApi(null, (url) =>
      url.pathname === '/api/auth/login'
        ? { body: { data: { user: user(), demoReadOnly: false } } }
        : undefined,
    );
    renderRoutes(routes, '/login');
    await userEvent.click(await screen.findByRole('button', { name: /Club coordinator/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    const login = calls.find((c) => c.url.pathname === '/api/auth/login')!;
    expect(JSON.parse(String(login.init.body))).toEqual({
      email: 'clubs@intellireserve.dev',
      password: 'Demo@12345',
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument(),
    );
  });
});
