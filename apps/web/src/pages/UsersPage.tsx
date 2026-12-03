import { zodResolver } from '@hookform/resolvers/zod';
import { createUserSchema, ROLES, type Role, type UserDto } from '@intellireserve/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, MoreHorizontal, Search, UserPlus, Users as UsersIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { useCurrentUser } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { FormField } from '@/components/FormField';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { Pagination } from '@/components/Pagination';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDepartments } from '@/hooks/use-catalog';
import { useDebounced } from '@/hooks/use-debounced';
import { api, ApiError, errorMessage } from '@/lib/api';
import { fmtRelative } from '@/lib/format';

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Administrator',
  COORDINATOR: 'Coordinator',
  FACULTY: 'Faculty',
};
type CreateIn = z.input<typeof createUserSchema>;
type CreateOut = z.output<typeof createUserSchema>;

function CreateUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const departments = useDepartments();
  const qc = useQueryClient();
  const form = useForm<CreateIn, unknown, CreateOut>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: '', email: '', role: 'COORDINATOR', departmentId: null, password: '' },
  });
  const { errors } = form.formState;
  const create = useMutation({
    mutationFn: (v: CreateOut) => api.send<UserDto>('POST', '/api/users', v),
    onSuccess: (u) => {
      toast.success(`Created ${u.name}`);
      void qc.invalidateQueries({ queryKey: ['users'] });
      form.reset();
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError)
        for (const [p, m] of Object.entries(err.fieldErrors))
          form.setError(p as never, { message: m[0] });
      toast.error(errorMessage(err));
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a user</DialogTitle>
          <DialogDescription>
            Share the initial password privately; the user can change it under Settings.
          </DialogDescription>
        </DialogHeader>
        <form
          id="user-form"
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => create.mutate(v))}
          noValidate
        >
          <FormField label="Full name" required error={errors.name?.message}>
            <Input {...form.register('name')} />
          </FormField>
          <FormField label="Email" required error={errors.email?.message}>
            <Input type="email" {...form.register('email')} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Role" required error={errors.role?.message}>
              <NativeSelect {...form.register('role')}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Department" error={errors.departmentId?.message}>
              <NativeSelect
                {...form.register('departmentId', { setValueAs: (v: string) => v || null })}
              >
                <option value="">None</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <FormField
            label="Initial password"
            required
            error={errors.password?.message}
            hint="At least 10 characters, including a letter and a digit."
          >
            <Input type="password" autoComplete="new-password" {...form.register('password')} />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create user'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UsersPage() {
  const me = useCurrentUser();
  const qc = useQueryClient();
  const departments = useDepartments();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<UserDto | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const list = useQuery({
    queryKey: ['users', q, role, page],
    queryFn: () => api.page<UserDto>('/api/users', { q, role, page, pageSize: 20 }),
    placeholderData: keepPreviousData,
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api.send<UserDto>('PATCH', `/api/users/${id}`, body),
    onSuccess: (u) => {
      toast.success(`Updated ${u.name}. Their existing sessions were signed out.`);
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const reset = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api.send('POST', `/api/users/${id}/reset-password`, { password }),
    onSuccess: () => {
      toast.success('Password reset and sessions revoked');
      setResetting(null);
      setNewPassword('');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <>
      <PageHeader
        title="Users"
        description="Role and department changes take effect immediately: the user's current sessions are revoked."
        actions={
          <Button onClick={() => setCreating(true)}>
            <UserPlus className="size-4" /> Add user
          </Button>
        }
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or email"
            className="pl-8"
            aria-label="Search users"
          />
        </div>
        <NativeSelect
          aria-label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="sm:w-44"
        >
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="rounded-lg border bg-card">
        {list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : list.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : list.data!.data.length === 0 ? (
          <EmptyState icon={UsersIcon} title="No users found" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Last sign-in</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-12 pr-4">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data!.data.map((u) => {
                    const self = u.id === me.id;
                    return (
                      <TableRow key={u.id}>
                        <TableCell className="pl-4">
                          <p className="font-medium">
                            {u.name}{' '}
                            {self && (
                              <span className="text-xs font-normal text-muted-foreground">
                                (you)
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground">{u.email}</p>
                        </TableCell>
                        <TableCell>
                          <NativeSelect
                            aria-label={`Role for ${u.name}`}
                            value={u.role}
                            disabled={self || patch.isPending}
                            onChange={(e) =>
                              patch.mutate({ id: u.id, body: { role: e.target.value } })
                            }
                            className="h-8 w-40"
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABEL[r]}
                              </option>
                            ))}
                          </NativeSelect>
                        </TableCell>
                        <TableCell>
                          <NativeSelect
                            aria-label={`Department for ${u.name}`}
                            value={u.department?.id ?? ''}
                            disabled={patch.isPending}
                            onChange={(e) =>
                              patch.mutate({
                                id: u.id,
                                body: { departmentId: e.target.value || null },
                              })
                            }
                            className="h-8 w-28"
                          >
                            <option value="">—</option>
                            {departments.data?.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.code}
                              </option>
                            ))}
                          </NativeSelect>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {u.lastLoginAt ? fmtRelative(u.lastLoginAt) : 'Never'}
                        </TableCell>
                        <TableCell>
                          <span
                            className={
                              u.isActive
                                ? 'text-sm text-emerald-700'
                                : 'text-sm text-muted-foreground'
                            }
                          >
                            {u.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </TableCell>
                        <TableCell className="pr-4">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Actions for ${u.name}`}
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setResetting(u)}>
                                <KeyRound className="size-4" /> Reset password
                              </DropdownMenuItem>
                              {!self && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    variant={u.isActive ? 'destructive' : 'default'}
                                    onSelect={() =>
                                      patch.mutate({ id: u.id, body: { isActive: !u.isActive } })
                                    }
                                  >
                                    {u.isActive ? 'Deactivate account' : 'Reactivate account'}
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <Pagination meta={list.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
      <CreateUserDialog open={creating} onOpenChange={setCreating} />
      <Dialog open={Boolean(resetting)} onOpenChange={(o) => !o && setResetting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Reset password for {resetting?.name}</DialogTitle>
            <DialogDescription>All of their sessions are signed out.</DialogDescription>
          </DialogHeader>
          <form
            id="reset-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (resetting) reset.mutate({ id: resetting.id, password: newPassword });
            }}
          >
            <FormField
              label="New password"
              hint="At least 10 characters, including a letter and a digit."
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </FormField>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetting(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="reset-form"
              disabled={reset.isPending || newPassword.length < 10}
            >
              Reset password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
