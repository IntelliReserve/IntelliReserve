# API documentation

The machine-readable contract is the OpenAPI 3.1 document served at **`/api/openapi.json`**
(Swagger UI at **`/api/docs`**, enabled by `ENABLE_API_DOCS`). This page covers conventions,
the endpoint list and the exact definitions behind analytics numbers.

## Conventions

| Topic | Rule |
|---|---|
| Base path | `/api` |
| Format | JSON in and out; request bodies are limited to 100 kB |
| Success | `{ "data": … }`; paginated lists add `"meta": { page, pageSize, total, totalPages }` |
| Errors | `{ "error": { "code", "message", "details"?, "requestId" } }` with a stable `code` (below) |
| Auth | Session cookie `ir.sid` (HttpOnly, SameSite=Lax, Secure in production), from `POST /api/auth/login` |
| CSRF | Every non-GET request must send `X-IntelliReserve-CSRF: 1`; when the browser sends `Origin` it must be the API's own origin or in `CORS_ORIGINS` |
| Idempotency | `POST /api/bookings` accepts `Idempotency-Key` (8–100 URL-safe characters); a replay returns the original booking with `Idempotent-Replayed: true` |
| Tracing | Every response has `X-Request-Id` (a valid incoming one is reused); the same id is in error bodies and logs |
| Dates | Instants are ISO-8601 UTC strings. Request fields named `date` are IST calendar dates (`YYYY-MM-DD`); `startTime`/`endTime` are IST `HH:mm` on `:00` or `:30` |
| Pagination | `page` (≥1, default 1), `pageSize` (1–100, default 20) |

### Error codes

| HTTP | Codes |
|---|---|
| 400 | `VALIDATION_ERROR` (with `details.fieldErrors`) |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `ACCOUNT_DISABLED`, `CSRF_REJECTED`, `PRIORITY_NOT_ALLOWED`, `DEMO_READ_ONLY` |
| 404 | `NOT_FOUND` |
| 409 | `SLOT_CONFLICT` (with the conflicting windows), `INVALID_TRANSITION`, `OVERRIDE_NOT_ALLOWED`, `CONFLICT` (changed concurrently) |
| 422 | `RESOURCE_UNAVAILABLE`, `OUTSIDE_OPERATING_HOURS`, `CAPACITY_EXCEEDED`, `MISSING_FACILITIES` |
| 429 | `RATE_LIMITED` (failed sign-ins per IP + email, `LOGIN_RATE_LIMIT` per 15 minutes) |
| 500 | `INTERNAL_ERROR` (no internal details are exposed) |

## Endpoints

Roles: **A** admin, **C** coordinator, **F** faculty. "All" means any signed-in user.

### Auth

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/auth/login` | public | `{ email, password }`; regenerates the session id; generic error for unknown email or wrong password |
| POST | `/auth/logout` | public | destroys the session |
| GET | `/auth/session` | All | current user and whether the deployment is a read-only demo |
| POST | `/auth/change-password` | All | `{ currentPassword, newPassword }` (≥10 chars, letters and digits); ends other sessions |

### Catalogue, resources, users

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/catalog/departments`, `/catalog/buildings` | All | |
| POST, PUT | `/catalog/departments[/:id]`, `/catalog/buildings[/:id]` | A | |
| DELETE | `/catalog/departments/:id` | A | refused (`409`) while users belong to it or bookings reference it |
| GET | `/resources` | All | filters: `q`, `type`, `buildingId`, `status`, `includeInactive`, `minCapacity`, `facilities`, `accessible`, `availableDate` + `availableStart` + `availableEnd` (only rooms free for that window), pagination |
| GET | `/resources/:id` | All | |
| POST, PUT | `/resources`, `/resources/:id` | A | |
| PATCH | `/resources/:id/status` | A | `ACTIVE` / `MAINTENANCE` / `INACTIVE` with a reason (soft deactivation; never deleted) |
| GET, POST, PATCH | `/users`, `/users/:id` | A | create, change role/department, activate/deactivate (deactivation ends sessions) |
| POST | `/users/:id/reset-password` | A | sets a new password and ends the user's sessions |

### Availability and bookings

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/availability` | All | `date`, `days` (1–7), optional `buildingId`, `type`, `resourceId`, `minCapacity`; returns blocks per resource. Pending requests the caller cannot view are shown as "Tentative hold" without a title |
| POST | `/bookings` | A, C | see body below |
| GET | `/bookings` | A, C | `scope` mine / department / all (all = admin only), `status` (comma list), `resourceId`, `from`, `to`, `overrideOnly`, `q`, pagination |
| GET | `/bookings/:id` | All, if visible | admins see all; others see bookings they requested, and coordinators also see their department's |
| POST | `/bookings/:id/approve` | A | `{ note? }` |
| POST | `/bookings/:id/reject` | A | `{ reason }` (5–500 chars) |
| POST | `/bookings/:id/cancel` | A, owner | `{ reason }` |
| GET | `/bookings/:id/override-preview` | A | `?elevateTo=`; lists the bookings that would be displaced and whether the override is allowed |
| POST | `/bookings/:id/override` | A | `{ reason (10–500), confirm: true, elevateTo? }`; atomic, see BOOKING_CONCURRENCY.md |
| GET | `/bookings/:id/alternatives` | A, C (if visible) | ranked alternatives with score breakdown and rejection counts |
| POST | `/bookings/:id/reallocate` | A, owner | `{ resourceId }`; only for `DISPLACED` bookings |

`POST /bookings` body:

```json
{
  "resourceId": "…", "date": "2026-12-09", "startTime": "10:00", "endTime": "12:30",
  "title": "Robotics society demo", "purpose": "At least ten characters …",
  "attendees": 60, "requiredFacilities": ["PROJECTOR"], "accessibilityRequired": false,
  "priority": "NORMAL", "priorityJustification": "required for HIGH (≥20 chars)",
  "overrideRequested": false, "departmentId": "admins only"
}
```

Rules: starts in the future; at most 12 hours; at most 120 days ahead; inside the room's opening
hours; capacity, facilities and accessibility must fit; coordinators book for their own
department and may request NORMAL or HIGH (CRITICAL is admin-only). On a conflict the response
is `409 SLOT_CONFLICT`, unless `overrideRequested` is true and the priority strictly outranks
every conflicting booking, in which case an override request is stored for an administrator.

### Maintenance, notifications, audit, dashboard

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/maintenance` | All | scheduled maintenance blocks |
| POST | `/maintenance` | A | `{ resourceId, startDate, startTime, endDate, endTime, reason, displaceConflicts }`; without `displaceConflicts` a conflict returns `409` listing the affected bookings |
| POST | `/maintenance/:id/cancel` | A | releases the slots |
| GET | `/notifications`, `/notifications/unread-count` | All | own notifications only |
| POST | `/notifications/:id/read`, `/notifications/read-all` | All | |
| GET | `/audit-logs` | A | filters: `action`, `entityType`, `entityId`, `actorId`, `from`, `to`, pagination. Read-only |
| GET | `/dashboard` | All | role-specific summary |
| GET | `/health` | public | `200` with database `up`, or `503` |

### Analytics (admin)

| Method | Path | Notes |
|---|---|---|
| GET | `/analytics/overview?from&to` | IST date range, at most 366 days |
| GET | `/analytics/forecast` | 7-day forecast and back-test |
| GET | `/analytics/export?report=bookings|utilization&from&to` | CSV; cells beginning with `= + - @` are prefixed with `'` to prevent formula injection; each export is audited (`REPORT_EXPORTED`) |

## Metric definitions

A range `[from, to]` is a set of IST calendar dates. Rates are `null` (shown as "—") when the
denominator is 0, never 0% or 100% by default.

| Metric | Definition |
|---|---|
| Requests | bookings **created** in the range by a person (rows created by accepting an alternative are excluded) |
| Approved | requests in the range whose history contains `APPROVED`, so a later completion or displacement does not hide the approval |
| Approval rate | approved ÷ (approved + rejected) among the range's requests |
| Utilisation (per room) | booked minutes of `APPROVED`/`COMPLETED` bookings **starting** in the range ÷ the room's open minutes in the range (from its opening hours and days) |
| Overall utilisation | Σ booked minutes ÷ Σ open minutes over all non-inactive rooms |
| Seat fill (capacity efficiency) | Σ attendees ÷ Σ capacity of the room, over used bookings |
| Reallocation acceptance | displaced bookings (displaced in the range) that are now `REALLOCATED` ÷ all displaced in the range |
| Peak hours | used bookings expanded into 30-minute slots, counted by IST hour of day |
| Pending now | current number of `PENDING` bookings (not range-bound) |

## Forecast method

- **Series**: daily count of booking requests by the IST date of the event's start, last 84
  complete days, missing days filled with 0.
- **Model**: day-of-week mean, so the prediction for a date is the mean of all training days on
  the same weekday.
- **Baseline**: 7-day moving average, a flat forecast at the mean of the last 7 training days.
- **Evaluation**: chronological split. The last 14 days are held out; both methods are fitted on
  the earlier 70 days only and scored by mean absolute error (MAE) on the held-out days.
  `improvementPct = (baselineMAE − modelMAE) / baselineMAE`.
- **Labelling**: when the database was seeded, the response has `syntheticData: true` (and a `note`) and the UI says
  the numbers come from synthetic data.
