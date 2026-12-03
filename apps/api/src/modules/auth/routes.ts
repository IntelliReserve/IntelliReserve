import { changePasswordSchema, loginSchema } from '@intellireserve/shared';
import { Router, type Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { User } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { toUserDto, type PopulatedUser } from '../users/mapper.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.js';
import { SESSION_COLLECTION } from './sessions.js';
import mongoose from 'mongoose';

const regenerate = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
const save = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));

export function createAuthRouter(options: { loginLimit: number; demoReadOnly: boolean }) {
  const router = Router();

  // Brute-force protection: limit attempts per client IP and per target email.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.loginLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Only failed attempts count, so legitimate sign-ins from a shared lab IP are never locked out.
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `${ipKeyGenerator(req.ip ?? '')}|${email}`;
    },
    handler: () => {
      throw new AppError('RATE_LIMITED', 'Too many sign-in attempts. Try again in 15 minutes.');
    },
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const user = await User.findOne({ email }).select('+passwordHash').populate('department', 'code name').lean();
    if (!user) {
      await burnPasswordCheck(password);
      throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password');
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password');
    }
    if (!user.isActive) throw new AppError('ACCOUNT_DISABLED', 'This account has been deactivated');

    // A fresh session id on login prevents session fixation.
    await regenerate(req);
    req.session.userId = user._id.toString();
    req.session.role = user.role;
    req.session.sessionVersion = user.sessionVersion;
    await save(req);
    if (!options.demoReadOnly) {
      await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    }
    const { passwordHash: _omit, ...safe } = user;
    ok(res, { user: toUserDto(safe as unknown as PopulatedUser), demoReadOnly: options.demoReadOnly });
  });

  router.post('/logout', (req, res, next) => {
    if (!req.session) return ok(res, { signedOut: true });
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie('ir.sid', { path: '/' });
      ok(res, { signedOut: true });
    });
  });

  router.get('/session', requireAuth, async (req, res) => {
    const user = await User.findById(currentUser(req)._id).populate('department', 'code name').lean();
    ok(res, { user: toUserDto(user as unknown as PopulatedUser), demoReadOnly: options.demoReadOnly });
  });

  router.post('/change-password', requireAuth, async (req, res) => {
    const me = currentUser(req);
    const input = parse(changePasswordSchema, req.body);
    const user = await User.findById(me._id).select('+passwordHash');
    if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect');
    }
    user.passwordHash = await hashPassword(input.newPassword);
    user.sessionVersion += 1;
    await user.save();
    // Sign out every other session; keep this one valid with the new version.
    await mongoose.connection
      .collection(SESSION_COLLECTION)
      .deleteMany({ 'session.userId': me.id, _id: { $ne: req.sessionID } as never });
    req.session.sessionVersion = user.sessionVersion;
    await save(req);
    await recordAudit({ actor: me, action: 'PASSWORD_CHANGED', entityType: 'User', entityId: me._id, requestId: req.id ? String(req.id) : null });
    ok(res, { changed: true });
  });

  return router;
}
