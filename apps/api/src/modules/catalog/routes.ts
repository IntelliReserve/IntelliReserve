import { buildingSchema, departmentSchema, objectIdSchema } from '@intellireserve/shared';
import { Router } from 'express';
import { AppError, notFound } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { Booking, Building, Department, Resource, User } from '../../models/index.js';
import { recordAudit } from '../audit/service.js';
import { toBuildingDto } from '../resources/mapper.js';

export const catalogRouter = Router();
catalogRouter.use(requireAuth);

const reqId = (id: unknown) => (id ? String(id) : null);

catalogRouter.get('/departments', async (_req, res) => {
  const items = await Department.find().sort({ code: 1 }).lean();
  ok(
    res,
    items.map((d) => ({ id: d._id.toString(), code: d.code, name: d.name })),
  );
});

catalogRouter.post('/departments', requireRole('ADMIN'), async (req, res) => {
  const input = parse(departmentSchema, req.body);
  const dept = await Department.create(input);
  await recordAudit({
    actor: currentUser(req),
    action: 'DEPARTMENT_CREATED',
    entityType: 'Department',
    entityId: dept._id,
    after: input,
    requestId: reqId(req.id),
  });
  ok(res, { id: dept._id.toString(), code: dept.code, name: dept.name }, 201);
});

catalogRouter.put('/departments/:id', requireRole('ADMIN'), async (req, res) => {
  const id = parse(objectIdSchema, req.params.id);
  const input = parse(departmentSchema, req.body);
  const before = await Department.findById(id).lean();
  if (!before) throw notFound('Department');
  const dept = (await Department.findByIdAndUpdate(id, input, {
    new: true,
    runValidators: true,
  }).lean())!;
  await recordAudit({
    actor: currentUser(req),
    action: 'DEPARTMENT_UPDATED',
    entityType: 'Department',
    entityId: dept._id,
    before: { code: before.code, name: before.name },
    after: input,
    requestId: reqId(req.id),
  });
  ok(res, { id: dept._id.toString(), code: dept.code, name: dept.name });
});

catalogRouter.delete('/departments/:id', requireRole('ADMIN'), async (req, res) => {
  const id = parse(objectIdSchema, req.params.id);
  if (await User.exists({ department: id })) {
    throw new AppError('CONFLICT', 'This department still has users. Reassign them first.');
  }
  // Bookings keep their department for history and analytics, so it must stay resolvable.
  if (await Booking.exists({ department: id })) {
    throw new AppError('CONFLICT', 'This department has bookings on record and cannot be deleted.');
  }
  const dept = await Department.findByIdAndDelete(id).lean();
  if (!dept) throw notFound('Department');
  await recordAudit({
    actor: currentUser(req),
    action: 'DEPARTMENT_DELETED',
    entityType: 'Department',
    entityId: dept._id,
    before: { code: dept.code, name: dept.name },
    requestId: reqId(req.id),
  });
  ok(res, { deleted: true });
});

catalogRouter.get('/buildings', async (_req, res) => {
  const items = await Building.find().sort({ code: 1 }).lean();
  ok(res, items.map(toBuildingDto));
});

catalogRouter.post('/buildings', requireRole('ADMIN'), async (req, res) => {
  const input = parse(buildingSchema, req.body);
  const building = await Building.create(input);
  await recordAudit({
    actor: currentUser(req),
    action: 'BUILDING_CREATED',
    entityType: 'Building',
    entityId: building._id,
    after: input,
    requestId: reqId(req.id),
  });
  ok(res, toBuildingDto(building.toObject()), 201);
});

catalogRouter.put('/buildings/:id', requireRole('ADMIN'), async (req, res) => {
  const id = parse(objectIdSchema, req.params.id);
  const input = parse(buildingSchema, req.body);
  const before = await Building.findById(id).lean();
  if (!before) throw notFound('Building');
  const removedWings = before.wings.filter((w) => !input.wings.includes(w));
  if (
    removedWings.length &&
    (await Resource.exists({ building: id, wing: { $in: removedWings } }))
  ) {
    throw new AppError('CONFLICT', `Resources still use wing(s) ${removedWings.join(', ')}`);
  }
  const building = (await Building.findByIdAndUpdate(id, input, {
    new: true,
    runValidators: true,
  }).lean())!;
  await recordAudit({
    actor: currentUser(req),
    action: 'BUILDING_UPDATED',
    entityType: 'Building',
    entityId: building._id,
    before: toBuildingDto(before),
    after: input,
    requestId: reqId(req.id),
  });
  ok(res, toBuildingDto(building));
});
