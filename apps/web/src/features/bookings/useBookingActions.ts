import type { BookingDto } from '@intellireserve/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';

/** Approve / reject / cancel with cache invalidation and toasts. */
export function useBookingActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['bookings'] });
    void qc.invalidateQueries({ queryKey: ['booking'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['availability'] });
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  const onError = (err: unknown) => toast.error(errorMessage(err));

  const approve = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      api.send<BookingDto>('POST', `/api/bookings/${id}/approve`, note ? { note } : {}),
    onSuccess: (b) => {
      toast.success(`Approved “${b.title}”`);
      refresh();
    },
    onError,
  });
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.send<BookingDto>('POST', `/api/bookings/${id}/reject`, { reason }),
    onSuccess: (b) => {
      toast.success(`Rejected “${b.title}” — its slots are free again`);
      refresh();
    },
    onError,
  });
  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.send<BookingDto>('POST', `/api/bookings/${id}/cancel`, { reason }),
    onSuccess: (b) => {
      toast.success(`Cancelled “${b.title}”`);
      refresh();
    },
    onError,
  });
  return { approve, reject, cancel, refresh };
}
