/**
 * Domain constants shared by the API and the web client.
 * Keep this file free of runtime dependencies so both sides can import it cheaply.
 */

export const ROLES = ['ADMIN', 'COORDINATOR', 'FACULTY'] as const;
export type Role = (typeof ROLES)[number];

export const BOOKING_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'DISPLACED',
  'REALLOCATED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PRIORITIES = ['NORMAL', 'HIGH', 'CRITICAL'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Numeric rank used for override comparisons. Higher wins. */
export const PRIORITY_RANK: Record<Priority, number> = {
  NORMAL: 1,
  HIGH: 2,
  CRITICAL: 3,
};

export const RESOURCE_TYPES = [
  'CLASSROOM',
  'SEMINAR_HALL',
  'LAB',
  'AUDITORIUM',
  'MEETING_ROOM',
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  CLASSROOM: 'Classroom',
  SEMINAR_HALL: 'Seminar hall',
  LAB: 'Laboratory',
  AUDITORIUM: 'Auditorium',
  MEETING_ROOM: 'Meeting room',
};

export const RESOURCE_STATUSES = ['ACTIVE', 'MAINTENANCE', 'INACTIVE'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const FACILITIES = [
  'PROJECTOR',
  'SMART_BOARD',
  'WHITEBOARD',
  'AIR_CONDITIONING',
  'PA_SYSTEM',
  'VIDEO_CONFERENCING',
  'LECTURE_CAPTURE',
  'COMPUTERS',
  'LAB_BENCHES',
  'STAGE',
  'WIFI',
] as const;
export type Facility = (typeof FACILITIES)[number];

export const FACILITY_LABELS: Record<Facility, string> = {
  PROJECTOR: 'Projector',
  SMART_BOARD: 'Smart board',
  WHITEBOARD: 'Whiteboard',
  AIR_CONDITIONING: 'Air conditioning',
  PA_SYSTEM: 'PA system',
  VIDEO_CONFERENCING: 'Video conferencing',
  LECTURE_CAPTURE: 'Lecture capture',
  COMPUTERS: 'Computers',
  LAB_BENCHES: 'Lab benches',
  STAGE: 'Stage',
  WIFI: 'Wi-Fi',
};

export const NOTIFICATION_TYPES = [
  'BOOKING_SUBMITTED',
  'BOOKING_REQUEST_RECEIVED',
  'BOOKING_APPROVED',
  'BOOKING_REJECTED',
  'BOOKING_CANCELLED',
  'BOOKING_DISPLACED',
  'REALLOCATION_AVAILABLE',
  'BOOKING_REALLOCATED',
  'MAINTENANCE_SCHEDULED',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Reservations are made in fixed 30-minute slots. */
export const SLOT_MINUTES = 30;
export const SLOT_MS = SLOT_MINUTES * 60 * 1000;

/** Single business time zone. India has no DST, so the offset is fixed. */
export const TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MINUTES = 330;

/** Business limits for booking requests. */
export const BOOKING_LIMITS = {
  /** Maximum length of one booking, in minutes. */
  maxDurationMinutes: 12 * 60,
  /** How far in advance a booking can be requested. */
  maxAdvanceDays: 120,
  /** Maximum length of a maintenance block. */
  maxMaintenanceDays: 31,
  /** Minimum length of a HIGH-priority justification. */
  minJustificationLength: 20,
} as const;

/** Error codes returned in the `error.code` field of API responses. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_CREDENTIALS',
  'ACCOUNT_DISABLED',
  'RATE_LIMITED',
  'CSRF_REJECTED',
  'SLOT_CONFLICT',
  'INVALID_TRANSITION',
  'OVERRIDE_NOT_ALLOWED',
  'PRIORITY_NOT_ALLOWED',
  'RESOURCE_UNAVAILABLE',
  'OUTSIDE_OPERATING_HOURS',
  'CAPACITY_EXCEEDED',
  'MISSING_FACILITIES',
  'CONFLICT',
  'DEMO_READ_ONLY',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
