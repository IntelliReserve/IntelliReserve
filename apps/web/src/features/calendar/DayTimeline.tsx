import { hhmmToMinutes, minutesToHhmm, type AvailabilityResourceDto } from '@intellireserve/shared';
import { Link, useNavigate } from 'react-router';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { fmtTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BLOCK_STYLES, blocksOnDay } from './blocks';

const SLOT_PX = 28; // width of one 30-minute column

/**
 * One row per resource, time running left to right. Free, open slots are buttons that
 * open the booking form pre-filled (for roles that can book).
 */
export function DayTimeline({
  date,
  resources,
  canBook,
}: {
  date: string;
  resources: AvailabilityResourceDto[];
  canBook: boolean;
}) {
  const navigate = useNavigate();
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  const open = Math.min(
    ...resources.map((r) => hhmmToMinutes(r.resource.operatingHours.open)),
    8 * 60,
  );
  const close = Math.max(
    ...resources.map((r) => hhmmToMinutes(r.resource.operatingHours.close)),
    18 * 60,
  );
  const slots = Array.from({ length: (close - open) / 30 }, (_, i) => open + i * 30);
  const width = slots.length * SLOT_PX;

  return (
    <div
      className="overflow-x-auto rounded-lg border bg-card"
      role="region"
      aria-label={`Availability on ${date}`}
      tabIndex={0}
    >
      <div style={{ minWidth: width + 208 }}>
        <div className="sticky top-0 z-10 flex border-b bg-card">
          <div className="sticky left-0 z-10 w-52 shrink-0 border-r bg-card px-3 py-2 text-xs font-medium text-muted-foreground">
            Resource
          </div>
          <div className="relative h-8" style={{ width }}>
            {slots
              .filter((m) => m % 60 === 0)
              .map((m) => (
                <span
                  key={m}
                  className={cn(
                    'tabular absolute top-2 text-[11px] text-muted-foreground',
                    m === open ? 'pl-1' : '-translate-x-1/2',
                  )}
                  style={{ left: ((m - open) / 30) * SLOT_PX }}
                >
                  {minutesToHhmm(m)}
                </span>
              ))}
          </div>
        </div>
        {resources.map(({ resource, blocks }) => {
          const rOpen = hhmmToMinutes(resource.operatingHours.open);
          const rClose = hhmmToMinutes(resource.operatingHours.close);
          const closedToday =
            !resource.operatingHours.days.includes(dow) || resource.status !== 'ACTIVE';
          const dayBlocks = blocksOnDay(blocks, date);
          const busy = (m: number) => dayBlocks.some((b) => b.startMin <= m && b.endMin > m);
          return (
            <div key={resource.id} className="flex border-b last:border-b-0">
              <Link
                to={`/resources/${resource.id}`}
                className="sticky left-0 z-[5] w-52 shrink-0 border-r bg-card px-3 py-2 hover:bg-muted/50"
              >
                <p className="truncate text-sm font-medium">{resource.code}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {resource.capacity} seats · {resource.building.code}
                  {resource.status === 'MAINTENANCE' ? ' · maintenance' : ''}
                </p>
              </Link>
              <div className="relative h-12" style={{ width }}>
                {slots.map((m) => {
                  const closed = closedToday || m < rOpen || m >= rClose;
                  const left = ((m - open) / 30) * SLOT_PX;
                  if (closed)
                    return (
                      <div
                        key={m}
                        className="absolute inset-y-0 bg-muted"
                        style={{ left, width: SLOT_PX }}
                        aria-hidden
                      />
                    );
                  if (busy(m) || !canBook)
                    return (
                      <div
                        key={m}
                        className={cn(
                          'absolute inset-y-0 border-l',
                          m % 60 === 0 ? 'border-border' : 'border-border/40',
                        )}
                        style={{ left, width: SLOT_PX }}
                        aria-hidden
                      />
                    );
                  return (
                    <button
                      key={m}
                      type="button"
                      className={cn(
                        'absolute inset-y-0 border-l outline-none hover:bg-primary/8 focus-visible:bg-primary/12 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                        m % 60 === 0 ? 'border-border' : 'border-border/40',
                      )}
                      style={{ left, width: SLOT_PX }}
                      aria-label={`Book ${resource.code} at ${minutesToHhmm(m)}`}
                      onClick={() =>
                        navigate(
                          `/bookings/new?resource=${resource.id}&date=${date}&start=${minutesToHhmm(m)}&end=${minutesToHhmm(Math.min(m + 60, rClose))}`,
                        )
                      }
                    />
                  );
                })}
                {dayBlocks.map(({ block, startMin, endMin }) => {
                  const left = ((Math.max(startMin, open) - open) / 30) * SLOT_PX;
                  const w = ((Math.min(endMin, close) - Math.max(startMin, open)) / 30) * SLOT_PX;
                  const label = (
                    <span
                      className={cn(
                        'absolute inset-y-1.5 flex items-center overflow-hidden rounded border px-1.5 text-[11px] leading-tight font-medium',
                        BLOCK_STYLES[block.status],
                      )}
                      style={{ left: left + 1, width: w - 2 }}
                    >
                      <span className="truncate">{block.title}</span>
                    </span>
                  );
                  return (
                    <Tooltip key={block.id}>
                      <TooltipTrigger asChild>
                        {block.canView && block.kind === 'BOOKING' ? (
                          <Link
                            to={`/bookings/${block.id}`}
                            aria-label={`${block.title}, ${fmtTime(block.start)} to ${fmtTime(block.end)}`}
                          >
                            {label}
                          </Link>
                        ) : (
                          <span
                            tabIndex={0}
                            aria-label={`${block.title}, ${fmtTime(block.start)} to ${fmtTime(block.end)}`}
                          >
                            {label}
                          </span>
                        )}
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="font-medium">{block.title}</p>
                        <p>
                          {fmtTime(block.start)}–{fmtTime(block.end)} ·{' '}
                          {block.status === 'MAINTENANCE'
                            ? 'Maintenance'
                            : block.status.toLowerCase()}
                          {block.department ? ` · ${block.department}` : ''}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
