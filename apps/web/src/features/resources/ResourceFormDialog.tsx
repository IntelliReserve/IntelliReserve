import { zodResolver } from '@hookform/resolvers/zod';
import {
  FACILITIES,
  RESOURCE_TYPES,
  resourceSchema,
  type ResourceDto,
} from '@intellireserve/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormField } from '@/components/FormField';
import { NativeSelect } from '@/components/NativeSelect';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useBuildings } from '@/hooks/use-catalog';
import { api, ApiError, errorMessage } from '@/lib/api';
import { DAY_SHORT, facilityLabel, typeLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

type FormIn = z.input<typeof resourceSchema>;
type FormOut = z.output<typeof resourceSchema>;

const EMPTY: FormIn = {
  code: '',
  name: '',
  type: 'CLASSROOM',
  buildingId: '',
  wing: '',
  floor: 0,
  capacity: 40,
  facilities: [],
  accessibility: { wheelchairAccessible: true, hearingLoop: false, notes: '' },
  operatingHours: { open: '08:00', close: '20:00', days: [1, 2, 3, 4, 5, 6] },
  description: '',
};

function toForm(r: ResourceDto): FormIn {
  return {
    code: r.code,
    name: r.name,
    type: r.type,
    buildingId: r.building.id,
    wing: r.wing,
    floor: r.floor,
    capacity: r.capacity,
    facilities: r.facilities,
    accessibility: r.accessibility,
    operatingHours: r.operatingHours,
    description: r.description,
  };
}

export function ResourceFormDialog({
  open,
  onOpenChange,
  resource,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  resource?: ResourceDto;
}) {
  const buildings = useBuildings();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(resourceSchema),
    defaultValues: resource ? toForm(resource) : EMPTY,
  });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) form.reset(resource ? toForm(resource) : EMPTY);
  }, [open, resource, form]);

  const buildingId = useWatch({ control: form.control, name: 'buildingId' });
  const building = buildings.data?.find((b) => b.id === buildingId);

  const save = useMutation({
    mutationFn: (values: FormOut) =>
      resource
        ? api.send<ResourceDto>('PUT', `/api/resources/${resource.id}`, values)
        : api.send<ResourceDto>('POST', '/api/resources', values),
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['resources'] });
      void qc.invalidateQueries({ queryKey: ['resource', saved.id] });
      toast.success(resource ? 'Resource updated' : 'Resource created');
      onOpenChange(false);
      if (!resource) navigate(`/resources/${saved.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [path, messages] of Object.entries(err.fieldErrors))
          form.setError(path as never, { message: messages[0] });
      }
      toast.error(errorMessage(err));
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{resource ? `Edit ${resource.code}` : 'Add a resource'}</DialogTitle>
          <DialogDescription>
            Placement (building, wing, floor) is used by reallocation ranking, so keep it accurate.
          </DialogDescription>
        </DialogHeader>
        <form
          id="resource-form"
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
          className="grid gap-4 sm:grid-cols-2"
          noValidate
        >
          <FormField label="Code" required error={errors.code?.message} hint="Unique, e.g. AB1-201">
            <Input {...form.register('code')} className="font-mono uppercase" />
          </FormField>
          <FormField label="Name" required error={errors.name?.message}>
            <Input {...form.register('name')} />
          </FormField>
          <FormField label="Type" required error={errors.type?.message}>
            <NativeSelect {...form.register('type')}>
              {RESOURCE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Capacity" required error={errors.capacity?.message}>
            <Input type="number" min={1} {...form.register('capacity', { valueAsNumber: true })} />
          </FormField>
          <FormField label="Building" required error={errors.buildingId?.message}>
            <NativeSelect {...form.register('buildingId')}>
              <option value="">Select a building</option>
              {buildings.data?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Wing" required error={errors.wing?.message}>
              <NativeSelect {...form.register('wing')} disabled={!building}>
                <option value="">—</option>
                {building?.wings.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Floor" required error={errors.floor?.message}>
              <NativeSelect
                {...form.register('floor', { valueAsNumber: true })}
                disabled={!building}
              >
                {Array.from({ length: building?.floors ?? 1 }, (_, i) => (
                  <option key={i} value={i}>
                    {i === 0 ? 'Ground' : i}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Opens" required error={errors.operatingHours?.open?.message}>
              <Input type="time" step={1800} {...form.register('operatingHours.open')} />
            </FormField>
            <FormField
              label="Closes"
              required
              error={errors.operatingHours?.close?.message ?? errors.operatingHours?.root?.message}
            >
              <Input type="time" step={1800} {...form.register('operatingHours.close')} />
            </FormField>
          </div>
          <Controller
            control={form.control}
            name="operatingHours.days"
            render={({ field }) => (
              <fieldset>
                <legend className="text-sm font-medium">Open on</legend>
                <div className="mt-1.5 flex gap-1">
                  {DAY_SHORT.map((d, i) => {
                    const on = field.value.includes(i);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          field.onChange(
                            on ? field.value.filter((x) => x !== i) : [...field.value, i].sort(),
                          )
                        }
                        className={cn(
                          'h-8 w-9 rounded-md text-xs ring-1 ring-inset',
                          on
                            ? 'bg-primary text-primary-foreground ring-primary'
                            : 'ring-border hover:bg-muted',
                        )}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
                {errors.operatingHours?.days && (
                  <p className="mt-1 text-xs text-destructive">
                    {errors.operatingHours.days.message}
                  </p>
                )}
              </fieldset>
            )}
          />
          <Controller
            control={form.control}
            name="facilities"
            render={({ field }) => (
              <fieldset className="sm:col-span-2">
                <legend className="text-sm font-medium">Facilities</legend>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {FACILITIES.map((f) => {
                    const value = field.value ?? [];
                    const on = value.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          field.onChange(on ? value.filter((x) => x !== f) : [...value, f])
                        }
                        className={cn(
                          'rounded-md px-2 py-1 text-xs ring-1 ring-inset',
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
          <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                {...form.register('accessibility.wheelchairAccessible')}
              />{' '}
              Step-free / wheelchair accessible
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                {...form.register('accessibility.hearingLoop')}
              />{' '}
              Hearing loop
            </label>
          </div>
          <FormField
            label="Description"
            className="sm:col-span-2"
            error={errors.description?.message}
          >
            <Textarea rows={2} {...form.register('description')} />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="resource-form" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : resource ? 'Save changes' : 'Create resource'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
