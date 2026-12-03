import type { PageMeta } from '@intellireserve/shared';
import type { Response } from 'express';
import { type ZodError, type ZodType, type z } from 'zod';
import { AppError } from './errors.js';

/** Parse untrusted input with a Zod schema, throwing a 400 AppError on failure. */
export function parse<S extends ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export function validationError(error: ZodError): AppError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_';
    (fieldErrors[key] ??= []).push(issue.message);
  }
  const first = error.issues[0];
  const message = first
    ? `${first.path.length ? `${first.path.join('.')}: ` : ''}${first.message}`
    : 'Invalid request';
  return new AppError('VALIDATION_ERROR', message, { fieldErrors });
}

export function ok<T>(res: Response, data: T, status = 200, meta?: PageMeta) {
  res.status(status).json(meta ? { data, meta } : { data });
}

export function pageMeta(page: number, pageSize: number, total: number): PageMeta {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Escape a user-supplied string for safe use inside a RegExp. */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
