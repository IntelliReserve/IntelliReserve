# Database design

MongoDB 7 (replica set, required for multi-document transactions), accessed through Mongoose 8.
Indexes are declared on the schemas and created explicitly at start-up with `syncIndexes()`
(`autoIndex` is off). All instants are UTC `Date`s.

## Collections

```mermaid
erDiagram
  DEPARTMENT ||--o{ USER : "members"
  DEPARTMENT ||--o{ BOOKING : "files"
  BUILDING ||--o{ RESOURCE : "contains"
  RESOURCE ||--o{ BOOKING : "reserved by"
  RESOURCE ||--o{ MAINTENANCE_BLOCK : "blocked by"
  RESOURCE ||--o{ SLOT_LOCK : "occupied slots"
  BOOKING ||--o{ SLOT_LOCK : "holds"
  MAINTENANCE_BLOCK ||--o{ SLOT_LOCK : "holds"
  USER ||--o{ BOOKING : "requests"
  USER ||--o{ NOTIFICATION : "receives"
  USER ||--o{ AUDIT_LOG : "acts"
  BOOKING |o--o| BOOKING : "reallocatedFrom / reallocatedTo"
```

| Collection | Purpose and notable fields |
|---|---|
| `departments` | `code` (unique, upper-case), `name` |
| `buildings` | `code` (unique), `name`, `wings[]`, `floors`, `position {x, y}` in metres (used for inter-building distance) |
| `resources` | `code` (unique), `name`, `type` (classroom, seminar hall, lab, auditorium, meeting room), `building`, `wing`, `floor`, `capacity`, `facilities[]`, `accessibility {wheelchairAccessible, hearingLoop, notes}`, `operatingHours {open, close, days[]}` (IST), `status` ACTIVE / MAINTENANCE / INACTIVE, `statusReason` |
| `users` | `email` (unique, lower-case), `passwordHash` (bcrypt), `role`, `department`, `isActive`, `isDemo`, `sessionVersion`, `lastLoginAt` |
| `bookings` | see below |
| `slot_locks` | one document per occupied 30-minute slot: `resource`, `slot` (UTC start of the slot), `kind` BOOKING / MAINTENANCE, `booking` or `maintenance` |
| `maintenance_blocks` | `resource`, `start`, `end`, `reason`, `status`, `createdBy`, cancellation fields |
| `notifications` | `user`, `type`, `title`, `message`, `booking`, `readAt` |
| `audit_logs` | `actor`, `actorRole`, `action`, `entityType`, `entityId`, `reason`, `before`, `after`, `requestId`, `createdAt`; append-only |
| `sessions` | express-session documents managed by connect-mongo, TTL-indexed on expiry |
| `app_meta` | `{ key: 'dataset', synthetic: true, … }` written by the seed so the UI can label synthetic data |

### `bookings`

| Field | Notes |
|---|---|
| `reference` | unique human-friendly id, e.g. `IR-7F3K2Q9A` (crypto-random, unambiguous alphabet) |
| `resource`, `department`, `requestedBy` | references |
| `title`, `purpose`, `attendees`, `requiredFacilities[]`, `accessibilityRequired` | request details |
| `priority`, `priorityJustification` | NORMAL / HIGH / CRITICAL; justification required for non-admin HIGH |
| `status` | PENDING, APPROVED, REJECTED, CANCELLED, COMPLETED, DISPLACED, REALLOCATED |
| `start`, `end` | UTC instants aligned to 30-minute slots |
| `holdsSlots` | whether this booking currently owns slot locks |
| `isOverrideRequest`, `conflictsWith[]` | override requests are stored without locks until authorised |
| `decidedBy`, `decidedAt`, `decisionReason` | approval / rejection metadata |
| `displacedBy`, `displacedAt`, `statusBeforeDisplacement` | set when an override or maintenance displaces the booking |
| `reallocatedTo`, `reallocatedFrom` | links between the displaced booking and its replacement |
| `idempotencyKey` | client-supplied key, unique per booking when present |
| `history[]` | `{at, from, to, by, reason}` for every transition |

## Indexes and the queries they serve

| Collection | Index | Serves |
|---|---|---|
| `slot_locks` | `{resource: 1, slot: 1}` **unique** | the concurrency guarantee; also "locks for resource R in [start, end)" |
| `slot_locks` | `{booking: 1}` partial (booking is an ObjectId) | releasing a booking's locks |
| `slot_locks` | `{maintenance: 1}` partial | releasing a maintenance block's locks |
| `slot_locks` | `{slot: 1}` | availability across all resources for a day/week |
| `bookings` | `{reference: 1}` unique | lookup by reference |
| `bookings` | `{requestedBy: 1, idempotencyKey: 1}` unique, partial (key is a string) | idempotent creation |
| `bookings` | `{requestedBy: 1, start: -1}` | "my bookings" |
| `bookings` | `{department: 1, start: -1}` | department views and analytics |
| `bookings` | `{status: 1, start: 1}` | approval queue, lifecycle sweep, dashboards |
| `bookings` | `{resource: 1, start: 1}` | resource schedule, utilisation |
| `bookings` | `{createdAt: 1}` | request-volume analytics |
| `resources` | `{code: 1}` unique; `{status, type, building, code}`; `{capacity: 1}` | directory filters, candidate search |
| `users` | `{email: 1}` unique; `{role, isActive}`; `{department: 1}` | sign-in, admin lists, notifying admins |
| `maintenance_blocks` | `{resource, start}`; `{status, end}` | schedules, active-now dashboard count |
| `notifications` | `{user, createdAt: -1}`; `{user, readAt}` | inbox, unread badge |
| `audit_logs` | `{createdAt: -1}`; `{entityType, entityId, createdAt: -1}`; `{actor, createdAt: -1}`; `{action, createdAt: -1}` | audit log filters |

## Why slot locks instead of interval queries

An overlap check (`start < reqEnd && end > reqStart`) is correct as a query but cannot be enforced
by a MongoDB index, so two concurrent transactions could both see "no overlap" and both insert.
Discretising time into 30-minute slots turns overlap into equality on `(resource, slot)`, which a
unique index *can* enforce. The cost is one small document per slot (a 3-hour booking writes 6),
which is cheap at campus scale: the demo dataset has 2,316 bookings and 6,739 locks. The full
argument is in [BOOKING_CONCURRENCY.md](BOOKING_CONCURRENCY.md).

Completed bookings keep their locks as history; cancelled, rejected and displaced bookings release
theirs in the same transaction that changes their status.

## Immutability of the audit log

`audit_logs` documents are only ever inserted. The schema registers `pre` hooks that throw on
Mongoose's query-level update, replace and delete operations (`updateOne`, `updateMany`,
`findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`,
`findOneAndReplace`), the service layer only ever calls `create`, and the API exposes no endpoint
that changes entries. An integration
test asserts that updates and deletes are rejected. A database administrator with direct access
can still change the collection; true tamper evidence would need hash chaining or an external
append-only store (listed as a limitation).

## Data lifecycle

- Resources are never deleted: they are deactivated (`INACTIVE`) or put into `MAINTENANCE`, so
  historical bookings keep valid references.
- Users are deactivated, not deleted; deactivation bumps `sessionVersion`, which ends their
  sessions on the next request.
- Sessions expire through a TTL index (default 12 hours, rolling).
