# Booking concurrency

**Guarantee:** no two bookings (or a booking and a maintenance block) can ever both hold the same
resource for the same 30-minute slot, whatever the timing of the requests, and every multi-step
change (create, approve, override, reallocate, maintenance) either happens completely or not at
all.

## The problem with "check, then insert"

```
request A: find overlapping bookings → none ─┐
request B: find overlapping bookings → none ─┼─ both pass the check
request A: insert booking ───────────────────┤
request B: insert booking ───────────────────┘  → double booking
```

Overlap (`start < otherEnd && end > otherStart`) is a range condition. MongoDB unique indexes
enforce equality, not "no overlapping ranges", so an overlap check can only be made safe with a
lock or a constraint the database itself enforces.

## The approach: slot locks + a unique index + transactions

1. Time is discretised into 30-minute slots aligned to the half hour (UTC instants; IST is
   UTC+5:30, so IST half hours are also UTC half hours). Bookings must start and end on slot
   boundaries; the API validates this.
2. A booking that occupies a resource owns one `slot_locks` document per slot it covers:
   `{ resource, slot, kind: 'BOOKING', booking }`. Maintenance blocks do the same with
   `kind: 'MAINTENANCE'`.
3. `slot_locks` has a **unique index on `(resource, slot)`**. The second insert of the same pair
   fails with duplicate-key error `E11000`, no matter how the two requests interleave.
4. The booking document and all its locks are written in **one MongoDB transaction**
   (`readConcern: snapshot`, `writeConcern: majority`). If any lock insert fails, the transaction
   aborts and neither the booking nor any of its locks survive, so there are never partial
   holds.

```ts
// apps/api/src/modules/bookings/occupancy.ts (simplified)
await SlotLock.insertMany(slots.map((slot) => ({ resource, slot, kind: 'BOOKING', booking })), {
  session,
  ordered: true,
}); // E11000 → AppError('SLOT_CONFLICT') → transaction aborted
```

`withTransaction` (in `lib/db.ts`) uses the driver's retry loop: it re-runs the callback on
`TransientTransactionError` (such as a write conflict with a concurrent transaction) and retries
the commit on `UnknownTransactionCommitResult`. Every other error aborts and propagates.

### Why requests hold slots while PENDING

A request takes its slots as soon as it is submitted (first come, first served), so a coordinator
is never told "available" and then rejected later because someone else's request was approved
first. Rejecting or cancelling releases the locks in the same transaction as the status change.

## State changes: optimistic concurrency

Every status change goes through `transitionBooking`:

```ts
assertTransition(booking.status, to); // shared state machine
const updated = await Booking.findOneAndUpdate(
  { _id: booking._id, status: booking.status }, // the status we read
  { $set: { status: to, ... }, $push: { history: { from, to, by, reason, at } } },
  { session, new: true },
);
if (!updated) throw new AppError('CONFLICT', 'This booking was changed by someone else …');
```

If two administrators approve and reject the same request at the same moment, both read
`PENDING`, but only one conditional update can match. The other gets `409` and its transaction
rolls back, including any notifications or audit records it had written.

## Idempotent creation

Clients send an `Idempotency-Key` header (the web app generates one per form submission). A
unique partial index on `(requestedBy, idempotencyKey)` means a retried request (double click,
flaky network) cannot create a second booking. A retry returns the original booking with
`Idempotent-Replayed: true`. If two retries race, the loser hits either the idempotency index or
its sibling's slot locks, and is answered with the winner's booking instead of an error.

## Composite operations

| Operation | Inside one transaction |
|---|---|
| Create | read locks in range → insert booking → insert locks (or store an override request without locks) → notifications → audit |
| Approve | conditional `PENDING → APPROVED`; if the request does not hold slots yet (an override request whose conflicts have gone), acquire them |
| Reject / cancel | conditional transition → release locks → notification → audit |
| Authorise override | re-read the slots' current holders → verify the priority strictly outranks all of them and no maintenance is involved → release their locks and mark them `DISPLACED` → acquire the slots for the request → `APPROVED` → notifications → audit |
| Accept alternative | verify `DISPLACED` and the candidate's fit → create the replacement booking → acquire its slots → original `DISPLACED → REALLOCATED` → notification → audit |
| Maintenance | acquire `MAINTENANCE` locks; if bookings hold the slots, fail and list them, or (with explicit confirmation) displace them first |

The override re-reads the current lock holders inside its own transaction rather than trusting
the list shown in the preview, so a booking created between preview and confirmation is either
handled correctly or causes a clean failure.

## Verified by tests against a real replica set

`apps/api/test/concurrency.test.ts` runs against a MongoDB 7.0 single-node replica set started
by `mongodb-memory-server` (real `mongod`, real transactions), firing truly parallel HTTP
requests through Supertest:

- exactly one of 20 identical simultaneous requests succeeds
- concurrent partially-overlapping requests never commit overlapping bookings
- adjacent bookings submitted at the same time are both accepted
- concurrent retries with the same Idempotency-Key create exactly one booking
- concurrent approvals approve exactly once
- a concurrent approve and reject resolve to exactly one decision
- at most one request wins slots released by a cancellation
- only one of two competing HIGH overrides wins the same slot
- state stays consistent when the victim cancels while an override is authorised
- a contested alternative room goes to exactly one displaced booking
- maintenance and a booking never both claim the same slot
- no booking or locks are left behind if a later step of creation fails
- an override rolls back entirely if auditing fails mid-way
- one lock per half hour is stored, keyed by UTC instants

The benchmark ([BENCHMARKS.md](BENCHMARKS.md)) adds a stress check: 20 rounds of 50 simultaneous
requests for the same slot produced exactly one `201` per round (20 total) and 980 `409`s, and
exactly 20 bookings were stored.

## Limitations

- **Granularity is 30 minutes.** Finer granularity would mean more lock documents per booking.
  This is a deliberate trade-off for room booking.
- **Hot-slot latency.** Under heavy contention for one slot, losing transactions abort and some
  retry, so latency grows (p95 about 0.4 s in the benchmark with 50 simultaneous requests on one
  slot). Typical traffic is spread across many rooms and slots.
- **Transactions need a replica set.** Local development uses a single-node replica set
  (`npm run db:start`); MongoDB Atlas clusters, including the free tier, are replica sets.
