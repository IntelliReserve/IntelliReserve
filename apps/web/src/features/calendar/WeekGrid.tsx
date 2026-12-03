import {
  hhmmToMinutes,
  minutesToHhmm,
  todayIst,
  type AvailabilityResourceDto,
} from '@intellireserve/shared';
import { Link, useNavigate } from 'react-router';
import { fmtTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BLOCK_STYLES, blocksOnDay } from './blocks';

const ROW_PX = 22; // height of one 30-minute row

function dayLabel(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  return {
    weekday: d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
    day: d.getUTCDate(),
  };
}

/** One resource across several days, time running top to bottom. */
export function WeekGrid({
  days,
  entry,
  canBook,
}: {
  days: string[];
  entry: AvailabilityResourceDto;
  canBook: boolean;
}) {
  const navigate = useNavigate();
  const { resource, blocks } = entry;
  const open = hhmmToMinutes(resource.operatingHours.open);
  const close = hhmmToMinutes(resource.operatingHours.close);
  const slots = Array.from({ length: (close - open) / 30 }, (_, i) => open + i * 30);
  const height = slots.length * ROW_PX;
  const today = todayIst();
  const nowMin = hhmmToMinutes(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );

  return (
    <div
      className="overflow-x-auto rounded-lg border bg-card"
      role="region"
      aria-label={`Week schedule for ${resource.code}`}
      tabIndex={0}
    >
      <div
        className="grid min-w-[640px]"
        style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}
      >
        <div className="border-b" />
        {days.map((d) => {
          const l = dayLabel(d);
          return (
            <div
              key={d}
              className={cn(
                'border-b border-l px-2 py-2 text-center',
                d === today && 'bg-primary/5',
              )}
            >
              <p className="text-[11px] text-muted-foreground uppercase">{l.weekday}</p>
              <p className={cn('tabular text-sm font-semibold', d === today && 'text-primary')}>
                {l.day}
              </p>
            </div>
          );
        })}
        <div className="relative" style={{ height }}>
          {slots
            .filter((m) => m % 60 === 0)
            .map((m) => (
              <span
                key={m}
                className="tabular absolute right-2 -translate-y-1/2 text-[11px] text-muted-foreground"
                style={{ top: ((m - open) / 30) * ROW_PX }}
              >
                {minutesToHhmm(m)}
              </span>
            ))}
        </div>
        {days.map((date) => {
          const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
          const closed =
            !resource.operatingHours.days.includes(dow) || resource.status !== 'ACTIVE';
          const dayBlocks = blocksOnDay(blocks, date);
          const past = (m: number) => date < today || (date === today && m < nowMin);
          return (
            <div
              key={date}
              className={cn('relative border-l', closed && 'bg-muted')}
              style={{ height }}
            >
              {!closed &&
                slots.map((m) => {
                  const top = ((m - open) / 30) * ROW_PX;
                  const occupied = dayBlocks.some((b) => b.startMin <= m && b.endMin > m);
                  const cls = cn(
                    'absolute inset-x-0 border-t',
                    m % 60 === 0 ? 'border-border' : 'border-border/40',
                  );
                  if (!canBook || occupied || past(m))
                    return (
                      <div
                        key={m}
                        className={cn(cls, past(m) && 'bg-muted/40')}
                        style={{ top, height: ROW_PX }}
                        aria-hidden
                      />
                    );
                  return (
                    <button
                      key={m}
                      type="button"
                      className={cn(
                        cls,
                        'outline-none hover:bg-primary/8 focus-visible:bg-primary/12 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                      )}
                      style={{ top, height: ROW_PX }}
                      aria-label={`Book ${resource.code} on ${date} at ${minutesToHhmm(m)}`}
                      onClick={() =>
                        navigate(
                          `/bookings/new?resource=${resource.id}&date=${date}&start=${minutesToHhmm(m)}&end=${minutesToHhmm(Math.min(m + 60, close))}`,
                        )
                      }
                    />
                  );
                })}
              {closed && (
                <span className="absolute inset-x-0 top-3 text-center text-[11px] text-muted-foreground">
                  Closed
                </span>
              )}
              {dayBlocks.map(({ block, startMin, endMin }) => {
                const top = ((Math.max(startMin, open) - open) / 30) * ROW_PX;
                const h = ((Math.min(endMin, close) - Math.max(startMin, open)) / 30) * ROW_PX;
                if (h <= 0) return null;
                const inner = (
                  <div
                    className={cn(
                      'absolute inset-x-1 overflow-hidden rounded border px-1.5 py-0.5 text-[11px] leading-tight',
                      BLOCK_STYLES[block.status],
                    )}
                    style={{ top: top + 1, height: h - 2 }}
                  >
                    <p className="truncate font-medium">{block.title}</p>
                    {h > 36 && (
                      <p className="truncate opacity-80">
                        {fmtTime(block.start)}–{fmtTime(block.end)}
                        {block.department ? ` · ${block.department}` : ''}
                      </p>
                    )}
                  </div>
                );
                return block.canView && block.kind === 'BOOKING' ? (
                  <Link
                    key={block.id}
                    to={`/bookings/${block.id}`}
                    aria-label={`${block.title}, ${fmtTime(block.start)} to ${fmtTime(block.end)}`}
                  >
                    {inner}
                  </Link>
                ) : (
                  <div key={block.id} title={block.title}>
                    {inner}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
