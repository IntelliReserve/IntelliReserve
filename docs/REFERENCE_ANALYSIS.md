# Reference analysis

IntelliReserve was designed after studying two public repositories from the
**Campus-ResourceManager** GitHub organisation:

- https://github.com/Campus-ResourceManager/Frontend (studied at commit `80ef03d`, 16 Apr 2026)
- https://github.com/Campus-ResourceManager/Backend (studied at commit `ce0569d`, 12 Mar 2026)

They were cloned read-only into a temporary folder outside this repository and used **for
concepts only**. Neither repository has a licence file, so no code, text, data, images or
branding were copied. Nothing was modified in or pushed to either repository. Thanks to their
authors: the problem framing (priority overrides, displaced bookings, suggesting alternative
halls, demand forecasting) came from their work.

## What the reference system does

| Area | Reference implementation (as observed) |
|---|---|
| Stack | React 18 + Vite + Tailwind/Radix (JavaScript), Express + Mongoose (JavaScript), a separate Python service for forecasting |
| Roles | Admin, coordinator (books on behalf of faculty), faculty |
| Booking states | `pending`, `approved`, `rejected`, `reallocation_pending` |
| Conflict check | `hasConflictForResource` queries overlapping `pending`/`approved` bookings, then the booking is created in a separate step |
| Priority | Normal / High / Critical; per-faculty "priority score" credits with penalties for exceeding a quota |
| Override | A coordinator can submit a conflicting request flagged as an override; on approval the displaced booking is moved to reallocation and an admin sends suggestions |
| Reallocation | `findAlternativeHalls`: classrooms in one hard-coded block, room position parsed from the room name, score = 0.5·capacity + 0.3·proximity + 0.2·(1 / (1 + approved bookings in last 7 days)), top 3 |
| Forecasting | Facebook Prophet model trained in Python, stored as a pickled model file, called from Node |
| Analytics | Aggregation routes for usage summaries, Chart.js on the client |
| Auth | express-session with a MongoDB store |
| Tests | Two Jest files covering the auth controller and auth middleware |

## Observations that shaped IntelliReserve

These are engineering observations about a student project, written to explain design
choices. They are not a criticism of its authors.

1. **Check-then-insert race.** The overlap query and the insert are separate operations with no
   transaction or unique constraint, so two simultaneous requests can both pass the check and
   both be stored. *IntelliReserve:* one `SlotLock` document per 30-minute slot with a unique
   `(resource, slot)` index, written inside a MongoDB transaction together with the booking
   ([BOOKING_CONCURRENCY.md](BOOKING_CONCURRENCY.md)), verified by 14 concurrency tests against a
   real replica set.
2. **Implicit state changes.** Status is a free string updated in place; a displaced booking is
   eventually marked rejected. *IntelliReserve:* an explicit state machine shared by API and
   client, conditional updates on the expected current status, a `DISPLACED` state that is never
   silently cancelled, and a per-booking history.
3. **Reallocation tied to one building and room naming.** Proximity was derived by parsing room
   names, candidates were limited to one block, and capacity fit penalised larger rooms and
   smaller rooms symmetrically. *IntelliReserve:* resources carry building, wing, floor and
   building coordinates; hard constraints (capacity, facilities, accessibility, opening hours,
   occupancy, status) filter first; four documented components with fixed weights rank the rest;
   a total-order tie-break makes results deterministic
   ([REALLOCATION_ALGORITHM.md](REALLOCATION_ALGORITHM.md)).
4. **Utilisation measured in booking counts.** One long event and one short event counted the
   same. *IntelliReserve:* booked minutes divided by open minutes over a 28-day window.
5. **Forecasting through a separate Python model artefact.** *IntelliReserve:* a transparent
   day-of-week mean model in TypeScript, evaluated against a 7-day moving-average baseline on a
   chronological hold-out with MAE, and labelled as synthetic when the data is seeded.
6. **Configuration and repository hygiene.** A hard-coded session secret, `secure: false` cookies,
   and committed virtual-environment and bytecode files were observed. *IntelliReserve:* validated
   environment configuration that refuses weak secrets in production, Secure/HttpOnly/SameSite
   cookies, `.env` never committed.
7. **Limited automated tests.** *IntelliReserve:* 198 Vitest tests (shared, API unit and
   integration, web components) plus 7 Playwright user journeys, all run in CI.

## What IntelliReserve deliberately does differently

- TypeScript (strict) end to end with a shared package for schemas, enums, the state machine,
  priority rules and time helpers, so the client and server cannot drift apart.
- Override requests never displace anything until an administrator previews the impact, gives a
  reason and confirms; the whole change is one transaction with audit records.
- Coordinators book for their own department; the reference "faculty credit" scheme was not
  reproduced. Fairness is instead expressed through the utilisation component of reallocation.
- A read-only public demo mode rather than shared writable demo data.
- Times are stored in UTC and always shown in IST (Asia/Kolkata).
