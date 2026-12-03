import { istToUtc } from '@intellireserve/shared';
import { describe, expect, it } from 'vitest';
import { checkResourceFit, type FitResource } from './rules.js';

const resource: FitResource = {
  status: 'ACTIVE',
  capacity: 50,
  facilities: ['PROJECTOR'],
  accessibility: { wheelchairAccessible: false },
  operatingHours: { open: '08:00', close: '18:00', days: [1, 2, 3, 4, 5] },
};
// 2026-03-10 is a Tuesday; 2026-03-08 a Sunday.
const req = (date: string, s: string, e: string, extra = {}) => ({
  start: istToUtc(date, s),
  end: istToUtc(date, e),
  attendees: 40,
  requiredFacilities: [] as never[],
  accessibilityRequired: false,
  ...extra,
});

describe('checkResourceFit', () => {
  it('accepts a booking inside opening hours', () => {
    expect(checkResourceFit(resource, req('2026-03-10', '08:00', '18:00'))).toEqual({ ok: true });
  });
  it('rejects bookings outside hours or on closed days', () => {
    expect(checkResourceFit(resource, req('2026-03-10', '07:30', '09:00'))).toMatchObject({ constraint: 'OPERATING_HOURS' });
    expect(checkResourceFit(resource, req('2026-03-10', '17:00', '18:30'))).toMatchObject({ constraint: 'OPERATING_HOURS' });
    expect(checkResourceFit(resource, req('2026-03-08', '10:00', '11:00'))).toMatchObject({ constraint: 'OPERATING_HOURS', message: expect.stringContaining('Sunday') });
  });
  it('rejects inactive resources first', () => {
    expect(checkResourceFit({ ...resource, status: 'INACTIVE' }, req('2026-03-08', '07:00', '09:00'))).toMatchObject({ constraint: 'STATUS' });
  });
  it('checks capacity, facilities and accessibility', () => {
    expect(checkResourceFit(resource, req('2026-03-10', '10:00', '11:00', { attendees: 51 }))).toMatchObject({ code: 'CAPACITY_EXCEEDED' });
    expect(checkResourceFit(resource, req('2026-03-10', '10:00', '11:00', { requiredFacilities: ['PA_SYSTEM'] }))).toMatchObject({ code: 'MISSING_FACILITIES', message: expect.stringContaining('PA system') });
    expect(checkResourceFit(resource, req('2026-03-10', '10:00', '11:00', { accessibilityRequired: true }))).toMatchObject({ constraint: 'ACCESSIBILITY' });
  });
});
