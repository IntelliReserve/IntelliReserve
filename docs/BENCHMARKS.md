# Benchmarks

Run with `npm run bench`. The harness (`apps/api/bench/run.ts`) starts a throwaway single-node
MongoDB replica set, seeds the demo dataset, starts the real Express app on a loopback port, and
drives it over HTTP with Node's `fetch`. Raw results, including machine details, are in
[`benchmarks/latest.json`](benchmarks/latest.json).

## Read this first

- **Local, single machine, loopback.** There is no network hop to the database, no TLS and no
  reverse proxy. The load generator runs **in the same Node process** as the server, so the two
  compete for one event loop. These numbers describe this setup only; they are **not** a claim
  about any hosted deployment or about production capacity.
- **Database**: `mongod` 7.0.24 (from mongodb-memory-server) with WiredTiger in a temporary
  directory on the local disk, majority write concern, transactions as in production.
- **Dataset**: the seeded demo campus: 8 departments, 5 buildings, 29 rooms, 9 users,
  2,316 bookings, 6,739 slot locks, 2,301 audit entries.
- **Machine**: Intel Core i7-12700H (20 logical cores), 16 GB RAM, Windows 11, Node 22.16.0.
- bcrypt cost is lowered to 4 for the harness's sign-ins; login speed is not being measured.
- Recorded 2026-12-04 (IST). Re-running produces similar but not identical figures.

## Correctness under contention

**20 rounds × 50 simultaneous `POST /api/bookings` for the same room and slot** (from 5
coordinator sessions):

| Result | Value |
|---|---|
| `201 Created` | 20 (exactly 1 per round) |
| `409 SLOT_CONFLICT` | 980 |
| Rounds with exactly one winner | **20 / 20** |
| Bookings stored afterwards | 20 |
| Latency p50 / p95 / p99 / max | 247 / 395 / 488 / 491 ms |

Latency is high here by design: 50 transactions on one slot conflict, and losers abort (some are
retried by the driver) before answering `409`. It measures the worst case, not typical traffic.

## Booking creation (no contention)

Each request books a different room/slot, so every request succeeds.

| Scenario | Requests | Throughput | p50 | p95 | p99 |
|---|---|---|---|---|---|
| One at a time (concurrency 1) | 100 | 66 req/s | 14.7 ms | 18.7 ms | 20.4 ms |
| 16 in flight (concurrency 16) | 400 | 149 req/s | 107.4 ms | 118.8 ms | 123.9 ms |

A booking creation is one transaction with a booking insert, one slot-lock insert (the
benchmark books 30-minute slots), notifications for the requester and every admin, and an audit record, all
committed with majority write concern. Going from 1 to 16 concurrent requests roughly doubles
throughput; with client and server sharing one process, this run does not show where the limit
comes from (event loop or database commit latency), and no further claim is made.

## Read endpoints (sequential, after 5 warm-up requests)

| Endpoint | n | p50 | p95 | p99 |
|---|---|---|---|---|
| `GET /api/availability` (1 day, all rooms) | 200 | 10.8 ms | 14.0 ms | 17.0 ms |
| `GET /api/availability` (7 days, all rooms) | 100 | 12.3 ms | 16.4 ms | 20.6 ms |
| `GET /api/dashboard` (admin) | 200 | 11.0 ms | 14.4 ms | 16.1 ms |
| `GET /api/analytics/overview` (30 days) | 100 | 24.4 ms | 28.6 ms | 33.8 ms |
| `GET /api/analytics/forecast` | 100 | 10.8 ms | 12.8 ms | 16.9 ms |
| `GET /api/bookings/:id/alternatives` | 200 | 14.2 ms | 17.0 ms | 18.8 ms |

## Ranking function alone (no I/O)

`rankCandidates` on synthetic candidate lists (filtering + scoring + sorting):

| Candidates | Calls | p50 | p95 | p99 |
|---|---|---|---|---|
| 30 | 2,000 | 0.02 ms | 0.03 ms | 0.06 ms |
| 300 | 1,000 | 0.19 ms | 0.32 ms | 0.64 ms |
| 3,000 | 200 | 2.14 ms | 2.96 ms | 3.13 ms |

Growth is close to linear over this range, consistent with O(n log n). For a real campus (tens
to a few hundred rooms) ranking is negligible next to the database queries that load candidates
and utilisation.

## What is not measured

- Behaviour on the hosted free tier (Render + Atlas M0), which adds network latency and has
  shared, throttled resources.
- Multiple API instances, or load generated from a separate machine.
- Browser rendering performance. The production web bundle is code-split; the largest chunk is
  the charts library (454 kB raw, about 128 kB gzip), loaded only by screens that draw charts (analytics and the admin dashboard’s trend panel).
