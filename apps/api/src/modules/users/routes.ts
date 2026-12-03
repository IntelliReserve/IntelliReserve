import { createUserSchema, objectIdSchema, paginationSchema, ROLES, updateUserSchema } from '@intellireserve/shared';
import { Router } from 'express';
import { z } from 'zod';
import { AppError, notFound } from '../../lib/errors.js';
import { escapeRegex, ok, pageMeta, parse } from '../../lib/http.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { Department, User } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { hashPassword } from '../auth/password.js';
import { revokeUserSessions } from '../auth/sessions.js';
import { toUserDto, type PopulatedUser } from './mapper.js';

export const usersRouter = Router();
usersRouter.use(requireAuth, requireRole('ADMIN'));

const listSchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  role: z.enum(ROLES).optional(),
  departmentId: objectIdSchema.optional(),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

async function loadUserDto(id: unknown) {
  const user = await User.findById(id).populate('department', 'code name').lean();
  if (!user) throw notFound('User');
  return toUserDto(user as unknown as PopulatedUser);
}

usersRouter.get('/', async (req, res) => {
  const q = parse(listSchema, req.query);
  const filter: Record<string, unknown> = {};
  if (q.role) filter.role = q.role;
  if (q.departmentId) filter.department = q.departmentId;
  if (q.active !== undefined) filter.isActive = q.active;
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: 'i' };
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ role: 1, name: 1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .populate('department', 'code name')
      .lean(),
    User.countDocuments(filter),
  ]);
  ok(res, users.map((u) => toUserDto(u as unknown as PopulatedUser)), 200, pageMeta(q.page, q.pageSize, total));
});

async function assertDepartment(id: string | null | undefined) {
  if (id && !(await Department.exists({ _id: id }))) throw new AppError('VALIDATION_ERROR', 'Department not found');
}

usersRouter.post('/', async (req, res) => {
  const me = currentUser(req);
  const input = parse(createUserSchema, req.body);
  await assertDepartment(input.departmentId);
  if (input.role === 'COORDINATOR' && !input.departmentId) {
    throw new AppError('VALIDATION_ERROR', 'Coordinators must belong to a department');
  }
  const user = await User.create({
    name: input.name,
    email: input.email,
    role: input.role,
    department: input.departmentId ?? null,
    passwordHash: await hashPassword(input.password),
  });
  await recordAudit({
    actor: me,
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: user._id,
    after: { email: user.email, role: user.role, department: input.departmentId ?? null },
    requestId: req.id ? String(req.id) : null,
  });
  ok(res, await loadUserDto(user._id), 201);
});

usersRouter.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const id = parse(objectIdSchema, req.params.id);
  const input = parse(updateUserSchema, req.body);
  const user = await User.findById(id);
  if (!user) throw notFound('User');
  if (user._id.equals(me._id) && (input.isActive === false || (input.role && input.role !== 'ADMIN'))) {
    throw new AppError('VALIDATION_ERROR', 'You cannot deactivate or demote your own account');
  }
  if (input.departmentId !== undefined) await assertDepartment(input.departmentId);
  const before = { name: user.name, role: user.role, department: user.department?.toString() ?? null, isActive: user.isActive };
  const nextRole = input.role ?? user.role;
  const nextDept = input.departmentId !== undefined ? input.departmentId : user.department?.toString() ?? null;
  if (nextRole === 'COORDINATOR' && !nextDept) {
    throw new AppError('VALIDATION_ERROR', 'Coordinators must belong to a department');
  }
  if (input.name !== undefined) user.name = input.name;
  if (input.role !== undefined) user.role = input.role;
  if (input.departmentId !== undefined) user.department = (input.departmentId as never) ?? null;
  if (input.isActive !== undefined) user.isActive = input.isActive;
  await user.save();
  const after = { name: user.name, role: user.role, department: user.department?.toString() ?? null, isActive: user.isActive };
  // Privilege or access changes take effect immediately: end the user's sessions.
  if (before.role !== after.role || before.isActive !== after.isActive || before.department !== after.department) {
    await revokeUserSessions(user._id);
  }
  await recordAudit({
    actor: me,
    action: 'USER_UPDATED',
    entityType: 'User',
    entityId: user._id,
    before,
    after,
    requestId: req.id ? String(req.id) : null,
  });
  ok(res, await loadUserDto(user._id));
});

usersRouter.post('/:id/reset-password', async (req, res) => {
  const me = currentUser(req);
  const id = parse(objectIdSchema, req.params.id);
  const { password } = parse(z.object({ password: createUserSchema.shape.password }), req.body);
  const user = await User.findById(id);
  if (!user) throw notFound('User');
  user.passwordHash = await hashPassword(password);
  await user.save();
  await revokeUserSessions(user._id);
  await recordAudit({
    actor: me,
    action: 'USER_PASSWORD_RESET',
    entityType: 'User',
    entityId: user._id,
    requestId: req.id ? String(req.id) : null,
  });
  ok(res, { reset: true });
});
