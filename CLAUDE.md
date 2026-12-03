# CLAUDE.md

Guidance for AI coding assistants working in this repository.

## Project

IntelliReserve: campus room reservation. npm-workspaces monorepo, strict TypeScript, ESM.

- `packages/shared`: Zod schemas, enums/constants, booking state machine, priority rules,
  IST↔UTC helpers. Built to `dist/`; **run `npm run build:shared` after changing it** (the API
  and web import the built package).
- `apps/api`: Express 5 + Mongoose 8. `src/modules/<area>/{routes,service}.ts`,
  `src/models`, `src/middleware`, `src/seed`, `bench/`, `test/` (integration).
- `apps/web`: React 19 + Vite + Tailwind 4 + shadcn/ui. `src/pages` (one per screen),
  `src/features` (screen-specific), `src/components/ui` (generated shadcn primitives), `e2e/`.

## Commands

```bash
npm run db:start                 # local replica set, port 27117 (keep running)
npm run seed -- --force          # reset demo data
npm run dev:api                  # port 4100
npm run dev:web                  # port 5180 (proxies /api to 4100)
npm test                         # all Vitest suites (integration tests start their own mongod)
npm run lint && npm run typecheck
cd apps/web && npx playwright test --project=flows   # needs the dev stack and a fresh seed
```

## Invariants: do not break

- **Occupancy** only changes through `acquireSlots` / `releaseBookingSlots` /
  `releaseMaintenanceSlots` (`modules/bookings/occupancy.ts`) **inside `withTransaction`**. Never
  check for overlap with a query and then insert.
- **Status changes** only through `transitionBooking` (`modules/bookings/transition.ts`), which
  validates against the shared state machine and applies a conditional update.
- Multi-step operations (create, approve, override, reallocate, maintenance) write their
  notifications and audit entries **in the same transaction** and must be safe to retry (the
  driver may re-run the callback).
- Overrides never displace without an admin's reason and `confirm: true`; displaced bookings are
  never silently cancelled.
- Audit logs are append-only: only `AuditLog.create` via `recordAudit`.
- Store UTC, display IST. Convert user dates/times with `istToUtc`; group by IST date in
  aggregations with `timezone: TIMEZONE`.
- Every request input is parsed with a Zod schema (prefer shared schemas). Errors are
  `AppError(code, message, details)` and map to HTTP status in `lib/errors.ts`.
- Authorisation is enforced in the API (`requireRole`, `canViewBooking`, `canManageBooking`),
  never only in the UI. Invisible bookings return 404.

## Conventions

- Web server state lives in TanStack Query; filters live in the URL. Mutations invalidate the
  affected query keys (`['bookings']`, `['booking', id]`, `['dashboard']`, `['availability']`, …).
- Charts: palette tokens `--chart-1..5` in fixed order, one axis, a legend for multiple series,
  and a table toggle (`ChartPanel`).
- Tests: integration tests use `test/helpers.ts` (`buildWorld`, `signInAll`, `bookingBody`).
  Concurrency tests must assert on database state, not just responses.
- Never commit `.env`; never add a reset/seed HTTP endpoint; keep `DEMO_READ_ONLY` blocking all
  writes except sign-in/out.
- Do not change committed history; make incremental commits with clear messages.
