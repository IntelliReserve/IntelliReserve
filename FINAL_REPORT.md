# IntelliReserve: final report

Built from scratch on 2026-12-04; commits on `main` were authored locally with the configured git identity, not backdated. Pushed to
https://github.com/IntelliReserve/IntelliReserve (public) on 2026-12-04 and deployed as a read-only demo at
https://intellireserve.onrender.com (Render free + MongoDB Atlas M0).

## Completed features

| Module | Status | Where |
|---|---|---|
| A. Auth and security | Done: bcrypt, revocable MongoDB sessions, session-id regeneration, `sessionVersion` revocation, CSRF (SameSite + header + origin), failed-login rate limit, helmet/CSP/HSTS, validated config, read-only demo mode | `apps/api/src/modules/auth`, `middleware/`, `docs/SECURITY.md` |
| B. Resources | Done: catalogue (departments, buildings, rooms) CRUD, filters incl. free-for-window, soft deactivation and maintenance status, integrity rules | `modules/resources`, `modules/catalog` |
| C. Booking state machine | Done: shared state machine, conditional transitions with history, UTC storage, IST display, lifecycle sweep | `packages/shared/src/state-machine.ts`, `modules/bookings` |
| D. Concurrency-safe slot locks | Done: unique `(resource, slot)` index + transactions + idempotency keys; 14 concurrent tests on a real replica set | `modules/bookings/occupancy.ts`, `docs/BOOKING_CONCURRENCY.md` |
| E. Priority and overrides | Done: NORMAL/HIGH/CRITICAL by role; override requests hold no slots; admin preview, reason and confirmation; atomic, audited; never silently cancels | `modules/bookings/override.ts` |
| F. Reallocation | Done: hard constraints + weighted score (40/20/10/30) + total-order tie-break; acceptance is transactional | `modules/reallocation`, `docs/REALLOCATION_ALGORITHM.md` |
| G. Calendar | Done: day timeline across rooms and week grid per room, click-to-book | `apps/web/src/features/calendar` |
| H. Analytics | Done: defined metrics, null-safe ratios, CSV export (formula-injection safe, audited), synthetic-data labelling, table view for every chart | `modules/analytics`, `pages/AnalyticsPage.tsx` |
| I. Forecast | Done: day-of-week model vs 7-day moving-average baseline, chronological 70/14-day split, MAE | `modules/forecast` |
| J. Notifications and audit | Done: notifications written in-transaction, unread counts; append-only audit log with before/after and reasons | `modules/notifications`, `modules/audit`, `models/audit-log.ts` |
| UI | Done: 17 screens + not-found, responsive (desktop and mobile captures reviewed), role-aware navigation | `apps/web/src/pages`, `docs/screenshots` |
| Seed | Done: deterministic synthetic campus (29 rooms, 9 users, 2,316 bookings), guided placement-drive scenario, maintenance displacement scenario, dataset flagged synthetic | `apps/api/src/seed` |
| Tooling | Done: ESLint (0 warnings), Prettier, GitHub Actions CI, isolated E2E stack, Dockerfile, docker-compose, render.yaml, vercel.json, weekly demo reseed workflow | root, `.github/workflows`, `scripts/` |
| Docs | Done: README, CLAUDE.md and 13 documents in `docs/` | `docs/` |

## Test results (2026-12-04, Windows 11, Node 22.16.0)

| Suite | Result |
|---|---|
| `npm run lint` | pass, 0 errors, 0 warnings |
| `npm run typecheck` | pass |
| Shared package (Vitest) | 34 / 34 passed |
| API unit + integration (Vitest, real MongoDB 7.0.24 replica set) | 147 / 147 passed (42 unit, 105 integration) |
| Web (Vitest + React Testing Library) | 18 / 18 passed |
| Playwright user journeys (isolated stack, `E2E_START_STACK=1`) | 7 / 7 passed |
| Playwright screenshot capture (desktop + mobile) | 4 / 4 passed, 40 images |
| `npm run build` | pass |
| `npm audit` | 0 vulnerabilities |
| Production build smoke test (`NODE_ENV=production`, `SERVE_WEB=true`, compiled server) | health, SPA routing, assets, CSP, sign-in and demo write-block verified with curl |

**Benchmarks** (local, single process, loopback; see caveats in `docs/BENCHMARKS.md`): 20/20
contention rounds of 50 simultaneous requests produced exactly one booking; booking creation
p50 14.7 ms sequential and 66 req/s, 149 req/s at concurrency 16; read endpoints p50 11–25 ms.

## Issues found and fixed during verification

- Mobile dashboard panels overflowed horizontally (grid children without `min-w-0`).
- First hour label in the day timeline was clipped.
- After an explicit sign-out, the next user was sent back to the previous user's page.
- Running API unit and integration test projects together failed (Vitest group ordering).
- A department could be deleted while bookings referenced it.
- Seeded approvals could be timestamped after the seed time (future audit entries).
- Earlier (see commit history): session store used the wrong database name, successful sign-ins
  counted toward the rate limit, seeding dropped the sessions TTL index, dashboard maintenance
  count and "starting soon" were wrong, and the seed was non-deterministic.

## Known limitations

- **Public demo is read-only and on free tiers**: it sleeps when idle (slow first load), and its
  dates age until reseeded. CI passed on the first
  push (GitHub Actions run 47275451312: 34 + 147 + 18 Vitest tests, 7/7 Playwright journeys on
  Ubuntu 22.04).
- **Docker files are untested**: Docker is not installed on this machine. The equivalent Node
  production build was tested.
- `apps/web/vercel.json` contains a placeholder (`REPLACE-WITH-YOUR-RENDER-SERVICE`) that must be
  set if the optional Vercel frontend is used. The recommended setup (Render single service)
  does not need it.
- Forecast accuracy is measured on synthetic data generated with a weekly pattern; it validates
  the method, not real-world accuracy.
- Benchmarks are local and single-process; no hosted-environment measurements exist.
- 30-minute booking granularity; no recurring bookings; alternatives are offered for the same
  time only; no email notifications or self-service password reset; no MFA.
- Login rate-limit counters are in memory (per process).
- Audit-log immutability is enforced by the application, not cryptographically.
- No automated accessibility audit (axe) or visual-regression comparison; Chrome only in E2E.
- Seeded dates are relative to the seed day; the demo should be reseeded periodically (a
  workflow is provided).

## Remaining manual steps (for you)

1. ~~Choose a licence~~ **Done:** MIT (`LICENSE`).
2. ~~Push to GitHub~~ **Done:** public repository `IntelliReserve/IntelliReserve`; CI passing.
3. ~~Deploy~~ **Done:** https://intellireserve.onrender.com (Render free web service + Atlas M0,
   seeded 2026-12-04, `DEMO_READ_ONLY=true`); verified health, headers, cookie flags, sign-in,
   write block and origin check.
4. ~~Weekly demo reseed~~ **Done:** secret `DEMO_MONGODB_URI` set; manual run on 2026-12-04 passed;
   runs every Monday 02:00 IST.
5. Optional: if you use Vercel, set the Render host in `apps/web/vercel.json`.
6. Review `docs/RESUME_EVIDENCE.md` (repository and demo links are filled in).

## Local processes

During development these were started from this workspace and are stopped at the end of the
session: the dev MongoDB on 27117, the API on 4100 and Vite on 5180. Restart with the commands
in the README.
