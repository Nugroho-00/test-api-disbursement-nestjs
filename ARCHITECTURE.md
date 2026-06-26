# Architecture & Design Decisions

This document explains the key technical decisions behind the Disbursement API and
answers the three design questions posed in the coding test.

---

## 1. Idempotency — "How do you guarantee a retried `POST /disbursements` never creates a duplicate?"

**Approach: a database-backed idempotency key, scoped per user, with response replay.**

Mutating endpoints (`POST /disbursements`, `POST /disbursements/batch`) accept an
`Idempotency-Key` header (UUID v4). The flow, implemented in
[idempotency.interceptor.ts](src/modules/idempotency/idempotency.interceptor.ts), is:

1. **Claim the key.** We `INSERT` a row into `idempotency_keys` with a unique
   `(user_id, key)` constraint *before* running the handler. If two identical
   requests race, exactly one `INSERT` succeeds; the other gets a `P2002` unique
   violation. This makes first-write races safe **at the database level** rather
   than relying on application-level locking.
2. **Run once, store the result.** The winning request executes the handler, then
   persists the HTTP status and response body on the same row (`completed_at` set).
3. **Replay on retry.** A repeat with the same key returns the stored response with
   `X-Idempotent-Replayed: true` — the handler never runs again, so no second
   disbursement is created.
4. **Guardrails.** Same key + *different* payload (compared via a SHA-256 hash of
   method/path/body) → `422`. Same key while the first request is still
   in-flight → `409`. If the handler throws, the key is released so the client can
   safely retry.

Keys carry a 24-hour TTL (`expires_at`) for later cleanup. We chose Postgres over
Redis here because the guarantee must be **durable and transactional** alongside the
disbursement write — an idempotency record that survives a Redis flush is worth more
than one that is merely fast.

---

## 2. Concurrency & Locking — "Two admins approve the same disbursement at the same time. What happens?"

**Approach: optimistic concurrency via a conditional `UPDATE` and a `version` column.**

Every disbursement carries a `version` integer and a `status`. Approval does **not**
read-then-write; instead it issues a single conditional statement (see
[disbursements.service.ts](src/modules/disbursements/disbursements.service.ts)):

```sql
UPDATE disbursements
   SET status = 'APPROVED', version = version + 1, ...
 WHERE id = $1 AND status = 'PENDING' AND version = $expectedVersion;
```

Prisma's `updateMany` returns the affected row count:

- **Exactly one** admin's update matches `status = 'PENDING'` and the expected
  `version`; it wins, and `version` increments.
- The **second** admin's update affects **0 rows** (status is no longer `PENDING`
  / version changed). We detect the `count === 0` and return a `409 Conflict`
  instead of silently double-approving.

This enforces the same state machine defined in pure form in
[status-transition.ts](src/modules/disbursements/domain/status-transition.ts)
(`PENDING → APPROVED | REJECTED`, etc.), but at the storage layer where it actually
matters under concurrency.

**Why optimistic over pessimistic (`SELECT ... FOR UPDATE`)?** Approvals are
low-contention and short. Optimistic locking avoids holding row locks across the
request, scales better, and degrades gracefully to a clear `409` for the loser. The
trade-off — wasted work on conflict — is negligible here because the conflicting
transaction does almost no work before the conditional `UPDATE` fails. The audit log
and the queue enqueue both happen **inside / after** the same transaction so a losing
approval produces no side effects.

---

## 3. Asynchronous Processing — "Bank transfers are slow (3–8s) and can fail. How do you keep the API responsive and reliable?"

**Approach: enqueue the transfer; process it on a background worker with retries and exponential backoff.**

Approving a disbursement only flips its status and **enqueues a job** — the HTTP
response returns immediately (no 3–8s wait). The transfer itself runs on a worker:

- **Queue behind a port/adapter.** The service depends on a `DisbursementQueue`
  interface ([disbursement-queue.interface.ts](src/modules/worker/queue/disbursement-queue.interface.ts)).
  The default driver is **BullMQ on Redis**
  ([bullmq-queue.adapter.ts](src/modules/worker/queue/bullmq-queue.adapter.ts)) for
  durability and horizontal scaling; an
  [in-memory adapter](src/modules/worker/queue/in-memory-queue.adapter.ts) with
  identical retry semantics is available for single-instance dev (`QUEUE_DRIVER`).
- **Retry with exponential backoff.** A transient bank failure is retried up to
  `WORKER_MAX_RETRIES` times with backoff `base · 2^(n-1)` → 1s, 2s, 4s. BullMQ
  provides this natively; the in-memory adapter reproduces it.
- **Terminal handling.** On success the row moves `PROCESSING → SUCCESS`. After
  retries are exhausted it moves `PROCESSING → FAILED` with a `failure_reason`. Each
  state change is a **conditional `updateMany`** (same optimistic guard as above), so
  a worker can never resurrect an already-final disbursement, and concurrent workers
  cannot double-process. Every transition is written to the audit log with
  `actor = 'system'`.
- **Observability.** `GET /health` reports queue depth and DB latency, and every
  request/job carries a `request_id` through structured JSON logs.

---

## Supporting decisions

### Refresh-token storage
Refresh tokens are stored in Postgres as **SHA-256 hashes** (never plaintext) with an
`expires_at` and `revoked_at`, and are **rotated** on every refresh (the old token is
revoked, a new one issued). This allows server-side revocation/logout and limits the
blast radius of a leaked token — properties a stateless JWT alone cannot provide.
Access tokens stay short-lived (15m) and stateless for cheap verification.

### Money as `BigInt`
Amounts and fees are stored as `BIGINT` (integer minor units) and handled as
JavaScript `BigInt` to avoid floating-point rounding errors. The admin fee
(flat 0.5%) is a pure, unit-tested function with half-up integer rounding
([fee-calculator.ts](src/modules/disbursements/domain/fee-calculator.ts)). A global
`BigInt.toJSON` shim serializes them as JSON numbers.

### Layered structure
Controllers handle HTTP, services own business logic and transactions, pure domain
modules (`fee-calculator`, `status-transition`) hold the testable rules, and a Prisma
data layer handles persistence. Cross-cutting concerns (auth, rate limiting,
idempotency, logging, audit, error envelope) are guards/interceptors/filters so the
business code stays clean.
