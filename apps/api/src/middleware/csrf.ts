import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';

export const CSRF_HEADER = 'x-intellireserve-csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated, state-changing requests:
 *
 * 1. Session cookies are SameSite=Lax, so browsers do not attach them to
 *    cross-site POST/PUT/PATCH/DELETE requests.
 * 2. Every state-changing request must carry a custom header. A cross-origin page
 *    cannot set custom headers without a CORS preflight, and the preflight only
 *    succeeds for allow-listed origins.
 * 3. When the browser sends an Origin header, it must be allow-listed (or match
 *    the request's own host for same-origin deployments).
 */
export function csrfProtection(allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins);
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.get(CSRF_HEADER) !== '1') {
      throw new AppError('CSRF_REJECTED', 'Missing anti-forgery header');
    }
    const origin = req.get('origin');
    if (origin) {
      const sameOrigin = origin === `${req.protocol}://${req.get('host')}`;
      if (!sameOrigin && !allowed.has(origin)) {
        throw new AppError('CSRF_REJECTED', 'Request origin is not allowed');
      }
    }
    next();
  };
}
