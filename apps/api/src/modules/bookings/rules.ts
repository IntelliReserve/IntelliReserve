import {
  FACILITY_LABELS,
  hhmmToMinutes,
  utcToIst,
  type ErrorCode,
  type Facility,
  type ResourceStatus,
} from '@intellireserve/shared';

/** The subset of a resource that hard booking constraints look at. */
export interface FitResource {
  status: ResourceStatus;
  capacity: number;
  facilities: Facility[];
  accessibility: { wheelchairAccessible: boolean };
  operatingHours: { open: string; close: string; days: number[] };
}

export interface FitRequirement {
  start: Date;
  end: Date;
  attendees: number;
  requiredFacilities: Facility[];
  accessibilityRequired: boolean;
}

export type Constraint = 'STATUS' | 'OPERATING_HOURS' | 'CAPACITY' | 'FACILITIES' | 'ACCESSIBILITY';

export type FitResult =
  | { ok: true }
  | { ok: false; constraint: Constraint; code: ErrorCode; message: string };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Hard constraints a resource must satisfy for a booking, in a fixed order so the
 * first failure is reported deterministically. Slot availability is checked
 * separately (it needs the database and is enforced by the unique slot index).
 */
export function checkResourceFit(resource: FitResource, req: FitRequirement): FitResult {
  if (resource.status !== 'ACTIVE') {
    return {
      ok: false,
      constraint: 'STATUS',
      code: 'RESOURCE_UNAVAILABLE',
      message:
        resource.status === 'MAINTENANCE'
          ? 'This resource is closed for maintenance'
          : 'This resource is no longer in service',
    };
  }

  const startIst = utcToIst(req.start);
  const { open, close, days } = resource.operatingHours;
  // Minutes since the start day's IST midnight; a booking spilling past midnight exceeds any close time.
  const endMinutes =
    startIst.minutesOfDay + Math.round((req.end.getTime() - req.start.getTime()) / 60_000);
  if (!days.includes(startIst.dayOfWeek)) {
    return {
      ok: false,
      constraint: 'OPERATING_HOURS',
      code: 'OUTSIDE_OPERATING_HOURS',
      message: `This resource is closed on ${DAY_NAMES[startIst.dayOfWeek]}s`,
    };
  }
  if (startIst.minutesOfDay < hhmmToMinutes(open) || endMinutes > hhmmToMinutes(close)) {
    return {
      ok: false,
      constraint: 'OPERATING_HOURS',
      code: 'OUTSIDE_OPERATING_HOURS',
      message: `This resource is open ${open}–${close} IST`,
    };
  }

  if (req.attendees > resource.capacity) {
    return {
      ok: false,
      constraint: 'CAPACITY',
      code: 'CAPACITY_EXCEEDED',
      message: `Capacity is ${resource.capacity}, but ${req.attendees} attendees were requested`,
    };
  }

  const missing = req.requiredFacilities.filter((f) => !resource.facilities.includes(f));
  if (missing.length > 0) {
    return {
      ok: false,
      constraint: 'FACILITIES',
      code: 'MISSING_FACILITIES',
      message: `Missing required facilities: ${missing.map((f) => FACILITY_LABELS[f]).join(', ')}`,
    };
  }

  if (req.accessibilityRequired && !resource.accessibility.wheelchairAccessible) {
    return {
      ok: false,
      constraint: 'ACCESSIBILITY',
      code: 'RESOURCE_UNAVAILABLE',
      message: 'This resource is not wheelchair accessible',
    };
  }

  return { ok: true };
}
