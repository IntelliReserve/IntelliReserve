# Reallocation algorithm

When a booking is displaced (by an authorised priority override or by maintenance), IntelliReserve
ranks alternative rooms for the same time window. The ranking is **deterministic** (same inputs,
same order), **explainable** (every component is shown in the UI) and uses **no LLM or learned
model**. The code is in `apps/api/src/modules/reallocation/ranking.ts` (pure functions) and
`service.ts` (data loading).

Nothing is moved automatically. The organiser of the displaced booking (or an administrator)
compares the candidates and accepts one; the move is then a single transaction
([BOOKING_CONCURRENCY.md](BOOKING_CONCURRENCY.md)).

## Step 1: hard constraints (filter)

Each candidate resource is checked in this fixed order; the first violation rejects it and is
counted in `rejectedByConstraint` (shown as "9 rooms checked, 2 eligible: 4 too small, …").

| Constraint | Rejects when |
|---|---|
| `SAME_RESOURCE` | it is the room the booking was displaced from |
| `STATUS` | the room is not `ACTIVE` (inactive and maintenance rooms are already excluded by the candidate query) |
| `OPERATING_HOURS` | the window is outside the room's opening hours or falls on a closed day |
| `CAPACITY` | capacity < attendees |
| `FACILITIES` | any required facility is missing |
| `ACCESSIBILITY` | step-free access is required and the room is not wheelchair accessible |
| `OCCUPIED` | any 30-minute slot in the window is already locked (booking or maintenance) |

The same `checkResourceFit` rules are used when a booking is created, so a room offered as an
alternative is always one the booking could have been made in.

## Step 2: score (rank)

Every component is in [0, 1]. The weights are fixed and sum to 1.

```
score = 0.40 · capacityFit + 0.20 · floorProximity + 0.10 · buildingProximity + 0.30 · utilizationFairness
```

| Component | Formula | Rationale |
|---|---|---|
| **capacityFit** (40%) | `attendees / capacity` (0 if the room is too small; already filtered) | Prefer the smallest room that fits, leaving big halls free for big events. Larger rooms lose score in proportion to wasted seats. |
| **floorProximity** (20%) | same building: `1 − min(|Δfloor|, 4) / 4`; other building: 0 | Attendees should not have to move far from where they expected to be. |
| **buildingProximity** (10%) | same building and wing: 1; same building, other wing: 0.6; other building: `0.4 · (1 − min(d, 800 m) / 800 m)`, where `d` is the straight-line distance between building positions | Same-building moves are much better than any cross-campus move; between buildings, nearer is better. |
| **utilizationFairness** (30%) | `1 − utilisation`, where utilisation = booked minutes of `APPROVED`/`COMPLETED` bookings starting in the last 28 days ÷ the room's open minutes in that window (capped at 1) | Spread load to under-used rooms instead of always choosing the same popular one. |

Each component and weighted contribution is rounded to 6 decimals, so floating-point noise
cannot decide a tie.

### Tie-break (total order)

1. higher score
2. higher capacityFit
3. fewer seats
4. resource code (lexicographic)

Two different resources never compare equal, so the output order is fully deterministic.
Complexity is O(n log n) in the number of candidates; utilisation for all candidates comes from
a single aggregation.

## Worked example (seeded guided scenario)

The Coding Club's hackathon kickoff (110 attendees; projector and PA system; no step-free
requirement) was booked in **AB2-SH2** (Academic Block 2, wing B, floor 1). An administrator
authorises the placement cell's HIGH-priority override for the same hall and time, which
displaces the club's booking. Output of `GET /api/bookings/:id/alternatives` on the seeded
database (values depend on the seed date through the 28-day utilisation window):

27 rooms checked, 3 eligible. Rejected: 21 too small, 1 missing facilities, 1 already booked,
1 original room.

| Rank | Room | Seats | capacityFit | floor | building | fairness (util.) | Score |
|---|---|---|---|---|---|---|---|
| 1 | AB2-SH3 (AB2, wing A, floor 3) | 130 | 0.846 → 0.338 | 0.5 → 0.100 | 0.6 → 0.060 | 0.923 (7.7%) → 0.277 | **0.776** |
| 2 | CC-MINI (Convention Centre, floor 1) | 250 | 0.440 → 0.176 | 0 → 0 | 0.245 → 0.024 | 0.870 (13.0%) → 0.261 | **0.461** |
| 3 | CC-AUD (Convention Centre, floor 0) | 600 | 0.183 → 0.073 | 0 → 0 | 0.245 → 0.024 | 0.894 (10.6%) → 0.268 | **0.366** |

(`component → weighted contribution`.) Checking rank 1 by hand:
`110/130 = 0.846`; floors 1 and 3 are 2 apart, so `1 − 2/4 = 0.5`; same building, different
wing, so `0.6`; utilisation 7.65%, so `0.923`. Then
`0.4·0.846 + 0.2·0.5 + 0.1·0.6 + 0.3·0.923 = 0.338 + 0.100 + 0.060 + 0.277 = 0.776`.

The Playwright journey `guided scenario: the displaced club accepts the top-ranked alternative`
checks that AB2-SH3 is shown first, marked "Best match", with the numeric breakdown, and that
accepting it creates an `APPROVED` booking linked to the original.

## Why these weights

- **Capacity fit is the largest single factor** because a badly sized room is the most visible
  failure: too small is impossible (filtered), and far too large wastes a scarce hall.
- **Fairness is next (30%)**: without it the algorithm would keep sending displaced events to the
  same well-located rooms. Displacements are rare, so this is a gentle nudge rather than a
  balancing system.
- **Location totals 30%**, split so that floor changes within a building (20%) matter more than
  the building component (10%). The building component mostly separates same-building moves from
  cross-campus moves.

The weights are constants in one place (`WEIGHTS`) and are covered by unit tests. Changing them
is a product decision; the tests document the current behaviour.

## Tests

`ranking.test.ts` (24 unit tests) covers that the weights sum to 1, each component's formula and
edge cases (rooms that are too small or invalid inputs, the 4-floor and 800 m caps, clamping of
utilisation), the hard constraints including boundary cases (exactly at capacity, closing exactly
at the end time), the documented weighted sum, the deterministic tie-break, and per-constraint
rejection counts. Integration tests in `override-reallocation.test.ts` check the exact
`rejectedByConstraint` breakdown and the ranking order through the API, accepting an
alternative, and that a contested alternative goes to exactly one displaced booking.

## Limitations

- Straight-line distance between building centres approximates walking distance.
- Utilisation is backward-looking (28 days); it does not account for bookings already scheduled
  in the future.
- Alternatives are only offered at the same time; suggesting other times for the same room is
  not implemented.
