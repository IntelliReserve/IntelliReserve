# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Browser
    W[React SPA<br/>TanStack Query, React Router,<br/>RHF + Zod, Recharts]
  end
  subgraph Node["Node 22 process (Express 5)"]
    MW[helmet → pino-http → CORS → JSON →<br/>session → CSRF → demo guard]
    R[Routers: auth, users, catalog, resources,<br/>availability, bookings, maintenance,<br/>notifications, audit, analytics, dashboard]
    S[Services: bookings, override, reallocation,<br/>analytics, forecast, audit, notifications]
    J[Lifecycle sweep<br/>every 5 minutes]
    MW --> R --> S
  end
  subgraph Mongo["MongoDB replica set"]
    C[(bookings, slot_locks, resources,<br/>users, sessions, audit_logs, …)]
  end
  SH[[packages/shared<br/>Zod schemas, enums, state machine,<br/>priority rules, IST time helpers]]
  W -- "HTTPS, same origin, /api/*<br/>cookie + X-IntelliReserve-CSRF" --> MW
  S -- transactions --> C
  J --> C
  SH -.imported by.-> W
  SH -.imported by.-> S
```

One Node process serves the API and, in production, the built SPA (`SERVE_WEB=true`), so the
session cookie is first-party and same-site. In development Vite serves the SPA on port 5180 and
proxies `/api` to the API on port 4100.

## Repository layout

```
packages/shared   Zod request schemas, DTO types, constants (roles, statuses, facilities, limits),
                  booking state machine, priority/override rules, UTC↔IST and slot helpers
apps/api          Express API: config, models, middleware, modules/*, jobs, seed, OpenAPI, bench
apps/web          React SPA: app shell & routing, auth, pages, features, components/ui (shadcn)
scripts           dev-db.mjs (local replica set), e2e-stack.mjs (isolated E2E stack)
docs              design documents, screenshots, benchmark results
```

## Key design decisions

| Decision | Why |
|---|---|
| Monorepo with a shared package | Request validation, enums and the state machine are defined once and used by both client and server. A booking form error and an API 400 use the same rules. |
| Slot locks + transactions for occupancy | A unique index is a guarantee that holds under any interleaving; a "check for overlap then insert" query is not. See [BOOKING_CONCURRENCY.md](BOOKING_CONCURRENCY.md). |
| Explicit state machine with conditional updates | Every transition is validated and applied with `findOneAndUpdate({ _id, status: expected })`, so concurrent approve/reject/cancel resolve to exactly one outcome. |
| Server-side sessions in MongoDB | Revocable (sign-out everywhere, deactivation, password change) without token blacklists; HttpOnly cookie keeps credentials away from scripts. |
| Deterministic ranking and forecasting | Results are reproducible, explainable in the UI and unit-testable; no LLM or opaque model. |
| UTC storage, IST presentation | All instants are stored as UTC `Date`s; dates typed by users are IST calendar dates converted once at the API edge (`istToUtc`). |
| Read-only demo mode | A public deployment can be explored with real data without letting visitors change or wipe it. |

## Request lifecycle (booking creation)

1. **Client**: the form is validated with `createBookingSchema` from the shared package; the
   request is sent with `credentials: 'include'`, the CSRF header and an `Idempotency-Key`.
2. **Middleware**: helmet headers → request id + structured log → CORS → JSON body (100 kB
   limit) → session → CSRF check → demo-mode guard → `requireAuth` (reloads the user, checks
   `isActive` and `sessionVersion`) → `requireRole('ADMIN','COORDINATOR')`.
3. **Validation**: `createBookingSchema.parse`; priority checked against the caller's role.
4. **Service**: idempotency replay check → resource fit (capacity, facilities, accessibility,
   operating hours, status) → transaction: read locks in range → insert booking + slot locks
   (or store an override request without locks) → notifications → audit record → commit.
5. **Response**: `201 { data: BookingDto }`, or a typed error envelope
   `{ error: { code, message, details, requestId } }` (for example `409 SLOT_CONFLICT` with the
   conflicting windows).

## Web client structure

- `app/` router (lazy-loaded pages), navigation per role, query client (no retries on 4xx).
- `auth/` session query, sign-in/out, `RequireAuth` / `RequireRole` guards.
- `pages/` one file per screen; `features/` screen-specific components (calendar, analytics,
  resources, bookings, dashboard); `components/` shared UI built on shadcn/ui primitives.
- Server state lives only in TanStack Query; filters live in the URL so views are shareable.
- Charts follow one palette, one axis, a visible legend for multiple series and a "Table" toggle
  on every chart so values never depend on colour or hover.

## Background work

`jobs/lifecycle.ts` runs every 5 minutes (disabled in demo mode and tests): approved bookings that
ended become `COMPLETED`; pending requests that reached their start time are `REJECTED` ("not
reviewed in time"); displaced bookings that reached their start time are `CANCELLED`. Each change
uses the same conditional update as user actions and is audited.

## Observability

- `pino` JSON logs with a request id per request (`X-Request-Id` echoed to the client and
  included in every error body).
- `GET /api/health` pings the database and returns `503` when it is unreachable.
- OpenAPI 3.1 document at `/api/openapi.json`, Swagger UI at `/api/docs`.
