import { describe, expect, it } from 'vitest';
import { createBookingSchema, loginSchema, overrideSchema, resourceSchema } from './schemas.js';

const validBooking = {
  resourceId: '64b7f0c2a1b2c3d4e5f60718',
  date: '2026-03-10',
  startTime: '09:00',
  endTime: '10:30',
  title: 'Data structures tutorial',
  purpose: 'Weekly tutorial session for second-year students',
  attendees: 45,
};

describe('createBookingSchema', () => {
  it('accepts a valid request and applies defaults', () => {
    const parsed = createBookingSchema.parse(validBooking);
    expect(parsed.priority).toBe('NORMAL');
    expect(parsed.requiredFacilities).toEqual([]);
    expect(parsed.overrideRequested).toBe(false);
  });

  it('rejects times that are not on a 30-minute boundary', () => {
    const r = createBookingSchema.safeParse({ ...validBooking, startTime: '09:15' });
    expect(r.success).toBe(false);
  });

  it('rejects end before start and zero-length bookings', () => {
    expect(createBookingSchema.safeParse({ ...validBooking, endTime: '08:30' }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...validBooking, endTime: '09:00' }).success).toBe(false);
  });

  it('rejects bookings longer than 12 hours', () => {
    const r = createBookingSchema.safeParse({ ...validBooking, startTime: '07:00', endTime: '19:30' });
    expect(r.success).toBe(false);
  });

  it('rejects invalid identifiers, dates and attendee counts', () => {
    expect(createBookingSchema.safeParse({ ...validBooking, resourceId: 'abc' }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...validBooking, date: '2026-02-31' }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...validBooking, attendees: 0 }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...validBooking, attendees: 2.5 }).success).toBe(false);
  });

  it('rejects unknown facilities and priorities', () => {
    expect(
      createBookingSchema.safeParse({ ...validBooking, requiredFacilities: ['TELEPORTER'] }).success,
    ).toBe(false);
    expect(createBookingSchema.safeParse({ ...validBooking, priority: 'URGENT' }).success).toBe(false);
  });
});

describe('other schemas', () => {
  it('normalises login emails', () => {
    expect(loginSchema.parse({ email: '  Admin@Campus.EDU ', password: 'x' }).email).toBe(
      'admin@campus.edu',
    );
  });

  it('requires explicit confirmation for overrides', () => {
    expect(overrideSchema.safeParse({ reason: 'Placement drive priority' }).success).toBe(false);
    expect(overrideSchema.safeParse({ reason: 'Placement drive priority', confirm: false }).success).toBe(false);
    expect(overrideSchema.safeParse({ reason: 'Placement drive priority', confirm: true }).success).toBe(true);
  });

  it('validates operating hours ordering', () => {
    const base = {
      code: 'ab1-101',
      name: 'Room 101',
      type: 'CLASSROOM',
      buildingId: '64b7f0c2a1b2c3d4e5f60718',
      wing: 'A',
      floor: 1,
      capacity: 60,
      operatingHours: { open: '18:00', close: '08:00', days: [1, 2, 3] },
    };
    expect(resourceSchema.safeParse(base).success).toBe(false);
    const ok = resourceSchema.parse({ ...base, operatingHours: { open: '08:00', close: '18:00', days: [1] } });
    expect(ok.code).toBe('AB1-101');
  });
});
