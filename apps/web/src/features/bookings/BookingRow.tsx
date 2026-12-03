import type { BookingDto } from '@intellireserve/shared';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge';
import { fmtRange } from '@/lib/format';

/** Compact list item for dashboards and side panels. */
export function BookingRow({
  booking,
  showRequester,
}: {
  booking: BookingDto;
  showRequester?: boolean;
}) {
  const content = (
    <>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium">{booking.title}</p>
          {booking.priority !== 'NORMAL' && <PriorityBadge priority={booking.priority} />}
          {booking.isOverrideRequest && booking.status === 'PENDING' && (
            <span className="rounded bg-primary/8 px-1.5 py-0.5 text-[11px] font-medium text-primary">
              Override request
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {booking.resource.code} · {fmtRange(booking.start, booking.end)}
          {showRequester && !booking.restricted
            ? ` · ${booking.department?.code ?? booking.requestedBy.name}`
            : ''}
        </p>
      </div>
      <StatusBadge status={booking.status} />
      {!booking.restricted && <ChevronRight className="size-4 text-muted-foreground" aria-hidden />}
    </>
  );
  if (booking.restricted) return <div className="flex items-center gap-3 px-4 py-3">{content}</div>;
  return (
    <Link
      to={`/bookings/${booking.id}`}
      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      {content}
    </Link>
  );
}
