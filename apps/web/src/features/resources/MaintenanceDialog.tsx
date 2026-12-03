import { addDays, todayIst, type MaintenanceDto, type ResourceDto } from '@intellireserve/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormField } from '@/components/FormField';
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
import { api, ApiError, errorMessage } from '@/lib/api';
import { fmtRange } from '@/lib/format';

interface Conflict {
  id: string;
  reference: string;
  title: string;
  start: string;
  end: string;
  status: string;
}

export function MaintenanceDialog({
  resource,
  open,
  onOpenChange,
}: {
  resource: ResourceDto;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const tomorrow = addDays(todayIst(), 1);
  const [form, setForm] = useState({
    startDate: tomorrow,
    startTime: '08:00',
    endDate: tomorrow,
    endTime: '12:00',
    reason: '',
  });
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);

  const reset = () => {
    setConflicts(null);
    setForm({
      startDate: tomorrow,
      startTime: '08:00',
      endDate: tomorrow,
      endTime: '12:00',
      reason: '',
    });
  };

  const create = useMutation({
    mutationFn: (displaceConflicts: boolean) =>
      fetchCreate({ ...form, resourceId: resource.id, displaceConflicts }),
    onSuccess: ({ displaced }) => {
      toast.success(
        displaced
          ? `Maintenance scheduled · ${displaced} booking(s) displaced and their owners notified`
          : 'Maintenance scheduled',
      );
      void qc.invalidateQueries();
      reset();
      onOpenChange(false);
    },
    onError: (err) => {
      if (
        err instanceof ApiError &&
        err.code === 'SLOT_CONFLICT' &&
        err.details &&
        typeof err.details === 'object' &&
        'bookings' in err.details
      ) {
        setConflicts((err.details as { bookings: Conflict[] }).bookings);
        return;
      }
      toast.error(errorMessage(err));
    },
  });

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setConflicts(null);
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Schedule maintenance · {resource.code}</DialogTitle>
          <DialogDescription>
            Maintenance blocks the room and cannot be overridden by any booking priority.
          </DialogDescription>
        </DialogHeader>
        <form
          id="maint-form"
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(false);
          }}
        >
          <FormField label="Start date" required>
            <Input
              type="date"
              value={form.startDate}
              min={todayIst()}
              onChange={set('startDate')}
            />
          </FormField>
          <FormField label="Start time" required>
            <Input type="time" step={1800} value={form.startTime} onChange={set('startTime')} />
          </FormField>
          <FormField label="End date" required>
            <Input
              type="date"
              value={form.endDate}
              min={form.startDate}
              onChange={set('endDate')}
            />
          </FormField>
          <FormField label="End time" required>
            <Input type="time" step={1800} value={form.endTime} onChange={set('endTime')} />
          </FormField>
          <FormField
            label="Reason"
            required
            className="col-span-2"
            hint="Shown to anyone whose booking is displaced."
          >
            <Textarea rows={2} value={form.reason} onChange={set('reason')} />
          </FormField>
        </form>
        {conflicts && (
          <div
            role="alert"
            className="rounded-md border border-orange-300 bg-orange-50 p-3 text-sm"
          >
            <p className="flex items-center gap-2 font-medium text-orange-900">
              <AlertTriangle className="size-4" aria-hidden /> {conflicts.length} booking(s) overlap
              this window
            </p>
            <ul className="mt-2 space-y-1 text-orange-900/90">
              {conflicts.map((c) => (
                <li key={c.id}>
                  <span className="font-mono text-xs">{c.reference}</span> · {c.title} ·{' '}
                  {fmtRange(c.start, c.end)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-orange-900/80">
              Continuing will mark them Displaced, release their slots and send each owner ranked
              alternatives. Nothing is cancelled silently.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {conflicts ? (
            <Button
              variant="destructive"
              disabled={create.isPending}
              onClick={() => create.mutate(true)}
            >
              {create.isPending ? 'Scheduling…' : `Displace ${conflicts.length} and schedule`}
            </Button>
          ) : (
            <Button type="submit" form="maint-form" disabled={create.isPending}>
              {create.isPending ? 'Checking…' : 'Schedule maintenance'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

async function fetchCreate(
  body: Record<string, unknown>,
): Promise<{ block: MaintenanceDto; displaced: number }> {
  const res = await api.sendEnvelope<MaintenanceDto, { displaced: number }>(
    'POST',
    '/api/maintenance',
    body,
  );
  return { block: res.data, displaced: res.meta?.displaced ?? 0 };
}
