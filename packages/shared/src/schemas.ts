/**
 * Request validation schemas, shared so the web forms and the API agree on the
 * same rules. The API is still the authority: it re-validates every request.
 */
import { z } from 'zod';
import {
  BOOKING_LIMITS,
  FACILITIES,
  PRIORITIES,
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  ROLES,
} from './constants.js';
import { hhmmToMinutes, isHhMm, isIsoDate } from './time.js';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier');

export const isoDateSchema = z.string().refine(isIsoDate, 'Use the format YYYY-MM-DD');

/** `HH:mm` on a 30-minute boundary. */
export const slotTimeSchema = z
  .string()
  .refine(isHhMm, 'Use the format HH:mm')
  .refine((v) => !isHhMm(v) || hhmmToMinutes(v) % 30 === 0, 'Times must be on :00 or :30');

const trimmed = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);

/* ---------------------------------- Auth --------------------------------- */

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  password: z.string().min(1, 'Password is required').max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordSchema,
});

/* --------------------------------- Users --------------------------------- */

export const createUserSchema = z.object({
  name: trimmed(2, 80, 'Name'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  role: z.enum(ROLES),
  departmentId: objectIdSchema.nullable().optional(),
  password: passwordSchema,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    name: trimmed(2, 80, 'Name'),
    role: z.enum(ROLES),
    departmentId: objectIdSchema.nullable(),
    isActive: z.boolean(),
  })
  .partial();
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/* ------------------------------ Campus setup ----------------------------- */

export const departmentSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,12}$/, 'Code must be 2–12 letters, digits or hyphens'),
  name: trimmed(2, 100, 'Name'),
});
export type DepartmentInput = z.infer<typeof departmentSchema>;

export const buildingSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,12}$/, 'Code must be 2–12 letters, digits or hyphens'),
  name: trimmed(2, 100, 'Name'),
  wings: z.array(z.string().trim().min(1).max(20)).min(1, 'Add at least one wing').max(12),
  floors: z.number().int().min(1).max(30),
  position: z.object({
    x: z.number().min(0).max(10_000),
    y: z.number().min(0).max(10_000),
  }),
});
export type BuildingInput = z.infer<typeof buildingSchema>;

/* -------------------------------- Resources ------------------------------ */

export const operatingHoursSchema = z
  .object({
    open: slotTimeSchema,
    close: slotTimeSchema,
    days: z.array(z.number().int().min(0).max(6)).min(1, 'Select at least one day').max(7),
  })
  .refine((h) => hhmmToMinutes(h.open) < hhmmToMinutes(h.close), {
    message: 'Closing time must be after opening time',
    path: ['close'],
  });

export const resourceSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,24}$/, 'Code must be 2–24 letters, digits or hyphens'),
  name: trimmed(2, 100, 'Name'),
  type: z.enum(RESOURCE_TYPES),
  buildingId: objectIdSchema,
  wing: z.string().trim().min(1).max(20),
  floor: z.number().int().min(0).max(30),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').max(5000),
  facilities: z.array(z.enum(FACILITIES)).max(FACILITIES.length).default([]),
  accessibility: z
    .object({
      wheelchairAccessible: z.boolean().default(false),
      hearingLoop: z.boolean().default(false),
      notes: z.string().trim().max(300).default(''),
    })
    .default({ wheelchairAccessible: false, hearingLoop: false, notes: '' }),
  operatingHours: operatingHoursSchema,
  description: z.string().trim().max(1000).default(''),
});
export type ResourceInput = z.infer<typeof resourceSchema>;

export const resourceStatusSchema = z.object({
  status: z.enum(RESOURCE_STATUSES),
  reason: trimmed(5, 300, 'Reason'),
});

const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? (v.length ? v.split(',') : []) : v),
    z.array(item),
  );

export const resourceQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  type: z.enum(RESOURCE_TYPES).optional(),
  buildingId: objectIdSchema.optional(),
  minCapacity: z.coerce.number().int().min(1).optional(),
  facilities: csv(z.enum(FACILITIES)).optional(),
  accessible: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  status: z.enum(RESOURCE_STATUSES).optional(),
  includeInactive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  availableDate: isoDateSchema.optional(),
  availableStart: slotTimeSchema.optional(),
  availableEnd: slotTimeSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export const availabilityQuerySchema = z.object({
  date: isoDateSchema,
  days: z.coerce.number().int().min(1).max(7).default(1),
  buildingId: objectIdSchema.optional(),
  type: z.enum(RESOURCE_TYPES).optional(),
  resourceId: objectIdSchema.optional(),
  minCapacity: z.coerce.number().int().min(1).optional(),
});

/* -------------------------------- Bookings ------------------------------- */

export const createBookingSchema = z
  .object({
    resourceId: objectIdSchema,
    date: isoDateSchema,
    startTime: slotTimeSchema,
    endTime: slotTimeSchema,
    title: trimmed(3, 120, 'Title'),
    purpose: trimmed(10, 1000, 'Purpose'),
    attendees: z.coerce
      .number()
      .int('Attendees must be a whole number')
      .min(1, 'At least one attendee')
      .max(5000),
    requiredFacilities: z.array(z.enum(FACILITIES)).max(FACILITIES.length).default([]),
    accessibilityRequired: z.boolean().default(false),
    priority: z.enum(PRIORITIES).default('NORMAL'),
    priorityJustification: z.string().trim().max(500).optional(),
    overrideRequested: z.boolean().default(false),
    departmentId: objectIdSchema.optional(),
  })
  .refine((b) => hhmmToMinutes(b.startTime) < hhmmToMinutes(b.endTime), {
    message: 'End time must be after start time',
    path: ['endTime'],
  })
  .refine(
    (b) =>
      hhmmToMinutes(b.endTime) - hhmmToMinutes(b.startTime) <= BOOKING_LIMITS.maxDurationMinutes,
    {
      message: `A booking can last at most ${BOOKING_LIMITS.maxDurationMinutes / 60} hours`,
      path: ['endTime'],
    },
  );
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const reasonSchema = z.object({
  reason: trimmed(5, 500, 'Reason'),
});

export const approveBookingSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const overrideSchema = z.object({
  reason: trimmed(10, 500, 'Reason'),
  /** The caller must explicitly confirm that existing bookings will be displaced. */
  confirm: z.literal(true, { error: 'You must confirm the override' }),
  /** Optional elevation of the request's priority by the administrator. */
  elevateTo: z.enum(PRIORITIES).optional(),
});

export const reallocateSchema = z.object({
  resourceId: objectIdSchema,
});

export const bookingQuerySchema = z.object({
  scope: z.enum(['mine', 'department', 'all']).default('mine'),
  status: csv(z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'DISPLACED', 'REALLOCATED'])).optional(),
  resourceId: objectIdSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  overrideOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/* ------------------------------ Maintenance ------------------------------ */

export const maintenanceSchema = z
  .object({
    resourceId: objectIdSchema,
    startDate: isoDateSchema,
    startTime: slotTimeSchema,
    endDate: isoDateSchema,
    endTime: slotTimeSchema,
    reason: trimmed(5, 300, 'Reason'),
  })
  .refine((m) => `${m.startDate}T${m.startTime}` < `${m.endDate}T${m.endTime}`, {
    message: 'Maintenance must end after it starts',
    path: ['endTime'],
  });
export type MaintenanceInput = z.infer<typeof maintenanceSchema>;

/* --------------------------- Analytics / reports ------------------------- */

export const analyticsRangeSchema = z
  .object({
    from: isoDateSchema,
    to: isoDateSchema,
  })
  .refine((r) => r.from <= r.to, { message: '`from` must not be after `to`', path: ['to'] });

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
