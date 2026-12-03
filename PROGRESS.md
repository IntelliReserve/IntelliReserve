# IntelliReserve: progress tracker

Living document so work can resume after interruptions. Final summary: [FINAL_REPORT.md](FINAL_REPORT.md).

## Environment (verified 2026-12-04)

- Windows 11, Node 22.16.0, npm 11.4.1, Git 2.49. **No Docker, no system MongoDB.**
- Local MongoDB: `npm run db:start` (mongodb-memory-server replica set `rs0`, MongoDB 7.0.24,
  binary cached under `node_modules/.cache`, data in `.data/mongo`, port 27117).
- Ports: API 4100, web 5180, preview 5181, Mongo 27117, isolated E2E stack 4190.
- Playwright uses the installed Google Chrome (`channel: 'chrome'`); no browser download.

## Phase status

| Phase | Status |
|---|---|
| 1. Scaffolding, shared domain package | done |
| 2. API core (auth, RBAC, resources, bookings + slot locks, override, reallocation, maintenance, analytics, forecast, audit, notifications) | done |
| 3. Deterministic seed with guided scenario | done |
| 4. API unit + integration + concurrency tests | done: 147 passing |
| 5. Web app (17 screens + not-found) | done |
| 6. Web RTL tests, Playwright journeys, screenshots | done: 18 RTL, 7 journeys, 20 screens × 2 viewports |
| 7. Lint, CI, Docker, Render/Vercel configs | done (CI not yet run: repository not pushed; Docker files not built: no Docker locally) |
| 8. Benchmarks | done: `docs/BENCHMARKS.md`, `docs/benchmarks/latest.json` |
| 9. Documentation, final report | done |

## Decisions

- Concurrency: slot-lock collection, unique `(resource, slot)` index, MongoDB transactions.
- PENDING requests hold slots (first come, first served). Override requests are stored PENDING
  without locks until an admin authorises the override.
- Seed clears collections (not `dropDatabase`) so indexes, including the session TTL, survive;
  `options.now` pins the clock in tests; no timestamp is later than the seed clock.
- Login rate limit counts failed attempts only (`skipSuccessfulRequests`).
- HSTS / `upgrade-insecure-requests` only when cookies are Secure (HTTPS deployments).
- Vitest 5.1.2; API unit and integration projects have distinct `sequence.groupOrder`.
- Two patch versions of the MongoDB driver (Mongoose vs connect-mongo); a type cast in `app.ts`
  bridges them.
- Charts: `features/analytics/chart-theme.ts` holds shared Recharts styling; animations are off
  under `prefers-reduced-motion` (screenshots emulate it).

## How to resume

```bash
npm run db:start                       # terminal 1
npm run seed -- --force
npm run dev:api                        # terminal 2
npm run dev:web                        # terminal 3
npm run lint && npm run typecheck && npm test
cd apps/web && E2E_START_STACK=1 npx playwright test --project=flows   # after npm run build
```

## Remaining (needs the owner)

See "Remaining manual steps" in [FINAL_REPORT.md](FINAL_REPORT.md): licence choice, approving and
pushing to GitHub, deploying on free tiers, and filling in the Vercel proxy host if Vercel is used.
