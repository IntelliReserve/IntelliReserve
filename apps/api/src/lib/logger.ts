import { pino } from 'pino';

/**
 * Structured JSON logger. Secrets are redacted defensively even though they
 * should never be logged in the first place.
 */
export function createLogger(level: string, pretty = false) {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.currentPassword',
        '*.newPassword',
      ],
      censor: '[redacted]',
    },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
  });
}

export type Logger = ReturnType<typeof createLogger>;

/** Module-level logger used outside of request scope (jobs, startup). */
export let logger: Logger = createLogger(process.env.LOG_LEVEL ?? 'info');

export function setLogger(next: Logger) {
  logger = next;
}
