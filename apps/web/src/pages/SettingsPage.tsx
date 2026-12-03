import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema } from '@intellireserve/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth, useCurrentUser } from '@/auth/AuthProvider';
import { FormField } from '@/components/FormField';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

const formSchema = changePasswordSchema
  .extend({ confirmPassword: z.string() })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
type FormValues = z.infer<typeof formSchema>;

const ROLE_LABEL = {
  ADMIN: 'Administrator',
  COORDINATOR: 'Student coordinator',
  FACULTY: 'Faculty',
} as const;
const ROLE_SCOPE = {
  ADMIN:
    'Manage the catalogue and users, approve or reject requests, authorise overrides, schedule maintenance, and view analytics and audit logs.',
  COORDINATOR:
    "Search rooms, request bookings for your department, track and cancel your requests, and accept alternatives when an event is displaced. You can see your department's bookings.",
  FACULTY:
    'View schedules and room availability. Booking changes go through a coordinator or administrator.',
};

export function SettingsPage() {
  const user = useCurrentUser();
  const { demoReadOnly } = useAuth();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const { errors } = form.formState;
  const change = useMutation({
    mutationFn: (v: FormValues) =>
      api.send('POST', '/api/auth/change-password', {
        currentPassword: v.currentPassword,
        newPassword: v.newPassword,
      }),
    onSuccess: () => {
      toast.success('Password changed. Other sessions were signed out.');
      form.reset();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'INVALID_CREDENTIALS')
        form.setError('currentPassword', { message: 'Current password is incorrect' });
      else toast.error(errorMessage(err));
    },
  });

  return (
    <>
      <PageHeader title="Settings" description="Your account and security." />
      <div className="grid max-w-4xl gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Profile</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Name</dt>
              <dd>{user.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Role</dt>
              <dd>{ROLE_LABEL[user.role]}</dd>
              <dd className="mt-1 text-xs text-muted-foreground">{ROLE_SCOPE[user.role]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Department</dt>
              <dd>{user.department?.name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Time zone</dt>
              <dd>All times are shown in India Standard Time (UTC+05:30).</dd>
            </div>
            {user.lastLoginAt && (
              <div>
                <dt className="text-xs text-muted-foreground">Previous sign-in</dt>
                <dd>{fmtDateTime(user.lastLoginAt)} IST</dd>
              </div>
            )}
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">
            Name, role and department are managed by an administrator.
          </p>
        </section>
        <section className="rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Change password</h2>
          {demoReadOnly ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Disabled in the read-only public demo.
            </p>
          ) : (
            <form
              className="mt-4 space-y-3"
              onSubmit={form.handleSubmit((v) => change.mutate(v))}
              noValidate
            >
              <FormField label="Current password" error={errors.currentPassword?.message}>
                <Input
                  type="password"
                  autoComplete="current-password"
                  {...form.register('currentPassword')}
                />
              </FormField>
              <FormField
                label="New password"
                error={errors.newPassword?.message}
                hint="At least 10 characters, including a letter and a digit."
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  {...form.register('newPassword')}
                />
              </FormField>
              <FormField label="Confirm new password" error={errors.confirmPassword?.message}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  {...form.register('confirmPassword')}
                />
              </FormField>
              <Button type="submit" disabled={change.isPending}>
                {change.isPending ? 'Saving…' : 'Update password'}
              </Button>
            </form>
          )}
        </section>
      </div>
    </>
  );
}
