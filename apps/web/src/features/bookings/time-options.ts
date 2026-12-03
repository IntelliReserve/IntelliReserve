import { minutesToHhmm } from '@intellireserve/shared';

/** :00 and :30 options between 06:00 and 22:00. */
export const TIME_OPTIONS = Array.from({ length: (22 - 6) * 2 + 1 }, (_, i) =>
  minutesToHhmm(6 * 60 + i * 30),
);

export function newIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, '');
}
