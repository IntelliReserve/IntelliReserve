import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema } from '@intellireserve/shared';
import { CalendarCheck2, GitCompareArrows, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { type z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import { FormField } from '@/components/FormField';
import { Logo } from '@/components/layout/Sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, errorMessage } from '@/lib/api';

type LoginForm = z.input<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  {
    label: 'Administrator',
    email: 'admin@intellireserve.dev',
    note: 'Approvals, overrides, analytics',
  },
  {
    label: 'Placement coordinator',
    email: 'placement@intellireserve.dev',
    note: 'Requests high-priority slots',
  },
  {
    label: 'Club coordinator',
    email: 'clubs@intellireserve.dev',
    note: 'Gets displaced, picks an alternative',
  },
  { label: 'Faculty', email: 'faculty@intellireserve.dev', note: 'Read-only schedules' },
];

const HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: 'Conflict-safe by construction',
    text: 'Every 30-minute slot is a unique database key, claimed inside a transaction.',
  },
  {
    icon: GitCompareArrows,
    title: 'Explainable reallocation',
    text: 'Displaced events get ranked alternatives with a visible score breakdown.',
  },
  {
    icon: CalendarCheck2,
    title: 'Auditable decisions',
    text: 'Approvals, overrides and cancellations carry a reason and an immutable log entry.',
  },
];

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);
  const showDemo = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS !== 'false';
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const form = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (user) return <Navigate to={from} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login(values.email, values.password);
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(
        err instanceof ApiError && err.code === 'INVALID_CREDENTIALS'
          ? 'That email and password combination is not correct.'
          : errorMessage(err),
      );
    }
  });

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <Logo className="relative" />
        <div className="relative mt-auto max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight text-white">
            Book campus spaces without double-bookings or guesswork.
          </h2>
          <ul className="mt-10 space-y-6">
            {HIGHLIGHTS.map((h) => (
              <li key={h.title} className="flex gap-4">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/8 ring-1 ring-white/10">
                  <h.icon className="size-4 text-white" aria-hidden />
                </div>
                <div>
                  <p className="text-sm font-medium text-white">{h.title}</p>
                  <p className="mt-0.5 text-sm text-sidebar-muted">{h.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-12 text-xs text-sidebar-muted">
          A student portfolio project. Campus data shown in demos is synthetic.
        </p>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="inline-flex rounded-xl bg-sidebar px-3 py-2">
              <Logo />
            </div>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Use your campus account to continue.</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </div>
            )}
            <FormField label="Email" error={form.formState.errors.email?.message}>
              <Input
                type="email"
                autoComplete="username"
                placeholder="you@college.edu"
                {...form.register('email')}
              />
            </FormField>
            <FormField label="Password" error={form.formState.errors.password?.message}>
              <Input
                type="password"
                autoComplete="current-password"
                {...form.register('password')}
              />
            </FormField>
            <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>

          {showDemo && (
            <div className="mt-10">
              <p className="text-xs font-medium text-muted-foreground">
                Demo accounts · password{' '}
                <span className="font-mono text-foreground">Demo@12345</span>
              </p>
              <ul className="mt-2 divide-y rounded-lg border">
                {DEMO_ACCOUNTS.map((a) => (
                  <li key={a.email}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                      onClick={() => {
                        form.setValue('email', a.email, { shouldValidate: true });
                        form.setValue('password', 'Demo@12345', { shouldValidate: true });
                      }}
                    >
                      <span>
                        <span className="block text-sm font-medium">{a.label}</span>
                        <span className="block text-xs text-muted-foreground">{a.note}</span>
                      </span>
                      <span className="text-xs text-primary">Use</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
