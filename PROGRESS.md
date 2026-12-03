# IntelliReserve — Progress Tracker

Living document so work can resume after interruptions. Newest notes at the top of each section.

## Environment (verified 2026-12-04)
- Windows 11, Node 22.16.0, npm 11.4.1, Git 2.49. **No Docker, no system MongoDB.**
- Local MongoDB: `npm run db:start` (mongodb-memory-server replica set `rs0`, MongoDB 7.0.24 binary cached in `node_modules/.cache`, data in `.data/mongo`, port 27117).
- Ports used: API 4100, web 5180, Mongo 27117 (all checked free).

## Phase status
| Phase | Status |
|---|---|
| 1. Scaffolding, shared domain package | done |
| 2. API core: models, auth, RBAC, bookings, slot locks, override, reallocation, maintenance, analytics, forecast | code written, typechecks |
| 3. Seed script | pending |
| 4. API integration + concurrency tests | pending |
| 5. Web app | pending |
| 6. E2E (Playwright), screenshots | pending |
| 7. CI, deployment config | pending |
| 8. Benchmarks | pending |
| 9. Documentation, final report | pending |

## Decisions
- Concurrency: slot-lock collection, unique (resource, slot) index, MongoDB transactions (see docs/BOOKING_CONCURRENCY.md).
- PENDING requests hold slots (first-come). Override requests are stored PENDING without locks until an admin authorises the override.
- Vitest 5.1.2 (4.1.x hit an npm arborist peer-resolution crash; 4.0.x has a moderate advisory).
- Two patch versions of the MongoDB driver (6.20 via Mongoose, 6.22 via connect-mongo); a type cast in app.ts bridges them.

## Next steps
- Seed script, integration tests with MongoMemoryReplSet.
