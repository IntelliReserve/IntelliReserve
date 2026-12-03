# Security

This document lists the threats considered, the controls in place and the tests that cover them.
It describes a student portfolio project; it has not been through an external security review.

## Authentication and sessions

| Control | Implementation |
|---|---|
| Password storage | bcrypt (`bcryptjs`), 12 rounds by default (`BCRYPT_ROUNDS`); only the hash is stored and it is never returned by the API |
| Password policy | 10–128 characters, at least one letter and one digit (shared Zod schema, enforced by the API) |
| No account enumeration | unknown email and wrong password return the same `401 INVALID_CREDENTIALS`, and an unknown email still runs a bcrypt comparison against a dummy hash so timing is similar |
| Brute-force limit | failed sign-ins limited per (IP, email) to `LOGIN_RATE_LIMIT` per 15 minutes (default 10); successful sign-ins do not count, so a shared lab IP is not locked out by normal use |
| Session cookie | `ir.sid`, `HttpOnly`, `SameSite=Lax`, `Secure` when served over HTTPS (`COOKIE_SECURE`, default on in production), rolling 12-hour expiry |
| Session fixation | the session id is regenerated on sign-in |
| Server-side sessions | stored in MongoDB (`sessions`, TTL index), so they can be revoked |
| Revocation | each user has a `sessionVersion`; every authenticated request reloads the user and destroys sessions whose version is stale or whose account is inactive. Bumped on password change, admin password reset and deactivation. Role changes apply on the next request |
| Secrets | `SESSION_SECRET` must be ≥32 characters and not the development default when `NODE_ENV=production`, or the process refuses to start. `.env` is git-ignored; only `.env.example` is committed |

## Authorisation

- **Role checks on the server** for every route (`requireRole`); the web client hides actions the
  user cannot take, but the API is the authority. Faculty are read-only.
- **Object-level checks**: a booking is visible to admins, its requester and coordinators of its
  department; otherwise the API answers `404` (not `403`) so ids cannot be probed. Only the
  requester or an admin can cancel or accept an alternative. Notifications are private to their
  owner.
- **Priority is not trusted from the client**: coordinators cannot request CRITICAL, HIGH needs a
  written justification, and coordinators can only book for their own department.
- **Administrators cannot demote or deactivate themselves**, so the system cannot be left
  without an admin by accident.
- Pending requests from other departments appear in the availability grid only as "Tentative
  hold", without the title.

## Cross-site request forgery

Cookie-authenticated APIs are CSRF targets. Three layers:

1. `SameSite=Lax` cookies are not sent on cross-site `POST`/`PUT`/`PATCH`/`DELETE`.
2. Every state-changing request must carry `X-IntelliReserve-CSRF: 1`. A cross-origin page cannot
   add a custom header without a CORS preflight, and the preflight only succeeds for
   allow-listed origins (`CORS_ORIGINS`, credentials allowed only for those).
3. If the browser sends `Origin`, it must be the API's own origin or allow-listed.

## Input handling

- Every body, query and route parameter is parsed with a Zod schema before use. Unknown values
  for enums are rejected, ids must be 24-hex ObjectIds, and strings have length limits. Because
  parsed values are strings, numbers or booleans, operator objects such as `{"$gt": ""}` cannot
  reach a query (NoSQL injection). Mongoose `strictQuery` is on.
- JSON bodies are limited to 100 kB; malformed JSON returns `400 VALIDATION_ERROR`.
- CSV exports prefix cells that start with `=`, `+`, `-`, `@`, tab or carriage return with `'`
  (spreadsheet formula injection) and quote every cell.
- React escapes all rendered text; the app does not use `dangerouslySetInnerHTML`.

## HTTP hardening

- `helmet`: Content-Security-Policy (`default-src 'self'`, `script-src 'self'`,
  `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`), `X-Content-Type-Options`,
  `Referrer-Policy`, `X-Frame-Options`; HSTS and `upgrade-insecure-requests` only when the
  deployment serves HTTPS (so local HTTP development is not broken).
- `X-Powered-By` disabled. `trust proxy` is configurable (`TRUST_PROXY=1` behind Render) so
  client IPs (for rate limiting) and HTTPS detection (for Secure cookies) are correct.
- Errors never include stack traces or internal messages; `500` responses are generic and carry
  a `requestId` that links to the server log.
- Logs are structured JSON; cookies, authorisation headers and password fields are redacted.

## Audit trail

Password changes, account changes, every booking decision, overrides (with the admin's reason and the
list of displaced bookings), reallocations, maintenance, catalogue changes and report exports are
written to `audit_logs`, inside the same transaction as the change they describe. Entries are
append-only at the application level (see [DATABASE_DESIGN.md](DATABASE_DESIGN.md)).

## Public demo safety

- `DEMO_READ_ONLY=true` refuses every state-changing request except sign-in and sign-out with
  `403 DEMO_READ_ONLY`, so visitors can explore every screen but cannot change or delete data,
  including other visitors' view of it.
- There is **no reset or seed endpoint**. Seeding is a CLI command run by the operator; it refuses
  to wipe a database containing non-demo users unless `--force` is given, and refuses
  `NODE_ENV=production` without `--force`.
- Demo accounts use a published password and are flagged `isDemo`. They must only exist on a
  dedicated demo database.

## Dependencies

`npm audit` reported **0 vulnerabilities** on 2026-12-04. CI runs on every push; dependency
updates are manual.

## Tests

`apps/api/test/auth.test.ts` and `rbac.test.ts` (35 tests) cover: hardened cookie attributes,
identical errors for wrong password and unknown email, payload validation, a new session id on
sign-in, logout, immediate revocation for deactivated accounts and role changes, sign-out of
other sessions on password change, bcrypt-only storage, sessions in MongoDB, CSRF header and
origin checks, CORS for unknown origins, security headers, structured errors, the failed-login
limit (and that successful logins do not count), demo read-only mode, and every role/ownership
rule listed above.

## Known limitations

- No multi-factor authentication or self-service password reset by email (no email service is
  configured); administrators reset passwords.
- The rate limiter keeps its counters in memory, so they are per process and reset on restart.
  A multi-instance deployment would need a shared store.
- Audit immutability is enforced by the application, not cryptographically.
- No automated dependency update bot is configured.
- Sign-in attempts are logged (structured request logs) but not written to the audit log;
  `lastLoginAt` is recorded on the user.
