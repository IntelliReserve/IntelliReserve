import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';

const ALLOWED_WRITES = ['/api/auth/login', '/api/auth/logout'];

/**
 * Public-demo protection. With DEMO_READ_ONLY=true every state-changing request
 * other than signing in and out is refused, so visitors can explore all three
 * roles without being able to alter the shared database.
 */
export function demoReadOnly(enabled: boolean) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!enabled || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (ALLOWED_WRITES.includes(`${req.baseUrl}${req.path}`)) return next();
    throw new AppError(
      'DEMO_READ_ONLY',
      'This is a read-only public demo. Run IntelliReserve locally to try changes.',
    );
  };
}
