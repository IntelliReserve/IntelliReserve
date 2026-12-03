# Testing

| Layer | Tool | Where | Tests |
|---|---|---|---|
| Shared domain | Vitest | `packages/shared/src/*.test.ts` | 34 |
| API unit (pure logic) | Vitest | `apps/api/src/**/*.test.ts` | 42 |
| API integration (HTTP + real MongoDB replica set) | Vitest + Supertest + mongodb-memory-server | `apps/api/test/*.test.ts` | 105 |
| Web components and client logic | Vitest + React Testing Library + jsdom | `apps/web/src/**/*.test.{ts,tsx}` | 18 |
| End-to-end user journeys | Playwright (Chrome) | `apps/web/e2e/flows.spec.ts` | 7 |
| Screenshot capture (desktop + mobile) | Playwright | `apps/web/e2e/screenshots.spec.ts` | 4 |

**199 Vitest tests and 7 Playwright journeys, all passing** on 2026-12-04 (Windows 11,
Node 22.16.0). The same commands run in GitHub Actions on Ubuntu 22.04 (`.github/workflows/ci.yml`);
the CI run itself has not happened yet because the repository has not been pushed.

## Commands

```bash
npm test                      # build shared, then shared + API (unit + integration) + web tests
npm run test -w @intellireserve/api -- --project unit         # API unit tests only
npm run test -w @intellireserve/api -- --project integration  # API integration tests only
npm run lint && npm run typecheck
```

End-to-end, against an isolated stack (throwaway database, seeded, single-service server on
port 4190):

```bash
npm run build
cd apps/web && E2E_START_STACK=1 npx playwright test --project=flows
```

or against the running development stack (`npm run db:start`, `npm run seed -- --force`,
`npm run dev:api`, `npm run dev:web`):

```bash
cd apps/web && npx playwright test --project=flows        # reseed before re-running: the journeys change data
npx playwright test --project=screenshots                  # writes docs/screenshots/{desktop,mobile}
```

Playwright uses the locally installed Google Chrome (`channel: 'chrome'`). Set
`PW_CHANNEL=chromium` after `npx playwright install chromium` to use Playwright's own browser
(CI does this).

## Integration tests use a real database

`apps/api/test/global-setup.ts` starts **one MongoDB 7.0 single-node replica set** for the run
(mongodb-memory-server downloads a real `mongod` binary on first use). Each test file connects
to its own randomly named database, so files run in parallel (4 workers) without sharing
state. Transactions, unique indexes and TTL indexes behave exactly as in production; nothing is
mocked at the database layer.

| File | Tests | Covers |
|---|---|---|
| `auth.test.ts` | 18 | sign-in, cookie flags, session fixation, revocation, password change, CSRF, CORS, headers, rate limit, demo read-only |
| `rbac.test.ts` | 17 | role and ownership rules for every action, visibility of bookings, notifications and tentative holds |
| `bookings.test.ts` | 17 | a request holds its slots and is notified and audited, partial overlaps refused but adjacent bookings accepted, past dates and the 120-day horizon, unknown resources, idempotent replay, approve/reject/cancel transitions with slot release and notifications, listing filters |
| `concurrency.test.ts` | 14 | parallel conflicting requests, approvals, overrides, reallocation, maintenance, and rollback on mid-transaction failure (list in [BOOKING_CONCURRENCY.md](BOOKING_CONCURRENCY.md)) |
| `override-reallocation.test.ts` | 15 | override preview, authorisation rules, displacement, never silently cancelling, ranking through the API, accepting alternatives |
| `analytics-lifecycle.test.ts` | 10 | exact metric values on a hand-built fixture, null ratios, range limits, CSV export and formula injection, forecast back-test, lifecycle sweep, audit read-only and immutability, notification read state |
| `resources-maintenance.test.ts` | 9 | resource CRUD and filters (type, capacity, facilities, accessibility, free window), soft deactivation, maintenance conflicts and opt-in displacement, departments/buildings/users integrity rules |
| `seed.test.ts` | 5 | determinism, no timestamps after the seed clock, occupancy invariants (every holding booking has exactly its locks), guided scenario, demo logins |

How a concurrency test creates real parallelism: it fires N independent Supertest requests with
`Promise.all`. Each uses its own HTTP connection and the server handles them concurrently on the
event loop, so their transactions interleave in MongoDB. The assertions check the database
afterwards (for example, exactly one booking and its locks), not only the HTTP responses.

Failure injection: two tests make a step inside the transaction throw (notification insert,
audit insert) and assert that no booking, lock, status change or displacement survives.

## Unit tests

- `ranking.test.ts` (24): every scoring component, hard constraints, weighted sum, tie-break.
- `model.test.ts` (7): day-of-week model, moving-average baseline, chronological split (no
  leakage), MAE, too-short series.
- `rules.test.ts`, `csv.test.ts`, `env.test.ts`: resource-fit rules, CSV escaping,
  configuration validation (weak production secrets rejected).
- Shared package: state machine transitions, priority and override rules, schemas, and time
  conversion including IST day boundaries and slot enumeration.

## Web tests

- `lib/api.test.ts`: query strings, CSRF header only on writes, credentials, error envelopes to
  `ApiError` with field errors, network errors.
- `lib/format.test.ts`: UTC to IST display, percentages, day ranges, relative times.
- `auth/guards.test.tsx`: redirects anonymous users with a return path; role gating.
- `pages/LoginPage.test.tsx`: client validation before any request, generic credential error,
  successful sign-in.
- `components/ReasonDialog.test.tsx`: reason required and trimmed.
- `pages/ReallocationPage.test.tsx`: ranked cards with numeric breakdown and constraint summary,
  accepting an alternative posts the right body, informational mode for non-displaced bookings.

`fetch` is replaced by a small in-test router (`src/test/utils.tsx`); unmatched requests fail
the test.

## End-to-end journeys

`flows.spec.ts` runs in order against a freshly seeded database:

1. a wrong password shows a generic error
2. visiting a protected page redirects to sign-in and back after signing in
3. faculty can view schedules but have no booking actions, the booking page is denied, and the
   API refuses a booking with `403`
4. **guided scenario**: the admin opens the placement-cell override, sees the club booking that
   will be displaced, cannot authorise without a reason **and** explicit confirmation, authorises
   it, and finds the decision with its reason in the audit log
5. **guided scenario**: the club coordinator sees the displacement on their dashboard, compares
   alternatives (AB2-SH3 ranked first with its breakdown), accepts it, and gets an approved
   booking linked to the original
6. a conflicting request is refused with an explanation; the coordinator picks a free room from
   the live list, submits, and an admin approves it
7. the displaced organiser has the notifications

## Not covered by automated tests

- Visual regression (screenshots are captured for review, not compared).
- Accessibility auditing with an automated tool such as axe; the UI uses labelled controls,
  focus rings, `aria-*` on form errors and keyboard-operable components, but no audit tool runs
  in CI.
- Load beyond the benchmark harness ([BENCHMARKS.md](BENCHMARKS.md)).
- Cross-browser runs (Chrome/Chromium only).
