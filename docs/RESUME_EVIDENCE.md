# Resume evidence

Every claim below is backed by something in this repository that an interviewer can open or
run. Numbers come from runs on 2026-12-04 on a local machine (see [BENCHMARKS.md](BENCHMARKS.md))
and from synthetic seed data. Do not present them as production or real-user figures.

It is deployed as a read-only demo at https://intellireserve.onrender.com (free tiers).

**Do not claim** that the project is used by students or a
university, presented anywhere, or built before December 2026.

## Resume entry

**IntelliReserve: Campus Resource Reservation System** · TypeScript, React, Node.js/Express,
MongoDB · *Dec 2026* · https://github.com/IntelliReserve/IntelliReserve

- Built a full-stack room-reservation platform (React 19 + Express 5 + MongoDB, strict TypeScript
  monorepo with shared Zod schemas) with role-based workflows for admins, coordinators and
  faculty across 17 screens.
- Eliminated double booking under concurrency using per-slot locks with a unique compound index
  inside MongoDB transactions; verified with 14 parallel-request tests on a real replica set and
  a stress run where 20 of 20 rounds of 50 simultaneous requests produced exactly one booking.
- Designed atomic, audited priority overrides (preview, mandatory reason and confirmation, never
  silent cancellation) and a deterministic, explainable reallocation ranker (capacity fit,
  floor/building proximity, utilisation fairness) with a total-order tie-break.
- Implemented analytics with precisely defined metrics and CSV export (formula-injection safe),
  plus a 7-day demand forecast evaluated against a moving-average baseline on a chronological
  hold-out by MAE.
- Hardened security: revocable server-side sessions, CSRF defence (SameSite + custom header +
  origin allow-list), rate-limited sign-in, CSP/HSTS, object-level authorisation, immutable audit
  log, read-only public demo mode.
- Wrote 199 Vitest tests (unit, Supertest integration on a real MongoDB replica set, React
  Testing Library) and 7 Playwright end-to-end journeys, run in GitHub Actions; added Docker,
  Render and Vercel deployment configuration.

Shorter variant (3 bullets):

- Built a full-stack campus room-reservation system (React, Express, MongoDB, strict TypeScript)
  with role-based approval workflows, audited priority overrides and explainable reallocation of
  displaced events.
- Prevented double booking with slot-level unique locks inside MongoDB transactions, verified by
  concurrent-request tests on a real replica set (exactly one winner in 20/20 rounds of 50
  simultaneous requests).
- Shipped 199 automated tests plus 7 Playwright journeys in CI, hardened sessions and CSRF, and
  added analytics with a baseline-evaluated demand forecast.

## 30-second pitch

"IntelliReserve is a campus room-booking system I built in TypeScript with React, Express and
MongoDB. The interesting problems were correctness ones. To stop double booking under load, every
booking takes one lock per half-hour slot under a unique index inside a transaction, so two
overlapping requests can never both commit. I tested that with real parallel requests against a
MongoDB replica set. When a high-priority event like a placement talk needs a room that is taken,
an admin has to review and confirm an override, the other event is displaced rather than
cancelled, and its organiser gets a ranked list of alternative rooms with the score breakdown
shown."

## 2-minute explanation

1. **Problem (15 s).** Campus rooms are booked by many departments and clubs. The hard parts are
   simultaneous requests for the same room, important events that must take priority, and
   treating the people who get bumped fairly.
2. **Architecture (25 s).** An npm-workspaces monorepo: a shared package with Zod schemas, the
   booking state machine, priority rules and IST/UTC helpers; an Express 5 API on MongoDB with
   cookie sessions; and a React SPA with TanStack Query. In production one Node service serves
   both, so the session cookie is first-party.
3. **Concurrency (30 s).** Overlap checks race, so time is split into 30-minute slots and each
   booking inserts one lock per slot under a unique `(resource, slot)` index, inside a
   transaction with the booking itself. Status changes use conditional updates on the expected
   current status, so concurrent approve and reject resolve to one outcome. Idempotency keys stop
   retry duplicates. 14 tests and a stress benchmark verify it on a real replica set.
4. **Overrides and reallocation (30 s).** A HIGH or CRITICAL request that conflicts is stored
   without taking slots. An admin previews exactly who would be displaced, gives a reason and
   confirms; one transaction displaces, approves, notifies and audits. The displaced organiser
   sees alternatives that passed hard constraints (capacity, facilities, accessibility, hours,
   free), ranked by a weighted score: capacity fit 40%, floor 20%, building 10%, fairness 30%. The
   breakdown is shown, and the result is deterministic.
5. **Quality (20 s).** 199 Vitest tests, including integration tests on a real database, 7
   Playwright journeys covering the whole override-to-reallocation story, CI, a benchmark harness
   with honest caveats, and security work on sessions, CSRF, rate limiting and audit logging.

## Claim-to-evidence table

| Claim | Evidence (path) | How to verify |
|---|---|---|
| Strict TypeScript monorepo with shared schemas | `tsconfig.base.json` (`strict`), `packages/shared/src/schemas.ts`, imports in `apps/web/src/pages/NewBookingPage.tsx` and `apps/api/src/modules/bookings/routes.ts` | `npm run typecheck` |
| 17 screens across three roles (plus a not-found page) | `apps/web/src/app/router.tsx`, `apps/web/src/pages/`, `docs/screenshots/` (20 captures, desktop and mobile) | `npx playwright test --project=screenshots` |
| No double booking under concurrency | `apps/api/src/models/slot-lock.ts` (unique index), `modules/bookings/occupancy.ts`, `lib/db.ts` (`withTransaction`) | `npm run test -w @intellireserve/api -- --project integration` → `concurrency.test.ts` (14 tests) |
| 20/20 contention rounds, exactly one winner | `apps/api/bench/run.ts`, `docs/benchmarks/latest.json` → `bookingContention` | `npm run bench` |
| Optimistic concurrency for transitions | `apps/api/src/modules/bookings/transition.ts` | concurrency tests "approves … exactly once", "approve and reject … exactly one decision" |
| Idempotent creation | `models/booking.ts` (partial unique index), `modules/bookings/service.ts` | `bookings.test.ts`, `concurrency.test.ts` |
| Atomic, audited overrides; never silent | `modules/bookings/override.ts`, `pages/OverrideReviewPage.tsx` | `override-reallocation.test.ts`; E2E journey 4 |
| Deterministic explainable ranking | `modules/reallocation/ranking.ts`, `docs/REALLOCATION_ALGORITHM.md` | `ranking.test.ts` (24 tests); E2E journey 5 |
| Precisely defined analytics, CSV export safe from formula injection | `modules/analytics/service.ts`, `csv.ts`, `docs/API_DOCUMENTATION.md` | `analytics-lifecycle.test.ts`, `csv.test.ts` |
| Forecast vs baseline, chronological split, MAE | `modules/forecast/model.ts` | `model.test.ts`; Analytics screen |
| Security controls | `docs/SECURITY.md`, `middleware/csrf.ts`, `middleware/auth.ts`, `modules/auth/routes.ts`, `app.ts` (helmet) | `auth.test.ts` (18), `rbac.test.ts` (17) |
| Immutable audit log | `models/audit-log.ts` | `analytics-lifecycle.test.ts` "refuses updates and deletes" |
| Read-only public demo | `middleware/demo.ts`, `render.yaml` | `auth.test.ts` "allows sign-in and reads but blocks every write" |
| 199 Vitest tests + 7 Playwright journeys | `docs/TESTING.md` | `npm test`; `cd apps/web && E2E_START_STACK=1 npx playwright test --project=flows` |
| CI | `.github/workflows/ci.yml` | GitHub Actions tab of the repository (passing since the first push) |
| Docker / Render / Vercel config | `Dockerfile`, `docker-compose.yml`, `render.yaml`, `apps/web/vercel.json` | Docker files not built locally (no Docker installed); the production Node build was smoke-tested |
| Benchmarks with caveats | `docs/BENCHMARKS.md`, `docs/benchmarks/latest.json` | `npm run bench` |

## Things to say carefully

- "Tested with concurrent requests on a real MongoDB replica set" is accurate.
  "Load-tested in production" is not.
- Forecast accuracy is on **synthetic** data generated with a weekly pattern; it demonstrates the
  evaluation method, not real-world accuracy.
- Throughput numbers are from one local process with the load generator in the same process.
- The reference repositories were studied for concepts; no code was copied.
