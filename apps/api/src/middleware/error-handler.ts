import { InvalidTransitionError } from '@intellireserve/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError, isDuplicateKeyError } from '../lib/errors.js';
import { validationError } from '../lib/http.js';

function toAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) return validationError(err);
  if (err instanceof InvalidTransitionError) {
    return new AppError('INVALID_TRANSITION', err.message, { from: err.from, to: err.to });
  }
  if (err instanceof mongoose.Error.CastError) {
    return new AppError('VALIDATION_ERROR', `Invalid value for ${err.path}`);
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return new AppError('VALIDATION_ERROR', err.message);
  }
  if (isDuplicateKeyError(err)) {
    const field = Object.keys(err.keyPattern ?? {})[0] ?? 'value';
    return new AppError('CONFLICT', `A record with this ${field} already exists`, { field });
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.parse.failed') {
    return new AppError('VALIDATION_ERROR', 'Request body is not valid JSON');
  }
  if (e?.type === 'entity.too.large') {
    return new AppError('VALIDATION_ERROR', 'Request body is too large');
  }
  return null;
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new AppError('NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

// Express recognises error middleware by its four parameters.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const appError = toAppError(err);
  const requestId = String(req.id ?? '');
  if (!appError) {
    req.log?.error({ err }, 'unhandled error');
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side', requestId },
    });
    return;
  }
  if (appError.status >= 500) req.log?.error({ err }, appError.message);
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
      requestId,
    },
  });
}
