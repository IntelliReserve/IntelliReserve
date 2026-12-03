/**
 * OpenAPI 3.1 description of the API. Request body schemas are generated from the
 * same Zod schemas the server validates with, so the documentation cannot drift
 * from the validation rules.
 */
import {
  approveBookingSchema,
  buildingSchema,
  changePasswordSchema,
  createBookingSchema,
  createUserSchema,
  departmentSchema,
  loginSchema,
  maintenanceSchema,
  overrideSchema,
  reallocateSchema,
  reasonSchema,
  resourceSchema,
  resourceStatusSchema,
  updateUserSchema,
} from '@intellireserve/shared';
import { z } from 'zod';

const schema = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' });

const body = (ref: string) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
});
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-f0-9]{24}$' } };
const responses = (success: string, extra: Record<string, string> = {}) => ({
  200: { description: success },
  ...Object.fromEntries(Object.entries(extra).map(([code, description]) => [code, { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])),
  401: { description: 'Not signed in (UNAUTHENTICATED)' },
});

type Op = { summary: string; tags: string[]; roles?: string; [k: string]: unknown };
const op = ({ roles, ...o }: Op) => ({
  ...o,
  description: [o.description, roles ? `**Roles:** ${roles}` : null].filter(Boolean).join('\n\n'),
});

export function buildOpenApiDocument() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'IntelliReserve API',
      version: '0.1.0',
      description:
        'Campus resource reservation API. Authentication uses an HTTP-only session cookie (`ir.sid`). ' +
        'Every state-changing request must include the header `X-IntelliReserve-CSRF: 1`. ' +
        'Successful responses are `{ data, meta? }`; errors are `{ error: { code, message, details?, requestId } }`. ' +
        'All instants are ISO-8601 UTC; dates and times in requests are Asia/Kolkata (IST).',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'ir.sid' } },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
                requestId: { type: 'string' },
              },
              required: ['code', 'message'],
            },
          },
        },
        Login: schema(loginSchema),
        ChangePassword: schema(changePasswordSchema),
        CreateUser: schema(createUserSchema),
        UpdateUser: schema(updateUserSchema),
        Department: schema(departmentSchema),
        Building: schema(buildingSchema),
        Resource: schema(resourceSchema),
        ResourceStatus: schema(resourceStatusSchema),
        CreateBooking: schema(createBookingSchema),
        ApproveBooking: schema(approveBookingSchema),
        Reason: schema(reasonSchema),
        Override: schema(overrideSchema),
        Reallocate: schema(reallocateSchema),
        Maintenance: schema(maintenanceSchema),
      },
    },
    security: [{ session: [] }],
    paths: {
      '/api/health': { get: op({ summary: 'Liveness and database connectivity', tags: ['System'], security: [], responses: { 200: { description: 'Healthy' }, 503: { description: 'Database unavailable' } } }) },
      '/api/auth/login': { post: op({ summary: 'Sign in (rate limited)', tags: ['Auth'], security: [], requestBody: body('Login'), responses: responses('Signed in; sets the session cookie', { 401: 'INVALID_CREDENTIALS', 403: 'ACCOUNT_DISABLED', 429: 'RATE_LIMITED' }) }) },
      '/api/auth/logout': { post: op({ summary: 'Sign out and destroy the session', tags: ['Auth'], responses: responses('Signed out') }) },
      '/api/auth/session': { get: op({ summary: 'Current user', tags: ['Auth'], responses: responses('The signed-in user') }) },
      '/api/auth/change-password': { post: op({ summary: 'Change own password (signs out other sessions)', tags: ['Auth'], requestBody: body('ChangePassword'), responses: responses('Changed', { 401: 'INVALID_CREDENTIALS' }) }) },
      '/api/dashboard': { get: op({ summary: 'Role-specific dashboard summary', tags: ['Dashboard'], responses: responses('Summary') }) },
      '/api/users': {
        get: op({ summary: 'List users', tags: ['Users'], roles: 'ADMIN', responses: responses('Paginated users', { 403: 'FORBIDDEN' }) }),
        post: op({ summary: 'Create a user', tags: ['Users'], roles: 'ADMIN', requestBody: body('CreateUser'), responses: responses('Created', { 409: 'CONFLICT (email exists)' }) }),
      },
      '/api/users/{id}': { patch: op({ summary: 'Update role, department, name or active flag (revokes sessions on access changes)', tags: ['Users'], roles: 'ADMIN', parameters: [idParam], requestBody: body('UpdateUser'), responses: responses('Updated') }) },
      '/api/users/{id}/reset-password': { post: op({ summary: 'Set a new password for a user', tags: ['Users'], roles: 'ADMIN', parameters: [idParam], responses: responses('Reset') }) },
      '/api/catalog/departments': {
        get: op({ summary: 'List departments', tags: ['Catalog'], responses: responses('Departments') }),
        post: op({ summary: 'Create a department', tags: ['Catalog'], roles: 'ADMIN', requestBody: body('Department'), responses: responses('Created') }),
      },
      '/api/catalog/departments/{id}': {
        put: op({ summary: 'Update a department', tags: ['Catalog'], roles: 'ADMIN', parameters: [idParam], requestBody: body('Department'), responses: responses('Updated') }),
        delete: op({ summary: 'Delete an unused department', tags: ['Catalog'], roles: 'ADMIN', parameters: [idParam], responses: responses('Deleted', { 409: 'Department still has users' }) }),
      },
      '/api/catalog/buildings': {
        get: op({ summary: 'List buildings', tags: ['Catalog'], responses: responses('Buildings') }),
        post: op({ summary: 'Create a building', tags: ['Catalog'], roles: 'ADMIN', requestBody: body('Building'), responses: responses('Created') }),
      },
      '/api/catalog/buildings/{id}': { put: op({ summary: 'Update a building', tags: ['Catalog'], roles: 'ADMIN', parameters: [idParam], requestBody: body('Building'), responses: responses('Updated') }) },
      '/api/resources': {
        get: op({ summary: 'Search resources (filters: q, type, buildingId, minCapacity, facilities, accessible, availableDate+availableStart+availableEnd, page, pageSize)', tags: ['Resources'], responses: responses('Paginated resources') }),
        post: op({ summary: 'Create a resource', tags: ['Resources'], roles: 'ADMIN', requestBody: body('Resource'), responses: responses('Created') }),
      },
      '/api/resources/{id}': {
        get: op({ summary: 'Resource detail with upcoming maintenance', tags: ['Resources'], parameters: [idParam], responses: responses('Resource', { 404: 'NOT_FOUND' }) }),
        put: op({ summary: 'Update a resource', tags: ['Resources'], roles: 'ADMIN', parameters: [idParam], requestBody: body('Resource'), responses: responses('Updated') }),
      },
      '/api/resources/{id}/status': { patch: op({ summary: 'Activate, close for maintenance, or deactivate (soft delete)', tags: ['Resources'], roles: 'ADMIN', parameters: [idParam], requestBody: body('ResourceStatus'), responses: responses('Updated', { 409: 'Upcoming bookings still use the resource' }) }) },
      '/api/availability': { get: op({ summary: 'Schedule grid for 1–7 IST days (date, days, buildingId, type, resourceId, minCapacity)', tags: ['Availability'], responses: responses('Resources with occupied blocks') }) },
      '/api/bookings': {
        get: op({ summary: 'List bookings (scope=mine|department|all; status, resourceId, from, to, overrideOnly, q, sort, page)', tags: ['Bookings'], roles: 'ADMIN, COORDINATOR', responses: responses('Paginated bookings') }),
        post: op({
          summary: 'Request a booking (acquires slot locks atomically)',
          tags: ['Bookings'],
          roles: 'ADMIN, COORDINATOR',
          parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' }, description: 'Repeat-safe submission: the same key returns the original booking with 200.' }],
          requestBody: body('CreateBooking'),
          responses: { ...responses('Replayed (idempotent)', { 409: 'SLOT_CONFLICT or OVERRIDE_NOT_ALLOWED', 422: 'Resource constraint violated', 403: 'PRIORITY_NOT_ALLOWED' }), 201: { description: 'Created' } },
        }),
      },
      '/api/bookings/{id}': { get: op({ summary: 'Booking detail with history', tags: ['Bookings'], parameters: [idParam], responses: responses('Booking', { 404: 'Not found or not visible' }) }) },
      '/api/bookings/{id}/approve': { post: op({ summary: 'Approve a pending request', tags: ['Bookings'], roles: 'ADMIN', parameters: [idParam], requestBody: body('ApproveBooking'), responses: responses('Approved', { 409: 'INVALID_TRANSITION or SLOT_CONFLICT' }) }) },
      '/api/bookings/{id}/reject': { post: op({ summary: 'Reject a pending request (releases slots)', tags: ['Bookings'], roles: 'ADMIN', parameters: [idParam], requestBody: body('Reason'), responses: responses('Rejected', { 409: 'INVALID_TRANSITION' }) }) },
      '/api/bookings/{id}/cancel': { post: op({ summary: 'Cancel a pending, approved or displaced booking', tags: ['Bookings'], roles: 'requester or ADMIN', parameters: [idParam], requestBody: body('Reason'), responses: responses('Cancelled', { 403: 'FORBIDDEN', 409: 'INVALID_TRANSITION' }) }) },
      '/api/bookings/{id}/override-preview': { get: op({ summary: 'Bookings that an override would displace', tags: ['Overrides'], roles: 'ADMIN', parameters: [idParam], responses: responses('Preview') }) },
      '/api/bookings/{id}/override': { post: op({ summary: 'Authorise a priority override (transactional displacement)', tags: ['Overrides'], roles: 'ADMIN', parameters: [idParam], requestBody: body('Override'), responses: responses('Approved; displaced bookings and suggestions returned', { 409: 'OVERRIDE_NOT_ALLOWED or INVALID_TRANSITION' }) }) },
      '/api/bookings/{id}/alternatives': { get: op({ summary: 'Ranked alternative resources with score breakdown', tags: ['Reallocation'], roles: 'requester, same-department coordinator, ADMIN', parameters: [idParam], responses: responses('Ranked candidates') }) },
      '/api/bookings/{id}/reallocate': { post: op({ summary: 'Accept an alternative for a displaced booking (re-validated transactionally)', tags: ['Reallocation'], roles: 'requester or ADMIN', parameters: [idParam], requestBody: body('Reallocate'), responses: { ...responses('', { 409: 'SLOT_CONFLICT (taken meanwhile)', 422: 'Constraint violated' }), 201: { description: 'New booking on the chosen resource' } } }) },
      '/api/maintenance': {
        get: op({ summary: 'Upcoming maintenance blocks', tags: ['Maintenance'], responses: responses('Blocks') }),
        post: op({ summary: 'Schedule maintenance (optionally displacing bookings)', tags: ['Maintenance'], roles: 'ADMIN', requestBody: body('Maintenance'), responses: responses('Scheduled', { 409: 'SLOT_CONFLICT' }) }),
      },
      '/api/maintenance/{id}/cancel': { post: op({ summary: 'Cancel a maintenance block (releases slots)', tags: ['Maintenance'], roles: 'ADMIN', parameters: [idParam], responses: responses('Cancelled') }) },
      '/api/notifications': { get: op({ summary: 'Own notifications (unread=true to filter)', tags: ['Notifications'], responses: responses('Paginated notifications') }) },
      '/api/notifications/unread-count': { get: op({ summary: 'Unread count', tags: ['Notifications'], responses: responses('Count') }) },
      '/api/notifications/{id}/read': { post: op({ summary: 'Mark one notification read', tags: ['Notifications'], parameters: [idParam], responses: responses('Updated') }) },
      '/api/notifications/read-all': { post: op({ summary: 'Mark all notifications read', tags: ['Notifications'], responses: responses('Updated') }) },
      '/api/audit-logs': { get: op({ summary: 'Audit trail (read-only; filters action, entityType, entityId, actorId, from, to)', tags: ['Audit'], roles: 'ADMIN', responses: responses('Paginated audit entries') }) },
      '/api/analytics/overview': { get: op({ summary: 'Metrics for an IST date range (from, to)', tags: ['Analytics'], roles: 'ADMIN', responses: responses('Overview') }) },
      '/api/analytics/forecast': { get: op({ summary: '7-day demand forecast with backtest MAE', tags: ['Analytics'], roles: 'ADMIN', responses: responses('Forecast') }) },
      '/api/analytics/export': { get: op({ summary: 'CSV export (report=bookings|utilization, from, to)', tags: ['Analytics'], roles: 'ADMIN', responses: { 200: { description: 'text/csv attachment' } } }) },
    },
  };
}
