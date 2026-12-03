import type { ErrorCode } from '@intellireserve/shared';

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  ACCOUNT_DISABLED: 403,
  CSRF_REJECTED: 403,
  PRIORITY_NOT_ALLOWED: 403,
  DEMO_READ_ONLY: 403,
  NOT_FOUND: 404,
  SLOT_CONFLICT: 409,
  INVALID_TRANSITION: 409,
  OVERRIDE_NOT_ALLOWED: 409,
  CONFLICT: 409,
  RESOURCE_UNAVAILABLE: 422,
  OUTSIDE_OPERATING_HOURS: 422,
  CAPACITY_EXCEEDED: 422,
  MISSING_FACILITIES: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

/** An expected, client-visible error. Anything else is treated as a 500. */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS_BY_CODE[code];
  }
}

export const notFound = (entity: string) => new AppError('NOT_FOUND', `${entity} not found`);
export const forbidden = (message = 'You do not have permission to perform this action') =>
  new AppError('FORBIDDEN', message);

/** MongoDB duplicate-key error (E11000). */
export function isDuplicateKeyError(
  err: unknown,
): err is { code: 11000; keyPattern?: Record<string, unknown>; keyValue?: Record<string, unknown> } {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}
