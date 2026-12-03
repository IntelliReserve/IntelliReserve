/**
 * Data transfer objects returned by the API. Dates are ISO-8601 UTC strings.
 */
import type {
  BookingStatus,
  ErrorCode,
  Facility,
  NotificationType,
  Priority,
  ResourceStatus,
  ResourceType,
  Role,
} from './constants.js';

export interface ApiSuccess<T> {
  data: T;
  meta?: PageMeta;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface DepartmentDto {
  id: string;
  code: string;
  name: string;
}

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: DepartmentDto | null;
  isActive: boolean;
  isDemo: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface SessionDto {
  user: UserDto;
  demoReadOnly: boolean;
}

export interface BuildingDto {
  id: string;
  code: string;
  name: string;
  wings: string[];
  floors: number;
  position: { x: number; y: number };
}

export interface ResourceDto {
  id: string;
  code: string;
  name: string;
  type: ResourceType;
  building: BuildingDto;
  wing: string;
  floor: number;
  capacity: number;
  facilities: Facility[];
  accessibility: { wheelchairAccessible: boolean; hearingLoop: boolean; notes: string };
  operatingHours: { open: string; close: string; days: number[] };
  status: ResourceStatus;
  statusReason: string;
  description: string;
}

export interface BookingPartyDto {
  id: string;
  name: string;
}

export interface BookingDto {
  id: string;
  reference: string;
  resource: Pick<ResourceDto, 'id' | 'code' | 'name' | 'type' | 'capacity' | 'wing' | 'floor'> & {
    building: Pick<BuildingDto, 'id' | 'code' | 'name'>;
  };
  title: string;
  purpose: string;
  department: DepartmentDto | null;
  requestedBy: BookingPartyDto;
  attendees: number;
  requiredFacilities: Facility[];
  accessibilityRequired: boolean;
  priority: Priority;
  priorityJustification: string;
  status: BookingStatus;
  start: string;
  end: string;
  holdsSlots: boolean;
  isOverrideRequest: boolean;
  conflictsWith: string[];
  decisionReason: string;
  decidedBy: BookingPartyDto | null;
  decidedAt: string | null;
  displacedBy: string | null;
  displacedAt: string | null;
  reallocatedTo: string | null;
  reallocatedFrom: string | null;
  history: BookingHistoryEntryDto[];
  createdAt: string;
  updatedAt: string;
  /** Whether the current viewer may see the full details of this booking. */
  restricted?: boolean;
}

export interface BookingHistoryEntryDto {
  at: string;
  from: BookingStatus | null;
  to: BookingStatus;
  by: BookingPartyDto | null;
  reason: string;
}

export interface OccupancyBlockDto {
  kind: 'BOOKING' | 'MAINTENANCE';
  id: string;
  start: string;
  end: string;
  status: BookingStatus | 'MAINTENANCE';
  title: string;
  department: string | null;
  priority: Priority | null;
  /** True when the viewer may open the booking's detail page. */
  canView: boolean;
}

export interface AvailabilityResourceDto {
  resource: ResourceDto;
  blocks: OccupancyBlockDto[];
}

export interface AvailabilityDto {
  from: string;
  to: string;
  days: string[];
  resources: AvailabilityResourceDto[];
}

export interface ScoreBreakdown {
  capacityFit: number;
  floorProximity: number;
  buildingProximity: number;
  utilizationFairness: number;
}

export interface ReallocationCandidateDto {
  rank: number;
  resource: ResourceDto;
  score: number;
  components: ScoreBreakdown;
  weighted: ScoreBreakdown;
  utilizationRate: number;
  explanation: string[];
}

export interface ReallocationSuggestionsDto {
  booking: BookingDto;
  evaluatedCount: number;
  eligibleCount: number;
  rejectedByConstraint: Record<string, number>;
  candidates: ReallocationCandidateDto[];
  generatedAt: string;
}

export interface OverridePreviewDto {
  booking: BookingDto;
  affected: BookingDto[];
  blockedByMaintenance: boolean;
  allowed: boolean;
  reason: string | null;
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  bookingId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  actor: BookingPartyDto | null;
  actorRole: Role | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  before: unknown;
  after: unknown;
  requestId: string | null;
  createdAt: string;
}

export interface MaintenanceDto {
  id: string;
  resource: Pick<ResourceDto, 'id' | 'code' | 'name'>;
  start: string;
  end: string;
  reason: string;
  status: 'ACTIVE' | 'CANCELLED';
  createdBy: BookingPartyDto | null;
  createdAt: string;
}

export interface AnalyticsOverviewDto {
  range: { from: string; to: string };
  totals: {
    requests: number;
    approved: number;
    pendingNow: number;
    rejected: number;
    cancelled: number;
    displaced: number;
    reallocated: number;
    overrideRequests: number;
  };
  approvalRate: number | null;
  reallocationAcceptanceRate: number | null;
  capacityEfficiency: number | null;
  overallUtilization: number | null;
  utilizationByResource: Array<{
    resourceId: string;
    code: string;
    name: string;
    bookedHours: number;
    availableHours: number;
    utilization: number;
  }>;
  peakHours: Array<{ hour: number; bookedSlots: number }>;
  trend: Array<{ date: string; requests: number; approved: number }>;
  topResources: Array<{ resourceId: string; code: string; name: string; bookings: number; bookedHours: number }>;
  departmentUsage: Array<{ departmentId: string | null; code: string; name: string; bookings: number; bookedHours: number }>;
  statusBreakdown: Array<{ status: BookingStatus; count: number }>;
}

export interface ForecastPointDto {
  date: string;
  dayOfWeek: number;
  predicted: number;
}

export interface ForecastDto {
  generatedAt: string;
  method: string;
  baseline: string;
  history: Array<{ date: string; count: number }>;
  forecast: ForecastPointDto[];
  evaluation: {
    trainDays: number;
    testDays: number;
    trainRange: { from: string; to: string } | null;
    testRange: { from: string; to: string } | null;
    modelMae: number | null;
    baselineMae: number | null;
    improvementPct: number | null;
  };
  syntheticData: boolean;
  note: string;
}

export interface DashboardSummaryDto {
  role: Role;
  counts: Record<string, number>;
  upcoming: BookingDto[];
  attention: BookingDto[];
}
