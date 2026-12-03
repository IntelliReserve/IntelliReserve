import { zodResolver } from '@hookform/resolvers/zod';
import {
  allowedPrioritiesFor,
  BOOKING_LIMITS,
  createBookingSchema,
  FACILITIES,
  todayIst,
  type BookingDto,
  type AvailabilityDto,
  type Priority,
  type ResourceDto,
} from '@intellireserve/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info, Users } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { useCurrentUser } from '@/auth/AuthProvider';
import { FormField } from '@/components/FormField';
import { PageHeader } from '@/components/layout/PageHeader';
import { NativeSelect } from '@/components/NativeSelect';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DayTimeline } from '@/features/calendar/DayTimeline';
import { newIdempotencyKey, TIME_OPTIONS } from '@/features/bookings/time-options';
import { useDepartments } from '@/hooks/use-catalog';
import { useDebounced } from '@/hooks/use-debounced';
import { api, ApiError, errorMessage } from '@/lib/api';
import { facilityLabel, fmtRange } from '@/lib/format';
import { cn } from '@/lib/utils';

type FormIn = z.input<typeof createBookingSchema>;
type FormOut = z.output<typeof createBookingSchema>;

interface ConflictInfo {
  code: string;
  message: string;
  conflicts: Array<{ start: string; end: string; status: string; priority: Priority }>;
  maintenance: boolean;
}

const PRIORITY_HELP: Record<Priority, string> = {
  NORMAL: 'Standard request. Cannot displace other bookings.',
  HIGH: 'For time-critical events (placements, exams). Needs a justification; can request an override of NORMAL bookings.',
  CRITICAL: 'Administrators only. Can override NORMAL and HIGH bookings.',
};

export function NewBookingPage() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const departments = useDepartments();
  const idempotencyKey = useRef(newIdempotencyKey());
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  const priorities = allowedPrioritiesFor(user.role);

  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(createBookingSchema),
    defaultValues: {
      resourceId: params.get('resource') ?? '',
      date: params.get('date') ?? todayIst(),
      startTime: params.get('start') ?? '10:00',
      endTime: params.get('end') ?? '11:00',
      title: '',
      purpose: '',
      attendees: 30,
      requiredFacilities: [],
      accessibilityRequired: false,
      priority: 'NORMAL',
      priorityJustification: '',
      overrideRequested: false,
      departmentId: undefined,
    },
  });
  const { errors } = form.formState;
  const values = useWatch({ control: form.control });
  const debounced = useDebounced(values, 350);

  const resources = useQuery({
    queryKey: ['resources', 'bookable'],
    queryFn: () => api.page<ResourceDto>('/api/resources', { status: 'ACTIVE', pageSize: 100 }),
    staleTime: 5 * 60_000,
  });
  const selected = resources.data?.data.find((r) => r.id === values.resourceId);

  const windowValid = Boolean(
    debounced.date &&
    debounced.startTime &&
    debounced.endTime &&
    debounced.startTime < debounced.endTime,
  );
  const available = useQuery({
    queryKey: [
      'resources',
      'available',
      debounced.date,
      debounced.startTime,
      debounced.endTime,
      debounced.attendees,
      debounced.requiredFacilities,
      debounced.accessibilityRequired,
    ],
    queryFn: () =>
      api.page<ResourceDto>('/api/resources', {
        availableDate: debounced.date,
        availableStart: debounced.startTime,
        availableEnd: debounced.endTime,
        minCapacity: Number(debounced.attendees) || undefined,
        facilities: debounced.requiredFacilities as string[] | undefined,
        accessible: debounced.accessibilityRequired || undefined,
        pageSize: 8,
      }),
    enabled: windowValid,
  });

  const daySchedule = useQuery({
    queryKey: ['availability', 'one', values.resourceId, values.date],
    queryFn: () =>
      api.get<AvailabilityDto>('/api/availability', {
        date: values.date!,
        days: 1,
        resourceId: values.resourceId!,
      }),
    enabled: Boolean(values.resourceId && values.date),
  });

  // Client-side preview of the server's hard checks, so problems show before submitting.
  const fitWarnings = useMemo(() => {
    if (!selected) return [];
    const w: string[] = [];
    const attendees = Number(values.attendees);
    if (attendees > selected.capacity)
      w.push(`${selected.code} seats ${selected.capacity}; you expect ${attendees}.`);
    const missing = (values.requiredFacilities ?? []).filter(
      (f) => f && !selected.facilities.includes(f),
    );
    if (missing.length) w.push(`Missing: ${missing.map((f) => facilityLabel(f!)).join(', ')}.`);
    if (values.accessibilityRequired && !selected.accessibility.wheelchairAccessible)
      w.push('This room is not step-free.');
    if (
      values.startTime &&
      values.endTime &&
      (values.startTime < selected.operatingHours.open ||
        values.endTime > selected.operatingHours.close)
    ) {
      w.push(`Open ${selected.operatingHours.open}–${selected.operatingHours.close}.`);
    }
    return w;
  }, [selected, values]);

  const submit = useMutation({
    mutationFn: (body: FormOut) =>
      api.send<BookingDto>('POST', '/api/bookings', body, {
        'Idempotency-Key': idempotencyKey.current,
      }),
    onSuccess: (booking) => {
      idempotencyKey.current = newIdempotencyKey();
      toast.success(
        booking.isOverrideRequest
          ? 'Override request sent to administrators'
          : 'Booking requested — the slot is held while it awaits approval',
      );
      navigate(`/bookings/${booking.id}`);
    },
    onError: (err) => {
      // A rejected request never created anything, so a fresh key is safe for the next attempt.
      idempotencyKey.current = newIdempotencyKey();
      if (err instanceof ApiError) {
        if (err.code === 'SLOT_CONFLICT' || err.code === 'OVERRIDE_NOT_ALLOWED') {
          const d = (err.details ?? {}) as {
            conflicts?: ConflictInfo['conflicts'];
            maintenance?: boolean;
          };
          setConflict({
            code: err.code,
            message: err.message,
            conflicts: d.conflicts ?? [],
            maintenance: Boolean(d.maintenance),
          });
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        for (const [path, messages] of Object.entries(err.fieldErrors))
          form.setError(path as never, { message: messages[0] });
      }
      toast.error(errorMessage(err));
    },
  });

  const onSubmit = form.handleSubmit((v) => {
    setConflict(null);
    submit.mutate(v);
  });

  const canRequestOverride =
    values.priority !== 'NORMAL' && conflict?.code === 'SLOT_CONFLICT' && !conflict.maintenance;

  return (
    <>
      <PageHeader
        title="New booking"
        description="Requests hold their time slots immediately, so nobody else can take them while an administrator reviews yours."
      />

      {conflict && (
        <div role="alert" className="mb-6 rounded-lg border border-orange-300 bg-orange-50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-orange-900">
            <AlertTriangle className="size-4" aria-hidden /> {conflict.message}
          </p>
          {conflict.conflicts.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-sm text-orange-900/90">
              {conflict.conflicts.map((c, i) => (
                <li key={i}>
                  {fmtRange(c.start, c.end)} · {c.status.toLowerCase()} · {c.priority.toLowerCase()}{' '}
                  priority
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm text-orange-900/80">
            Pick one of the available rooms below, change the time
            {canRequestOverride
              ? ', or ask an administrator to override the existing booking. The other organiser is never cancelled silently — they get ranked alternatives.'
              : '.'}
          </p>
          {canRequestOverride && (
            <Button
              className="mt-3"
              size="sm"
              disabled={submit.isPending}
              onClick={() => {
                form.setValue('overrideRequested', true);
                void onSubmit();
              }}
            >
              Request priority override
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          <section className="rounded-lg border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold">When and where</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Date" required error={errors.date?.message}>
                <Input
                  type="date"
                  min={todayIst()}
                  {...form.register('date', { onChange: () => setConflict(null) })}
                />
              </FormField>
              <FormField label="Start" required error={errors.startTime?.message}>
                <NativeSelect
                  {...form.register('startTime', { onChange: () => setConflict(null) })}
                >
                  {TIME_OPTIONS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField
                label="End"
                required
                error={errors.endTime?.message}
                hint={`Up to ${BOOKING_LIMITS.maxDurationMinutes / 60} hours`}
              >
                <NativeSelect {...form.register('endTime', { onChange: () => setConflict(null) })}>
                  {TIME_OPTIONS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField
                label="Room"
                required
                className="sm:col-span-3"
                error={errors.resourceId?.message}
              >
                <NativeSelect
                  {...form.register('resourceId', { onChange: () => setConflict(null) })}
                >
                  <option value="">Select a room</option>
                  {resources.data?.data.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} · {r.name} · {r.capacity} seats
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
            {fitWarnings.length > 0 && (
              <ul
                className="mt-3 space-y-1 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900"
                aria-live="polite"
              >
                {fitWarnings.map((w) => (
                  <li key={w} className="flex gap-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {w}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold">Event</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Title"
                required
                className="sm:col-span-2"
                error={errors.title?.message}
              >
                <Input placeholder="e.g. Pre-placement talk" {...form.register('title')} />
              </FormField>
              <FormField
                label="Purpose"
                required
                className="sm:col-span-2"
                error={errors.purpose?.message}
                hint="Shown to the approving administrator."
              >
                <Textarea rows={3} {...form.register('purpose')} />
              </FormField>
              <FormField label="Expected attendees" required error={errors.attendees?.message}>
                <Input
                  type="number"
                  min={1}
                  {...form.register('attendees', { valueAsNumber: true })}
                />
              </FormField>
              {user.role === 'ADMIN' ? (
                <FormField label="On behalf of department" error={errors.departmentId?.message}>
                  <NativeSelect
                    {...form.register('departmentId', {
                      setValueAs: (v: string) => v || undefined,
                    })}
                  >
                    <option value="">None (administration)</option>
                    {departments.data?.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              ) : (
                <FormField label="Department" hint="Bookings are filed under your department.">
                  <Input value={user.department?.name ?? '—'} disabled readOnly />
                </FormField>
              )}
              <Controller
                control={form.control}
                name="requiredFacilities"
                render={({ field }) => (
                  <fieldset className="sm:col-span-2">
                    <legend className="text-sm font-medium">Required facilities</legend>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {FACILITIES.map((f) => {
                        const list = field.value ?? [];
                        const on = list.includes(f);
                        return (
                          <button
                            key={f}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              field.onChange(on ? list.filter((x) => x !== f) : [...list, f])
                            }
                            className={cn(
                              'rounded-md px-2 py-1 text-xs ring-1 ring-inset transition-colors',
                              on
                                ? 'bg-primary text-primary-foreground ring-primary'
                                : 'ring-border hover:bg-muted',
                            )}
                          >
                            {facilityLabel(f)}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
              />
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  {...form.register('accessibilityRequired')}
                />{' '}
                Step-free access required
              </label>
            </div>
          </section>

          <section className="rounded-lg border bg-card p-5">
            <h2 className="mb-1 text-sm font-semibold">Priority</h2>
            <p className="mb-4 text-xs text-muted-foreground">
              Priority only matters when rooms are contested. Misuse is visible in the audit log.
            </p>
            <Controller
              control={form.control}
              name="priority"
              render={({ field }) => (
                <div role="radiogroup" aria-label="Priority" className="grid gap-2 sm:grid-cols-3">
                  {priorities.map((p) => (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={field.value === p}
                      onClick={() => field.onChange(p)}
                      className={cn(
                        'rounded-lg border p-3 text-left transition-colors',
                        field.value === p
                          ? 'border-primary bg-primary/5 ring-1 ring-primary'
                          : 'hover:bg-muted/50',
                      )}
                    >
                      <p className="text-sm font-medium">
                        {p.charAt(0) + p.slice(1).toLowerCase()}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{PRIORITY_HELP[p]}</p>
                    </button>
                  ))}
                </div>
              )}
            />
            {values.priority !== 'NORMAL' && (
              <FormField
                label="Justification"
                required
                className="mt-4"
                error={errors.priorityJustification?.message}
                hint={`At least ${BOOKING_LIMITS.minJustificationLength} characters. Visible to administrators.`}
              >
                <Textarea rows={2} {...form.register('priorityJustification')} />
              </FormField>
            )}
          </section>

          <div className="flex justify-end gap-2">
            <Button variant="outline" type="button" asChild>
              <Link to="/bookings">Cancel</Link>
            </Button>
            <Button
              type="submit"
              disabled={submit.isPending}
              onClick={() => form.setValue('overrideRequested', false)}
            >
              {submit.isPending ? 'Submitting…' : 'Submit request'}
            </Button>
          </div>
        </form>

        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <section className="rounded-lg border bg-card" aria-labelledby="free-rooms-title">
            <div className="border-b px-4 py-3">
              <h2 id="free-rooms-title" className="text-sm font-semibold">
                Free for this time
              </h2>
              <p className="text-xs text-muted-foreground">
                Rooms that fit your attendees, facilities and access needs.
              </p>
            </div>
            {!windowValid ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">Choose a valid time window.</p>
            ) : available.isLoading ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">Checking…</p>
            ) : available.data?.data.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">
                No room satisfies every requirement for this window.
              </p>
            ) : (
              <ul className="divide-y">
                {available.data?.data.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        form.setValue('resourceId', r.id, { shouldValidate: true });
                        setConflict(null);
                      }}
                      className={cn(
                        'flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/50',
                        values.resourceId === r.id && 'bg-primary/5',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {r.code}{' '}
                          <span className="font-normal text-muted-foreground">· {r.name}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {r.building.code}, wing {r.wing}, floor {r.floor}
                        </p>
                      </div>
                      <span className="tabular flex items-center gap-1 text-xs text-muted-foreground">
                        <Users className="size-3" aria-hidden />
                        {r.capacity}
                      </span>
                      {values.resourceId === r.id && (
                        <CheckCircle2 className="size-4 text-primary" aria-label="Selected" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {selected && daySchedule.data?.resources[0] && (
            <section>
              <h2 className="mb-2 text-sm font-semibold">{selected.code} on this day</h2>
              <DayTimeline
                date={values.date!}
                resources={daySchedule.data.resources}
                canBook={false}
              />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
