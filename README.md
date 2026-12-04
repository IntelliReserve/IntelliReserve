# IntelliReserve

[![CI](https://github.com/IntelliReserve/IntelliReserve/actions/workflows/ci.yml/badge.svg)](https://github.com/IntelliReserve/IntelliReserve/actions/workflows/ci.yml)

**Intelligent Campus Resource Reservation System**: book seminar halls, classrooms and labs
without double bookings, let high-priority events take precedence only through an audited
override, and give displaced organisers a ranked, explainable list of alternative rooms.

![Admin dashboard](docs/screenshots/desktop/02-dashboard-admin.png)

**Live demo (read-only):** https://intellireserve.onrender.com · sign in with `admin@intellireserve.dev`,
`clubs@intellireserve.dev` or `faculty@intellireserve.dev`, password `Demo@12345`. Hosted on free tiers,
so the first load after a quiet period can take up to a minute.

> Portfolio project built in December 2026. All data in the demo is **synthetic**; the public demo
> refuses changes. Run it locally to try the full workflow ([docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md)).

## Highlights

- **No double booking under concurrency.** Each booking takes one lock per 30-minute slot under a
  unique `(resource, slot)` index, inside a MongoDB transaction. Verified with 14 parallel-request
  tests on a real replica set and a stress run (exactly one winner in 20/20 rounds of 50
  simultaneous requests). [How it works](docs/BOOKING_CONCURRENCY.md)
- **Explicit booking state machine** shared by client and server; transitions are conditional
  updates, so concurrent approve, reject and cancel resolve to exactly one outcome.
- **Priority overrides that are never silent.** HIGH/CRITICAL requests that conflict wait for an
  admin, who sees exactly what would be displaced and must give a reason and confirm. One
  transaction displaces, approves, notifies and audits.
- **Deterministic, explainable reallocation.** Hard constraints (capacity, facilities,
  accessibility, hours, occupancy), then
  `0.4·capacity fit + 0.2·floor + 0.1·building + 0.3·fairness`, with a total-order tie-break. The
  breakdown is shown to users. [Algorithm](docs/REALLOCATION_ALGORITHM.md)
- **Analytics with exact definitions**, CSV export safe from formula injection, and a 7-day demand
  forecast evaluated against a moving-average baseline on a chronological hold-out (MAE).
- **Security**: revocable cookie sessions, CSRF defence in depth, rate-limited sign-in, CSP, role
  and object-level authorisation, append-only audit log, read-only public demo mode.
  [Details](docs/SECURITY.md)
- **199 Vitest tests + 7 Playwright journeys**, lint and typecheck in CI.
  [Testing](docs/TESTING.md)

## Screens

| | |
|---|---|
| ![Override review](docs/screenshots/desktop/10-override-review.png) | ![Reallocation](docs/screenshots/desktop/11-reallocation.png) |
| Override review: impact, reason and confirmation | Ranked alternatives with score breakdown |
| ![Availability](docs/screenshots/desktop/05-calendar-day.png) | ![Analytics](docs/screenshots/desktop/14-analytics.png) |
| Day availability across rooms | Analytics with table views and forecast |

All 20 captures, desktop and mobile: [docs/screenshots](docs/screenshots).

## Tech stack

| Layer | Choices |
|---|---|
| Web | React 19, TypeScript (strict), Vite, Tailwind CSS 4, shadcn/ui (Radix), TanStack Query, React Router 7, React Hook Form + Zod, Recharts, Lucide |
| API | Node 22, Express 5, TypeScript (strict), Mongoose 8, express-session + connect-mongo, Zod, pino, helmet, OpenAPI 3.1 + Swagger UI |
| Data | MongoDB 7 replica set (transactions) |
| Shared | `packages/shared`: Zod schemas, enums, state machine, priority rules, IST/UTC helpers |
| Testing | Vitest, Supertest, mongodb-memory-server, React Testing Library, Playwright |
| Tooling | npm workspaces, ESLint 9, Prettier, GitHub Actions, Docker, Render / Vercel configs |

## Quick start

Requires Node 22.12+ and npm. No Docker or MongoDB installation needed.

```bash
npm install
cp .env.example .env
npm run db:start            # terminal 1: local MongoDB replica set on 127.0.0.1:27117
npm run seed -- --force     # synthetic demo data
npm run dev:api             # terminal 2: API on http://localhost:4100  (docs at /api/docs)
npm run dev:web             # terminal 3: app on http://localhost:5180
```

Sign in with any demo account, for example `admin@intellireserve.dev`,
`clubs@intellireserve.dev` or `faculty@intellireserve.dev`. The password is `Demo@12345` for all.
Then follow the [demo guide](docs/DEMO_GUIDE.md) through the placement-drive scenario.

## Scripts

| Command | What it does |
|---|---|
| `npm test` | shared + API (unit and integration on a real replica set) + web tests |
| `npm run lint` / `npm run typecheck` | ESLint (zero warnings allowed) / TypeScript across all packages |
| `npm run build` | shared → API → web production builds |
| `npm run test:e2e` | Playwright (see [TESTING.md](docs/TESTING.md) for the isolated-stack mode) |
| `npm run bench` | benchmark harness, writes `docs/benchmarks/latest.json` |
| `npm run seed -- --force` | reset the local database to the demo dataset |

## Project structure

```
packages/shared     domain rules and schemas used by both apps
apps/api            Express API (modules/, models/, middleware/, seed/, bench/, test/)
apps/web            React SPA (pages/, features/, components/, e2e/)
scripts             local replica set, isolated E2E stack
docs                design docs, screenshots, benchmark results
```

## Documentation

| Topic | Document |
|---|---|
| Architecture and request flow | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Collections, indexes, data lifecycle | [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) |
| Double-booking prevention | [BOOKING_CONCURRENCY.md](docs/BOOKING_CONCURRENCY.md) |
| Reallocation ranking | [REALLOCATION_ALGORITHM.md](docs/REALLOCATION_ALGORITHM.md) |
| API conventions, endpoints, metric definitions | [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) |
| Security controls | [SECURITY.md](docs/SECURITY.md) |
| Testing strategy | [TESTING.md](docs/TESTING.md) |
| Benchmarks (with caveats) | [BENCHMARKS.md](docs/BENCHMARKS.md) |
| Deployment (Render + Atlas free tiers) | [DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Demo walkthrough and accounts | [DEMO_GUIDE.md](docs/DEMO_GUIDE.md) |
| Reference projects studied | [REFERENCE_ANALYSIS.md](docs/REFERENCE_ANALYSIS.md) |
| Interview Q&A | [INTERVIEW_PREPARATION.md](docs/INTERVIEW_PREPARATION.md) |
| Resume bullets and evidence | [RESUME_EVIDENCE.md](docs/RESUME_EVIDENCE.md) |

## Acknowledgements

The problem framing was inspired by the student project
[Campus-ResourceManager](https://github.com/Campus-ResourceManager) (Frontend and Backend
repositories), studied for concepts only. IntelliReserve is an independent implementation, and no
code, assets or branding were copied. See [REFERENCE_ANALYSIS.md](docs/REFERENCE_ANALYSIS.md).

## Licence

[MIT](LICENSE) © 2026 Mohammed Suhail Ahmed Khan
