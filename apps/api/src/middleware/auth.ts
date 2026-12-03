import type { Role } from '@intellireserve/shared';
import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { AppError } from '../lib/errors.js';
import { User } from '../models/index.js';

declare module 'express-session' {
  interface SessionData {
    userId: string;
    role: Role;
    sessionVersion: number;
  }
}

export interface AuthUser {
  id: string;
  _id: Types.ObjectId;
  name: string;
  email: string;
  role: Role;
  departmentId: string | null;
  isDemo: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Require a valid session. The user is re-loaded on every request so that
 * deactivation, role changes and password changes take effect immediately: a
 * session whose `sessionVersion` is older than the user's is destroyed.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const userId = req.session?.userId;
  if (!userId || !Types.ObjectId.isValid(userId)) {
    throw new AppError('UNAUTHENTICATED', 'Please sign in to continue');
  }
  const user = await User.findById(userId)
    .select('name email role department isActive isDemo sessionVersion')
    .lean();
  if (!user || !user.isActive || user.sessionVersion !== req.session.sessionVersion) {
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    throw new AppError('UNAUTHENTICATED', 'Your session has ended. Please sign in again');
  }
  req.user = {
    id: user._id.toString(),
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    departmentId: user.department ? user.department.toString() : null,
    isDemo: user.isDemo,
  };
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw new AppError('UNAUTHENTICATED', 'Please sign in to continue');
    if (!roles.includes(req.user.role)) {
      throw new AppError('FORBIDDEN', 'You do not have permission to perform this action');
    }
    next();
  };
}

/** Narrow `req.user` for handlers mounted after `requireAuth`. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new AppError('UNAUTHENTICATED', 'Please sign in to continue');
  return req.user;
}
