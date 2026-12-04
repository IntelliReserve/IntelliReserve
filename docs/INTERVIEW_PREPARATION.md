# Interview preparation

Questions an interviewer is likely to ask about IntelliReserve, with answers grounded in the
code. File references let you open the exact implementation during a screen-share.

## Overview and scope

**1. What is IntelliReserve, in one sentence?**
A campus room-reservation system where coordinators request rooms, administrators approve them,
high-priority events can displace lower-priority ones only through an audited override, and
displaced organisers get a deterministic, explainable ranking of alternative rooms.

**2. Who uses it and what can each role do?**
Admins manage the catalogue, users, approvals, overrides, maintenance, analytics and the audit
log. Coordinators search availability, book for their own department, track and cancel their
bookings, and accept alternatives when displaced. Faculty have read-only access to rooms and
schedules. Roles are enforced in the API (`requireRole`, object-level checks); the UI only
mirrors them.

**3. What was the hardest part?**
Making booking safe under concurrency and making every multi-step operation atomic, especially
the override (displace N bookings, take their slots, approve the request, notify, audit), so
that a failure or a concurrent change at any step leaves nothing half-done.

**4. Is it used by a real university?**
No. It is a portfolio project with synthetic demo data, built from scratch in December 2026 after
studying two public student repositories for concepts ([REFERENCE_ANALYSIS.md](REFERENCE_ANALYSIS.md)).
A read-only public demo runs on Render and Atlas free tiers.

## Concurrency and data integrity

**5. How do you prevent double booking?**
Time is divided into 30-minute slots. A booking that holds a room owns one `slot_locks` document
per slot, and `slot_locks` has a unique index on `(resource, slot)`. The booking and its locks
are inserted in one MongoDB transaction. Two overlapping requests always collide on at least one
`(resource, slot)`, so one of them gets duplicate-key error E11000, its transaction aborts, and
it returns `409 SLOT_CONFLICT` (`apps/api/src/modules/bookings/occupancy.ts`).

**6. Why not just query for overlapping bookings before inserting?**
Check-then-insert is a race: two requests can both see "no overlap" and both insert. An overlap
is a range condition, and MongoDB unique indexes enforce equality, not ranges. Discretising into
slots turns overlap into equality, which the database can enforce under any interleaving.

**7. What does the transaction add if the unique index already prevents duplicates?**
All-or-nothing across documents. A 3-hour booking writes 6 locks plus the booking,
notifications and an audit entry. If the 4th lock collides, the transaction aborts, so no
orphan locks or booking remain. It also makes composite operations (override, reallocation,
maintenance) atomic.

**8. How did you test it?**
Against a real MongoDB 7 replica set (mongodb-memory-server runs a real `mongod`). 14 tests fire
parallel HTTP requests, for example 20 identical requests (exactly one `201`) and concurrent
approve and reject (exactly one decision), and then assert on database state. Two tests inject a
failure mid-transaction and check that nothing survives. The benchmark ran 20 rounds of 50
simultaneous requests for one slot: 20/20 rounds had exactly one winner and 20 bookings were
stored.

**9. What happens when two admins approve and reject the same request at once?**
`transitionBooking` validates the transition with the shared state machine, then applies it with
`findOneAndUpdate({ _id, status: <status we read> })`. Only one conditional update can match
`PENDING`; the other matches nothing, throws `409 CONFLICT`, and its transaction (including any
notification it wrote) rolls back. That is optimistic concurrency control.

**10. How do you handle a client retrying a booking request?**
The web app sends an `Idempotency-Key` per form submission. A unique partial index on
`(requestedBy, idempotencyKey)` stops duplicates; a retry returns the original booking with
`Idempotent-Replayed: true`. If two retries race, the loser hits the idempotency index or its
sibling's locks and is answered with the winner's booking.

**11. Why do PENDING requests hold slots?**
First come, first served. A coordinator should not see "available", submit, and later lose the
room because someone who asked later was approved first. Rejection or cancellation releases the
slots in the same transaction.

**12. What are the downsides of slot locks?**
More documents (one per half hour), a fixed 30-minute granularity, and latency under extreme
contention for one slot because losing transactions abort. For campus room booking all three are
acceptable; the demo dataset has 6,739 locks for 2,316 bookings.

**13. Why MongoDB and not PostgreSQL?**
The reference project used MongoDB/Mongoose, and the brief asked for it. PostgreSQL could enforce
no-overlap directly with an exclusion constraint on a `tstzrange` (GiST index), which would remove
the need for slot documents. I would mention that as the main alternative.

## Domain logic

**14. Explain the booking state machine.**
`PENDING → APPROVED | REJECTED | CANCELLED | DISPLACED`, `APPROVED → COMPLETED | CANCELLED |
DISPLACED`, `DISPLACED → REALLOCATED | CANCELLED`; the other states are terminal. It lives in
`packages/shared/src/state-machine.ts`, so the client uses `canTransition` to decide which buttons
to show, and the server calls `assertTransition` before every update.

**15. How do priority overrides work?**
A coordinator may request HIGH (with a 20+ character justification); only admins can use
CRITICAL. If the slots are taken and the requester asks for an override, the request is stored
as `PENDING` **without** locks. Nothing is displaced. An admin opens a preview listing exactly
which bookings would be displaced, must give a reason and tick a confirmation, and then one
transaction re-reads the current holders, checks that the request strictly outranks all of them
(equal priority never displaces; maintenance never), marks them `DISPLACED`, takes the slots,
approves the request, notifies everyone and writes the audit entry.

**16. Why "displaced" instead of cancelling the lower-priority booking?**
The brief said never cancel silently, and it is the better user experience: the organiser keeps
their event, sees why it moved, and picks an alternative. Displaced bookings that are not
reallocated before their start time are expired by the lifecycle sweep with an explicit reason.

**17. Walk me through the reallocation ranking.**
First hard constraints filter candidates: same room, inactive, outside opening hours, too small,
missing facilities, not step-free when required, already occupied. Each rejection is counted
and shown. The rest are scored:
`0.40·capacityFit + 0.20·floorProximity + 0.10·buildingProximity + 0.30·utilizationFairness`,
where capacityFit = attendees ÷ capacity, floor proximity falls 0.25 per floor in the same
building, building proximity is 1 for the same wing, 0.6 for another wing and up to 0.4 decaying
with distance for another building, and fairness = 1 − 28-day utilisation. Ties are broken by
capacity fit, then fewer seats, then room code, so the order is total and deterministic.

**18. Why not use ML or an LLM for recommendations?**
There is no labelled data on which alternatives people prefer, the decision must be explainable
to the person being displaced, and results must be reproducible and testable. A transparent
weighted score meets all three. Every component is shown in the UI.

**19. How did you choose the weights?**
By reasoning about failure modes, not by fitting data: a badly sized room is the most visible
failure (40%), spreading load prevents always choosing the same room (30%), and location splits
30% so that moving floors in the same building matters more than the coarse building factor.
They are constants in one place with unit tests, so changing them is a deliberate decision.

**20. How is utilisation computed, and why minutes instead of booking counts?**
Booked minutes of approved/completed bookings starting in the last 28 days ÷ the room's open
minutes in that window (from its opening hours and days), in one aggregation for all
candidates. Counting bookings would treat a 30-minute and an 8-hour booking the same.

**21. How do you handle time zones?**
Everything is stored as UTC instants. Users enter IST dates and times; the API converts once with
`istToUtc`. Displays use `Intl` with `Asia/Kolkata`, and aggregations group by IST date with
`$dateToString` and `timezone: 'Asia/Kolkata'`. IST has no daylight saving and is UTC+5:30, so IST
half hours align with UTC half hours, which keeps slot boundaries simple. Tests cover IST day
boundaries.

**22. How does the forecast work, and how do you know it is any good?**
The model predicts each day as the mean of past days with the same weekday. It is compared with
a 7-day moving-average baseline on a chronological split (last 14 of 84 days held out, nothing
from the test period used for fitting), scored by MAE. On the seeded data the model beat the
baseline (MAE 2.49 vs 12.26 in one run), but that data was generated with a weekly pattern, so
the result shows the evaluation pipeline works, not real-world accuracy. The UI labels it
synthetic.

**23. How do you make sure analytics numbers are correct?**
Each metric has a written definition ([API_DOCUMENTATION.md](API_DOCUMENTATION.md)), ratios
return `null` instead of dividing by zero, and an integration test builds a small hand-computed
fixture and asserts exact values (`analytics-lifecycle.test.ts`).

## Security

**24. Why cookie sessions instead of JWTs?**
Server-side sessions can be revoked immediately (deactivation, password change, role change)
without a token blacklist, and the HttpOnly cookie is not readable by scripts. The cost is a
session lookup per request, which is cheap here. The session store is MongoDB, which the app
already depends on.

**25. How do you prevent CSRF with cookies?**
Three layers: SameSite=Lax cookies; a required custom header `X-IntelliReserve-CSRF` on every
non-GET request (a cross-origin page cannot set it without a CORS preflight, which only
allow-listed origins pass); and an Origin allow-list check.

**26. How does revoking sessions work?**
Each user has a `sessionVersion` stored in their session at sign-in. Every authenticated request
reloads the user; if the account is inactive or the version differs, the session is destroyed.
Password changes, admin resets and deactivation increment the version.

**27. How do you stop someone guessing passwords or discovering accounts?**
Failed sign-ins are rate-limited per IP + email (successful ones do not count, so a shared lab IP
is fine). Unknown emails and wrong passwords return the same error, and unknown emails still run
a bcrypt comparison so response timing is similar.

**28. How is the public demo protected?**
`DEMO_READ_ONLY=true` makes the API refuse every write except sign-in/out. There is no reset
endpoint; seeding is a CLI command that refuses to wipe a database containing real users without
`--force`. A scheduled GitHub Action can reseed the dedicated demo database weekly using a
secret.

**29. Is the audit log tamper-proof?**
At the application level: entries are written in the same transaction as the change, the model
throws on any update/delete query, and there is no endpoint to change them. It is not
cryptographically tamper-evident; a DBA could edit it. Hash-chaining entries would be the next
step.

## Engineering practice

**30. Why a monorepo with a shared package?**
Zod schemas, enums, the state machine, priority rules and time helpers are defined once. The
booking form validates with the same schema the API uses, so client and server cannot disagree.
npm workspaces keep it simple.

**31. What is your testing strategy?**
A pyramid with the expensive part where the risk is: pure logic (ranking, forecast, rules, state
machine) as unit tests; HTTP-level integration tests against a real replica set for auth, RBAC,
bookings, concurrency, overrides and analytics; RTL tests for client logic; and 7 Playwright
journeys, including the full override → displacement → reallocation story. 199 Vitest tests and
7 E2E journeys pass; CI runs all of them.

**32. How would you scale this?**
The API is stateless apart from the in-memory login limiter, so: move the limiter to a shared
store, run several instances behind a load balancer, keep MongoDB as a replica set (reads for
analytics could go to secondaries), and move the lifecycle sweep to a single scheduled worker so
instances do not all run it. At campus scale a single instance is enough; the local benchmark
handles about 150 booking creations per second in one process.

**33. What would you do differently or add next?**
Recurring bookings (weekly lectures); suggesting alternative *times* as well as rooms; email
notifications; an accessibility audit with axe in CI; hash-chained audit entries; and
PostgreSQL with exclusion constraints if starting fresh without the MongoDB requirement.

**34. What did you learn from the reference project?**
The domain framing (priority overrides, displaced events, suggesting halls, forecasting demand).
Reading its code also showed what to avoid: check-then-insert conflicts, implicit status
changes, ranking that depends on room naming, and a hard-coded session secret. Each became an
explicit design decision here.

**35. How do you know the UI works on mobile?**
Playwright captures all 20 screens at 390×844 as well as desktop. Reviewing those captures
found real bugs that were fixed: dashboard panels overflowing horizontally (grid children
without `min-w-0`) and a clipped first hour label in the day timeline.

**36. What is something that went wrong during development?**
The first seed wiped the database with `dropDatabase()` while the session store was connected,
which removed the sessions TTL index. The fix was to clear collections and re-sync indexes
instead. Another: running unit and integration Vitest projects together failed because they had
different worker settings with the same group order. That was fixed by ordering the groups, and
the whole suite now runs in one command.
