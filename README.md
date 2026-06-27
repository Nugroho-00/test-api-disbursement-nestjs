# Disbursement API

A production-minded REST API for creating, approving, and processing fund
disbursements. Built with **NestJS + TypeScript**, **PostgreSQL (Prisma)**, and
**Redis + BullMQ** for rate limiting and asynchronous bank-transfer processing.

> Design rationale (idempotency, concurrency/locking, async processing) is documented
> separately in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Features

- JWT auth (short-lived access token + rotating, hashed refresh tokens) with
  role-based access control (`superadmin` / `admin` / `operator`).
- Disbursement lifecycle with a strict state machine:
  `PENDING → APPROVED → PROCESSING → SUCCESS | FAILED`, plus `REJECTED`.
- **Idempotent** create endpoints (DB-backed `Idempotency-Key`, response replay).
- **Optimistic concurrency** on approval (`version` column + conditional update).
- **Async transfers** on a worker with retry + exponential backoff (BullMQ, with an
  in-memory fallback driver).
- Per-user **rate limiting** (Redis sliding window) with `X-RateLimit-*` headers.
- **Audit log** of every state change (incl. system actions) + queryable endpoint.
- Structured **JSON logging** with a propagated `request_id` and an `X-Request-ID`
  response header.
- Consistent success/error envelopes, validation, soft-delete, and a `/health` probe.
- Admin fee = flat **0.5%** of the amount (integer/BigInt-safe, unit-tested).

---

## Tech stack

| Concern            | Choice                                   |
| ------------------ | ---------------------------------------- |
| Runtime / framework| Node.js, NestJS 10, TypeScript           |
| Database / ORM     | PostgreSQL 16, Prisma 5                   |
| Queue / cache      | Redis 7, BullMQ 5                         |
| Auth               | `@nestjs/jwt`, bcrypt                     |
| Logging            | nestjs-pino (structured JSON)            |
| Testing            | Jest + ts-jest                           |

---

## Getting started

### Prerequisites
- Node.js 20+ and npm
- PostgreSQL 16 and Redis 7 — either via Docker Compose **or** local installs.

### 1. Install
```bash
npm install
cp .env.example .env   # adjust secrets/connection strings as needed
```

### 2. Start infrastructure

**Option A — Docker (recommended):**
```bash
docker compose up -d postgres redis
```
> The stack binds Postgres to host port `5433` and Redis to `6380` (set via
> `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` in `.env`) to avoid clashing with any
> default `5432` / `6379` instances. Adjust those and the matching `DB_PORT` /
> `REDIS_PORT` if you need different host ports.

**Option B — local services:** ensure PostgreSQL and Redis are running and that
the `DB_*` / `REDIS_*` settings in `.env` point at them. To run fully without Redis, set
`QUEUE_DRIVER=memory` (single-instance only; rate limiting still needs Redis).

### 3. Migrate & seed
```bash
npm run prisma:migrate   # apply the schema (creates tables + reference sequence)
npm run db:seed          # create the three demo users
```

### 4. Run
```bash
npm run start:dev        # watch mode on http://localhost:3000
# or
npm run build && npm run start:prod
```

### Seed users
| Username     | Password         | Role       |
| ------------ | ---------------- | ---------- |
| `superadmin` | `superadmin123`  | superadmin |
| `admin`      | `admin123`       | admin      |
| `operator`   | `operator123`    | operator   |

---

## Environment variables

See [.env.example](.env.example). Key settings:

| Variable                        | Default | Purpose                                   |
| ------------------------------- | ------- | ----------------------------------------- |
| `PORT`                          | 3000    | HTTP port                                 |
| `DB_HOST`                       | localhost | PostgreSQL host                         |
| `DB_PORT`                       | 5433    | PostgreSQL host port (compose maps 5433→5432) |
| `DB_USERNAME`                   | postgres | PostgreSQL user                          |
| `DB_PASSWORD`                   | postgres | PostgreSQL password                      |
| `DB_DATABASE`                   | test_disbursement | PostgreSQL database name        |
| `DB_SCHEMA`                     | public  | PostgreSQL schema                         |
| `DATABASE_URL`                  | —       | Optional full URL; overrides the `DB_*` parts when set |
| `REDIS_HOST` / `REDIS_PORT`     | localhost / 6380 | Redis for rate limit + BullMQ    |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | 15m / 7d | Token lifetimes                     |
| `IDEMPOTENCY_TTL_HOURS`         | 24      | Idempotency key retention                 |
| `RATE_LIMIT_DEFAULT`            | 120     | Default per-user requests/min             |
| `RATE_LIMIT_DISBURSEMENT_CREATE`| 30      | Create-endpoint requests/min              |
| `RATE_LIMIT_DISBURSEMENT_BATCH` | 5       | Batch-endpoint requests/min               |
| `BANK_FAILURE_RATE`             | 0.1     | Simulated transfer failure probability    |
| `WORKER_MAX_RETRIES`            | 3       | Transfer retries before `FAILED`          |
| `WORKER_BACKOFF_BASE_MS`        | 1000    | Backoff base (`base · 2^(n-1)`)           |
| `QUEUE_DRIVER`                  | bullmq  | `bullmq` or `memory`                      |

---

## API documentation (Swagger / OpenAPI)

Interactive docs are generated from the code and served once the app is running:

| URL | Description |
| --- | --- |
| `http://localhost:3000/docs` | Swagger UI — browse and **try every endpoint** (like Postman) |
| `http://localhost:3000/docs-json` | OpenAPI 3 spec (JSON) — import into Postman, Insomnia, or Stoplight |
| `http://localhost:3000/docs-yaml` | OpenAPI 3 spec (YAML) |

**How to authenticate in Swagger UI:**
1. Open `POST /auth/login`, click **Try it out**, send `admin` / `admin123`.
2. Copy `data.access_token` from the response.
3. Click **Authorize** (top-right), paste the token, **Authorize**. It is reused for every request.
4. For `POST /disbursements`, optionally set the `Idempotency-Key` header (UUID v4).

To use it in Postman/Stoplight, import the spec from `http://localhost:3000/docs-json`.

---

## API endpoints

All responses use a consistent envelope:
`{ "success": true, "data": ... }` or
`{ "success": false, "error": { "code", "message", "details" } }`.

### Auth
| Method | Path            | Auth   | Description                              |
| ------ | --------------- | ------ | ---------------------------------------- |
| POST   | `/auth/login`   | public | Log in, returns access + refresh tokens  |
| POST   | `/auth/refresh` | public | Rotate refresh token, issue new tokens   |
| POST   | `/auth/logout`  | public | Revoke a refresh token                   |

### Disbursements
| Method | Path                       | Roles                  | Notes                                          |
| ------ | -------------------------- | ---------------------- | ---------------------------------------------- |
| POST   | `/disbursements`           | any authenticated      | Create one. Supports `Idempotency-Key`.        |
| POST   | `/disbursements/batch`     | any authenticated      | Create up to 50; **partial success** per item. |
| GET    | `/disbursements`           | any authenticated      | List with filters, pagination, and summary.    |
| PATCH  | `/disbursements/:id/status`| admin, superadmin      | Approve / reject (`APPROVED` \| `REJECTED`).   |
| DELETE | `/disbursements/:id`       | superadmin             | Soft-delete a `PENDING` disbursement.          |

### Operations
| Method | Path          | Roles      | Description                          |
| ------ | ------------- | ---------- | ------------------------------------ |
| GET    | `/audit-logs` | superadmin | Query the audit trail.               |
| GET    | `/health`     | public     | DB + queue health (`200` / `503`).   |

**Headers of note:** `Authorization: Bearer <accessToken>`,
`Idempotency-Key: <uuid v4>` (create endpoints). Responses include `X-Request-ID`,
`X-RateLimit-*`, and `X-Idempotent-Replayed` where applicable.

### Example: create a disbursement
```bash
curl -X POST http://localhost:3000/disbursements \
  -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000" \
  -H "Content-Type: application/json" \
  -d '{
    "recipient_name": "Jane Doe",
    "account_number": "1234567890",
    "bank_code": "BCA",
    "amount": 1250000,
    "note": "October payout"
  }'
```

---

## Database schema (overview)

| Table              | Purpose                                                            |
| ------------------ | ----------------------------------------------------------------- |
| `users`            | Accounts with role + bcrypt password hash.                        |
| `refresh_tokens`   | Hashed, rotatable refresh tokens (revocation support).            |
| `disbursements`    | Core records: amount/fee (BigInt), status, `version`, soft-delete, audit columns. |
| `idempotency_keys` | Per-user `(user_id, key)` unique; stores replayable responses.    |
| `audit_logs`       | Immutable before/after trail for every state change.              |

A Postgres sequence `disbursement_ref_seq` backs the human-friendly reference
(`DSB-000001`). Full DDL lives in
[prisma/migrations](prisma/migrations) and the model in
[prisma/schema.prisma](prisma/schema.prisma).

---

## Testing

```bash
npm test
```

Unit tests cover the meaningful, failure-prone logic (not just happy paths):

- **Admin fee** — rate, half-up rounding edges, minimum floor, non-positive input.
- **Status machine** — every allowed/blocked transition and terminal states.
- **Worker retries** — success, retry-then-succeed, permanent failure after
  exhaustion, and exponential-backoff delays.
- **Idempotency** — first-use storage, replay, payload-mismatch (`422`),
  in-progress conflict (`409`), and invalid-key rejection.

---

## Project structure

```
src/
  common/        # logging, request context, error filter, redis, rate limiting
  config/        # typed configuration factory
  prisma/        # PrismaService (+ global module)
  modules/
    auth/        # login/refresh/logout, JWT + roles guards
    idempotency/ # DB-backed idempotency interceptor
    audit/       # audit logging service + query endpoint
    disbursements/
      domain/    # pure, unit-tested rules (fee, status machine, constants)
      ...        # controller, service, DTOs, mapper
    worker/      # bank client + transfer service + queue adapters (BullMQ / memory)
    health/      # liveness/readiness probe
prisma/          # schema, migrations, seed
```

## NPM scripts

| Script                 | Description                          |
| ---------------------- | ------------------------------------ |
| `npm run start:dev`    | Run in watch mode                    |
| `npm run build`        | Compile to `dist/`                   |
| `npm run start:prod`   | Run compiled build                   |
| `npm test`             | Run the Jest unit tests              |
| `npm run prisma:migrate` | Apply database migrations          |
| `npm run db:seed`      | Seed demo users                      |
