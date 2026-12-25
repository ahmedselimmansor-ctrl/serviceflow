# ServiceFlow - Service Requests, Real-Time Assignment & Provider Discovery

ServiceFlow is a full-stack service-request platform built for the **BE-ASMT-001 Backend Developer Technical Assessment**.

Customers create location-aware requests. Available providers discover nearby work, accept a pending request, and complete it. Assignment is **race-safe at the database level**: when several providers tap *Accept* on the same request at the same instant, **exactly one** wins, and a provider can never hold more than **one active (ACCEPTED) request** - even if the HTTP layer is bypassed.

The repository contains:

- **Backend** - NestJS 11 + TypeScript + PostgreSQL 16 + Prisma + Redis 7 + Socket.IO + Swagger + structured logging.
- **Frontend** - React 19 + Vite + TypeScript + Tailwind CSS dashboard for both roles (bonus: a UI was not required by the brief).
- **Infrastructure** - one-command `docker compose up --build` with PostgreSQL, Redis, pgAdmin, API and Nginx-served web app.
- **Automated tests** - 20 unit tests plus 44 end-to-end tests running against a **real PostgreSQL** and **real Redis** instance (including true concurrent accept races and live Socket.IO checks), plus a real-browser smoke test of the UI.

---

## Table of contents

1. [Feature checklist](#feature-checklist)
2. [Architecture](#architecture)
3. [Technology stack](#technology-stack)
4. [Repository layout](#repository-layout)
5. [Quick start (Docker Compose)](#quick-start-docker-compose)
6. [Local development](#local-development)
7. [Demo accounts](#demo-accounts)
8. [Environment variables](#environment-variables)
9. [API reference](#api-reference)
   - [Conventions](#conventions)
   - [Required endpoints - examples](#required-endpoints---examples)
   - [Additional endpoints](#additional-endpoints)
   - [Request lifecycle & authorization matrix](#request-lifecycle--authorization-matrix)
   - [Error envelope & error codes](#error-envelope--error-codes)
10. [Preventing duplicate / conflicting assignments](#preventing-duplicate--conflicting-assignments)
11. [Real-time notifications (WebSocket)](#real-time-notifications-websocket)
12. [Redis caching & invalidation](#redis-caching--invalidation)
13. [Geolocation discovery](#geolocation-discovery)
14. [Frontend](#frontend)
15. [Automated tests](#automated-tests)
16. [Logging, health & observability](#logging-health--observability)
17. [Security](#security)
18. [Assumptions & limitations](#assumptions--limitations)
19. [AI tool disclosure](#ai-tool-disclosure)
20. [Submission notes](#submission-notes)

---

## Feature checklist

| Assessment requirement | Status | Where / how |
| --- | --- | --- |
| Node.js + NestJS + TypeScript | ✅ | `backend/` (NestJS 11, strict TypeScript) |
| PostgreSQL + ORM | ✅ | PostgreSQL 16, Prisma 6, SQL migration with CHECK constraints & partial unique index |
| Seeded `CUSTOMER` and `PROVIDER` test accounts; no signup/recovery | ✅ | `backend/prisma/seed.js` (idempotent), accounts below |
| Provider availability `AVAILABLE` / `UNAVAILABLE` | ✅ | `PATCH /providers/me/availability` |
| Customer creates a request (unique ID, customer, pickup/destination coords, assigned provider `null`, status, timestamps) | ✅ | `POST /requests`; `reference` + UUID `id` |
| Available providers can accept pending requests | ✅ | `POST /requests/:id/accept` checks role, active flag + `AVAILABLE` |
| Only one accepter under concurrency | ✅ | Row lock + conditional UPDATE + partial unique index + 44 e2e tests incl. real race |
| Repeated accepts do not duplicate assignment | ✅ | Idempotent `200` when the same provider already owns it; unique violation mapped to `409` |
| Provider cannot hold multiple active requests | ✅ | Partial unique index `service_requests_one_active_per_provider_idx` + API pre-check + e2e test |
| DB-level integrity of assignment | ✅ | `service_requests_assignment_integrity` CHECK + partial unique index + FKs |
| Lifecycle `PENDING → ACCEPTED → COMPLETED` and `PENDING → CANCELLED` | ✅ | Only assigned provider completes; only owning customer cancels a pending request |
| Authentication, RBAC, validation, privacy, error handling | ✅ | JWT, role guard, `class-validator` whitelisting, scoped reads, uniform error envelope |
| Required endpoints | ✅ | All 7 implemented and documented in Swagger + below |
| Automated tests against real PostgreSQL | ✅ | `backend/test/*.e2e-spec.ts` (44 tests) + 20 unit tests |
| Schema / migrations / seed | ✅ | `backend/prisma/schema.prisma`, `prisma/migrations/`, `prisma/seed.js` |
| README, env example, setup/API instructions, duplicate-assignment explanation, AI disclosure, assumptions/limitations | ✅ | This document + `.env.example` files + `docs/api-examples.http` |
| **Optional:** Redis caching | ✅ | Versioned cache for nearby provider discovery (`GET /providers/available`) |
| **Optional:** WebSocket notifications | ✅ | Authenticated Socket.IO gateway with rooms and Redis adapter |
| **Optional:** Geolocation discovery | ✅ | Haversine SQL queries for providers and pending requests |
| **Optional:** Docker / Compose | ✅ | `docker-compose.yml` runs db + redis + pgadmin + api + web with health checks |
| **Bonus:** Database UI | ✅ | pgAdmin 4 at `http://localhost:5050`, pre-loaded with the `ServiceFlow PostgreSQL` server |
| **Optional:** Swagger / OpenAPI | ✅ | Interactive docs at `/docs`, JSON at `/docs-json`, static copy in `docs/openapi.json` |
| **Optional:** Structured logging | ✅ | `nestjs-pino` JSON logs with request IDs, latency, status, credential redaction, user-aware error logs |
| **Bonus:** Frontend UI | ✅ | Polished React dashboard for customers and providers at `http://localhost:8080` |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React 19 SPA<br/>React Query · Socket.IO client]
    end

    subgraph "Docker Compose"
        WEB[Nginx<br/>:8080<br/>serves SPA · proxies /api · /socket.io · /docs]
        API[NestJS API<br/>:3000]
        DB[(PostgreSQL 16<br/>:5432)]
        REDIS[(Redis 7<br/>:6379)]
        PGA[pgAdmin 4<br/>:5050]
    end

    UI -->|HTTP + WebSocket| WEB
    WEB -->|/api/* → /*| API
    WEB -->|/socket.io/*| API
    WEB -->|/docs| API
    API -->|Prisma + row locks| DB
    API -->|cache · cache version · Socket.IO pub/sub| REDIS
    PGA -->|admin UI · SQL| DB
```

- **Single source of truth:** PostgreSQL. Redis is only a cache and the Socket.IO fan-out bus; if Redis is down, REST correctness is unaffected (cache misses fall back to SQL and `/health` reports `degraded`).
- **API routes live at the root** (`/auth/login`, `/requests`, …). The web container's Nginx exposes them under `/api/*` so the browser talks to one origin (`http://localhost:8080`), avoiding CORS in production.
- **Transactions & concurrency:** accepting a request runs in a Prisma interactive transaction that locks the provider row (`SELECT … FOR SHARE`), verifies availability, then performs a single conditional `UPDATE … WHERE status = 'PENDING' AND assigned_provider_id IS NULL`. PostgreSQL arbitrates racing transactions; the partial unique index is the final backstop for one-active-per-provider.

---

## Technology stack

| Layer | Choice |
| --- | --- |
| Runtime / language | Node.js 22, TypeScript 5.9 (strict) |
| Backend framework | NestJS 11, Express adapter |
| ORM / database | Prisma 6.19, PostgreSQL 16 |
| Cache / pub-sub | Redis 7 (`ioredis`, `@socket.io/redis-adapter`) |
| Auth | JWT (`@nestjs/jwt`, `passport-jwt`), `bcryptjs` (cost 12), role guard |
| Validation | `class-validator` + `class-transformer` with whitelist + `forbidNonWhitelisted` |
| Real-time | Socket.IO 4 (authenticated handshake, rooms, Redis adapter) |
| API docs | `@nestjs/swagger` (OpenAPI 3 at `/docs`) |
| Logging | `nestjs-pino` + `pino-http` (JSON in production, pretty in local dev), `x-request-id` correlation |
| Hardening | `helmet`, `@nestjs/throttler` (global + stricter login limit), CORS allow-list |
| Tests | Jest (unit), Jest + Supertest + real PostgreSQL + Redis (e2e) |
| Frontend | React 19, Vite 6, TypeScript, Tailwind CSS 3.4, TanStack Query 5, `socket.io-client`, `lucide-react` |
| Infrastructure | Docker multi-stage builds, Docker Compose, Nginx, pgAdmin 4 (database UI) |

---

## Repository layout

```text
serviceflow/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma                 # Models, enums, indexes
│   │   ├── migrations/20261223000000_init/migration.sql  # CHECK constraints + partial unique index
│   │   └── seed.js                       # Development-only idempotent seed (never logs credentials)
│   ├── src/
│   │   ├── auth/                         # POST /auth/login, GET /auth/me, JWT strategy
│   │   ├── providers/                    # PATCH /providers/me/availability, GET /providers/available (Redis cache)
│   │   ├── requests/                     # CRUD + accept/complete/cancel + nearby discovery + transactions
│   │   ├── notifications/                # Socket.IO gateway, rooms, Redis adapter
│   │   ├── common/                       # Guards, filters, pipes, CORS, geo utils, error envelope
│   │   ├── config/                       # Env validation + log redaction config
│   │   ├── health/                       # GET /health
│   │   ├── prisma/  redis/               # Prisma & Redis modules
│   │   ├── app.module.ts  main.ts
│   ├── test/                             # 6 e2e suites (44 tests) against real PostgreSQL + Redis
│   ├── docker-entrypoint.sh              # migrate deploy → dev-only seed → start API
│   ├── Dockerfile  .env.example  .env.test.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── pages/                        # LoginPage, CustomerPage, ProviderPage
│   │   ├── components/                   # RequestCard, RoutePreview, Drawer, StatusPanel, dialogs…
│   │   ├── hooks/                        # useRequestSocket, useRequestActions
│   │   ├── context/                      # Auth, Toasts
│   │   └── lib/                          # Typed API client, socket, geo, formatting, Cairo presets
│   ├── nginx.conf  Dockerfile  vite.config.ts  tailwind.config.js
│   └── package.json
├── docs/
│   ├── api-examples.http                 # Ready-to-run HTTP requests (VS Code REST Client / JetBrains)
│   ├── openapi.json                      # Exported OpenAPI document (same as GET /docs-json)
│   └── screenshots/                      # UI screenshots
├── docker/
│   └── pgadmin/
│       ├── servers.json                  # Pre-loaded "ServiceFlow PostgreSQL" server (db:5432)
│       └── pgpass                        # Local demo password file for the pre-loaded server
├── docker-compose.yml                    # db, redis, pgadmin, api, web
├── .env.example                          # Compose environment template
└── README.md
```

---

## Quick start (Docker Compose)

**Prerequisites:** Docker Engine with Compose v2. Nothing else - Node and PostgreSQL are not needed on the host.

```bash
# 1. Prepare environment (defaults work out of the box for local demo)
cp .env.example .env

# 2. Build and start PostgreSQL, Redis, pgAdmin, API and Web
docker compose up -d --build

# 3. Wait for health checks to pass
docker compose ps
```

| Service | URL | Notes |
| --- | --- | --- |
| Web UI | http://localhost:8080 | React SPA behind Nginx |
| API (direct) | http://localhost:3000 | Same API also reachable through http://localhost:8080/api |
| Swagger UI | http://localhost:8080/docs (or http://localhost:3000/docs) | Authorize with the JWT from `/auth/login` |
| Health | http://localhost:8080/api/health | Checks PostgreSQL and Redis |
| PostgreSQL | `localhost:5432` | `serviceflow` / `serviceflow_local_password` |
| Redis | `localhost:6379` | Internal Compose network uses `redis:6379` |
| pgAdmin | http://localhost:5050 | Login `admin@serviceflow.dev` / `ServiceFlow@Admin123!` (local demo) |

**pgAdmin:** the container is pre-configured with the **ServiceFlow PostgreSQL** server (`Host: db`, `Port: 5432`, `Database: serviceflow`, `User: serviceflow`). The password is supplied automatically from `docker/pgadmin/pgpass` through the `.pgpass` connection parameter, so the server connects with no password prompt. After logging in, expand **Servers → ServiceFlow PostgreSQL → Databases → serviceflow → Schemas → public → Tables** to browse `users` and `service_requests`, or open the **Query Tool** to run SQL. The server is imported from `docker/pgadmin/servers.json` and `pgpass` is copied into pgAdmin's storage on first start. If you change `POSTGRES_USER`, `POSTGRES_PASSWORD` or `POSTGRES_DB` in `.env` after pgAdmin has already initialized, edit the server in the pgAdmin UI - or update `servers.json` + `pgpass` and reset pgAdmin's data volume to re-import them:

```bash
docker compose rm -sf pgadmin
docker volume rm serviceflow_pgadmin_data
docker compose up -d pgadmin
```

On startup the `api` container automatically runs `prisma migrate deploy`, then - only when `NODE_ENV=development` (the Compose default from `.env.example`) - the idempotent demo seed (`prisma/seed.js`), then starts the API. When `NODE_ENV=production`, demo seeding is skipped and `prisma/seed.js` itself refuses to run. No manual database setup is required.

**Port conflicts?** Edit `.env` before starting. For example, this repository was verified with `REDIS_PORT=6380` because another local project already used 6379:

```env
POSTGRES_PORT=5432
REDIS_PORT=6380
API_PORT=3000
WEB_PORT=8080
PGADMIN_PORT=5050
```

The Redis host port is only for host tooling/tests; containers always talk to `redis:6379` internally.

Useful commands:

```bash
docker compose logs -f api        # follow structured API logs
docker compose ps                 # container health
docker compose up -d pgadmin      # start only pgAdmin (e.g. after adding it to a running stack)
docker compose down               # stop (keeps data volumes)
docker compose down -v            # stop and wipe database, Redis and pgAdmin data
```

> Demo credentials and the default `JWT_SECRET` in `.env.example` are **local/demo values only**. Replace them before any real deployment.

---

## Local development

**Prerequisites:** Node.js 22+, npm, and running PostgreSQL + Redis (the easiest way is `docker compose up -d db redis`).

```bash
# From the repository root, with Compose db & redis running on host ports 5432 and 6379
cp backend/.env.example backend/.env         # edit REDIS_PORT/DATABASE_URL if your host ports differ
cp frontend/.env.example frontend/.env

# Backend
cd backend
npm ci
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
npm run start:dev                            # http://localhost:3000, Swagger at /docs

# Frontend (second terminal)
cd frontend
npm ci
npm run dev                                  # http://localhost:5173, proxies /api & /socket.io to :3000
```

If your local Redis is on another port (e.g. 6380), set `REDIS_URL=redis://localhost:6380` in `backend/.env` and `REDIS_URL=redis://localhost:6380/15` in `backend/.env.test` (tests require a dedicated non-zero Redis logical database). Demo seeding locally also requires `NODE_ENV=development` in `backend/.env` (the example already sets it).

Other scripts:

| Location | Command | Purpose |
| --- | --- | --- |
| `backend/` | `npm run build` | Compile NestJS to `dist/` |
| `backend/` | `npm run typecheck` | `tsc --noEmit` |
| `backend/` | `npm test` | Unit tests (geo, test-safety guards, log redaction) |
| `backend/` | `npm run test:e2e` | Prepare test DB + run 44 e2e tests against real PostgreSQL + Redis |
| `backend/` | `npm run test:all` | Unit + e2e |
| `frontend/` | `npm run typecheck` | `tsc --noEmit` |
| `frontend/` | `npm run build` | Production bundle in `dist/` |

---

## Demo accounts

Created by the idempotent seed (`backend/prisma/seed.js`), local/demo use only. There is **no registration or password recovery**, per the brief.

| Role | Name | Email | Password | Initial state |
| --- | --- | --- | --- | --- |
| `CUSTOMER` | Mariam Hassan | `customer@demo.test` | `Customer@123!` | Owns 3 sample requests |
| `PROVIDER` | Omar Khaled | `provider1@demo.test` | `Provider@123!` | `AVAILABLE`, Downtown Cairo (30.0444, 31.2357), 1 completed sample job |
| `PROVIDER` | Sara Nabil | `provider2@demo.test` | `Provider@123!` | `AVAILABLE`, Dokki/Giza (30.0131, 31.2089) |
| `PROVIDER` | Youssef Adel | `provider3@demo.test` | `Provider@123!` | `UNAVAILABLE`, Nasr City (30.1080, 31.3100) |

Sample requests created once (skipped if they already exist):

| Reference | Pickup → Destination | State |
| --- | --- | --- |
| `SR-1000A1` | Zamalek → Maadi | `PENDING` |
| `SR-1000A2` | New Cairo (5th Settlement) → Heliopolis | `PENDING` |
| `SR-1000A3` | Downtown Cairo → Dokki | `COMPLETED` (assigned to Omar) |

Seed behaviour:

- **Development only:** `prisma/seed.js` refuses to run unless `NODE_ENV=development`, and the API entrypoint skips seeding unless `NODE_ENV=development` (with `RUN_SEED=true`). Production deployments must provision real accounts separately.
- **No credential logging:** the seed never prints passwords or demo credentials to stdout/stderr; the accounts are documented in this README and `.env.example` instead.
- Users are upserted with `update: {}` - restarting the API container never resets a provider's availability, location, or password.
- Sample requests are created only if missing. Disable them with `SEED_SAMPLE_REQUESTS=false`.
- Emails and passwords can be overridden via `SEED_*` environment variables (see `.env.example`).

---

## Environment variables

### Compose (`.env` from `.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | Passed to the API container. `development` enables the demo seed; `production` disables it and skips seed logging |
| `POSTGRES_PORT` | `5432` | Host port mapped to PostgreSQL |
| `REDIS_PORT` | `6379` | Host port mapped to Redis |
| `API_PORT` | `3000` | Host port mapped to the API |
| `WEB_PORT` | `8080` | Host port mapped to Nginx |
| `PGADMIN_PORT` | `5050` | Host port mapped to pgAdmin |
| `PGADMIN_DEFAULT_EMAIL` / `PGADMIN_DEFAULT_PASSWORD` | `admin@serviceflow.dev` / `ServiceFlow@Admin123!` | pgAdmin web UI login (local demo values) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `serviceflow` / `serviceflow_local_password` / `serviceflow` | Database credentials (also referenced by `docker/pgadmin/servers.json` + `pgpass`) |
| `JWT_SECRET` | local demo value | At least 16 characters; override in production |
| `JWT_EXPIRES_IN` | `1h` | Access token lifetime |
| `CORS_ORIGINS` | `http://localhost:8080,http://localhost:5173` | Comma-separated allowed browser origins |
| `LOG_LEVEL` | `info` | pino level (`debug`, `info`, `warn`, `error`) |
| `GLOBAL_THROTTLE_LIMIT` | `300` | Requests per IP per window |
| `AUTH_THROTTLE_LIMIT` | `20` | `POST /auth/login` requests per IP per window |
| `THROTTLE_TTL_MS` | `60000` | Throttle window in milliseconds |
| `CACHE_TTL_SECONDS` | `30` | TTL for cached provider discovery results |
| `WS_REDIS_ADAPTER` | `true` | Enable Socket.IO Redis adapter for multi-instance fan-out |
| `WS_REVALIDATE_INTERVAL_MS` | `5000` | How often open WebSocket connections are re-checked against token expiry and the user's active state/role |
| `RUN_MIGRATIONS` / `RUN_SEED` | `true` | Run `prisma migrate deploy` / request the demo seed in the API entrypoint (seed only runs when `NODE_ENV=development`) |
| `SEED_CUSTOMER_EMAIL`, `SEED_CUSTOMER_PASSWORD`, `SEED_PROVIDER_EMAILS`, `SEED_PROVIDER_PASSWORD`, `SEED_SAMPLE_REQUESTS` | demo values | Seed configuration |

### Backend (`backend/.env` from `backend/.env.example`)

`NODE_ENV`, `PORT` (3000), `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET` (min 16 chars), `JWT_EXPIRES_IN`, `CORS_ORIGINS`, `LOG_LEVEL`, `LOG_PRETTY`, `GLOBAL_THROTTLE_LIMIT`, `AUTH_THROTTLE_LIMIT`, `THROTTLE_TTL_MS`, `WS_REDIS_ADAPTER`, `WS_REVALIDATE_INTERVAL_MS` (default 5000), `CACHE_TTL_SECONDS`, and the `SEED_*` variables. Environment variables are validated at startup (`src/config/env.validation.ts`); the API refuses to boot with an invalid configuration.

### Tests (`backend/.env.test` from `backend/.env.test.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `TEST_DATABASE_URL` | `postgresql://serviceflow:serviceflow_local_password@localhost:5432/serviceflow_test?schema=public` | Dedicated test database; must end with `_test`; created/migrated automatically by `test/prepare-db.js` |
| `REDIS_URL` | `redis://localhost:6379/15` | Redis used by tests; must use a dedicated non-zero logical database (default 15) |

Test safety guards: `test/setup-env.ts` ignores any ambient `DATABASE_URL`, resolves only `TEST_DATABASE_URL`, and `test/helpers.ts` verifies `SELECT current_database()` ends with `_test` before truncating. Redis cleanup never calls `FLUSHDB`/`FLUSHALL`: it scans and unlinks only `serviceflow:*` keys inside the dedicated test Redis database, leaving sibling keys untouched.

### Frontend (`frontend/.env` from `frontend/.env.example`)

| Variable | Development default | Production (Compose build args) |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api` (Vite proxies to `:3000`) | `/api` (Nginx proxies to `api:3000`) |
| `VITE_SOCKET_URL` | empty (same origin) | empty (same origin) |

---

## API reference

Base URL (local): `http://localhost:3000` - or through the web container: `http://localhost:8080/api`.
Interactive documentation: **`/docs`** (Swagger UI) and **`/docs-json`** (OpenAPI 3 JSON).

### Conventions

- **Auth:** `Authorization: Bearer <accessToken>` on every endpoint except `POST /auth/login` and `GET /health`.
- **Content type:** `application/json`.
- **Identifiers:** UUID v4; malformed IDs return `400 VALIDATION_ERROR`.
- **References:** every request also has a human-readable unique `reference`, e.g. `SR-634F0783`.
- **Pagination:** `page` (default `1`, min `1`), `limit` (default `20`, max `100`).
- **Ordering:** lists newest first (`createdAt desc, id desc`); nearby discovery by ascending distance.
- **Timestamps:** ISO-8601 UTC strings (`createdAt`, `updatedAt`, `acceptedAt`, `completedAt`, `cancelledAt`).
- **Privacy:** no endpoint ever returns `passwordHash`; full request payloads expose only the customer's and assigned provider's `id` and `fullName` (no emails). Unassigned providers only receive a **redacted preview** of `PENDING` requests (no `customerId`, `customer`, or `notes`) until they are assigned.
- **Rate limits:** `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` headers; `429 RATE_LIMITED` when exceeded (stricter on login).
- **Request ID:** each response carries `x-request-id` (or honours a supplied `X-Request-Id`); the same ID appears in error envelopes and logs.

### Request object shape

Full shape returned to the owning customer and to the assigned provider:

```json
{
  "id": "8a1f0d6e-6a6c-4bd4-9f6a-0f4d8a2c7b11",
  "reference": "SR-634F0783",
  "status": "ACCEPTED",
  "customerId": "1b0c8a52-6e7a-4c3d-9a8e-4f2f0c9d1e22",
  "customer": { "id": "1b0c8a52-6e7a-4c3d-9a8e-4f2f0c9d1e22", "fullName": "Mariam Hassan" },
  "pickup": { "latitude": 30.06, "longitude": 31.22, "label": "Zamalek, Cairo" },
  "destination": { "latitude": 29.96, "longitude": 31.26, "label": "Maadi, Cairo" },
  "notes": "Two sealed boxes. Please call on arrival at the pickup gate.",
  "assignedProviderId": "5d9e2f10-3c4b-4a5d-8e6f-7a8b9c0d1e2f",
  "assignedProvider": { "id": "5d9e2f10-3c4b-4a5d-8e6f-7a8b9c0d1e2f", "fullName": "Omar Khaled" },
  "acceptedAt": "2026-12-23T18:22:10.117Z",
  "completedAt": null,
  "cancelledAt": null,
  "version": 1,
  "createdAt": "2026-12-23T18:20:41.002Z",
  "updatedAt": "2026-12-23T18:22:10.117Z"
}
```

Nearby discovery results add `pickupDistanceKm` (kilometres, 2 decimals, from the provider's search point to pickup).

For an **unassigned provider** viewing a `PENDING` request (`GET /requests`, `GET /requests/:id`, `GET /requests/available`, and the `request.created` WebSocket event), the same object is returned **without** `customerId`, `customer`, and `notes`. Route coordinates/labels, status, reference, timestamps and `pickupDistanceKm` are kept so providers can decide whether to accept. The full shape is returned as soon as that provider accepts the request.

### Required endpoints - examples

All examples use `curl`; a runnable collection is in [`docs/api-examples.http`](docs/api-examples.http).

#### 1. `POST /auth/login`

Authenticate a seeded account. Returns a JWT and the public user profile. Unknown email or wrong password both return `401 INVALID_CREDENTIALS` (constant-time bcrypt comparison avoids account enumeration).

```bash
curl -s -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"provider1@demo.test","password":"Provider@123!"}'
```

`200 OK`

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "tokenType": "Bearer",
  "expiresIn": 3600,
  "user": {
    "id": "5d9e2f10-3c4b-4a5d-8e6f-7a7b8c9d0e1f",
    "email": "provider1@demo.test",
    "fullName": "Omar Khaled",
    "role": "PROVIDER",
    "availability": "AVAILABLE",
    "currentLatitude": 30.0444,
    "currentLongitude": 31.2357,
    "createdAt": "2026-12-23T17:40:00.000Z",
    "updatedAt": "2026-12-23T17:40:00.000Z"
  }
}
```

#### 2. `PATCH /providers/me/availability` - provider only

Set availability to `AVAILABLE` or `UNAVAILABLE` and optionally update the provider's coordinates (latitude and longitude must be supplied together). Changes take effect for accept checks immediately and bump the discovery cache version.

```bash
curl -s -X PATCH http://localhost:3000/providers/me/availability \
  -H "Authorization: Bearer $PROVIDER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"availability":"AVAILABLE","latitude":30.0444,"longitude":31.2357}'
```

`200 OK`

```json
{
  "id": "5d9e2f10-3c4b-4a5d-8e6f-7a7b8c9d0e1f",
  "email": "provider1@demo.test",
  "fullName": "Omar Khaled",
  "availability": "AVAILABLE",
  "currentLatitude": 30.0444,
  "currentLongitude": 31.2357,
  "updatedAt": "2026-12-23T18:31:07.521Z"
}
```

Errors: `400 VALIDATION_ERROR` (bad enum, out-of-range coordinate, or only one of lat/lng), `401 UNAUTHORIZED`, `403 INSUFFICIENT_ROLE` for customers.

#### 3. `POST /requests` - customer only

Create a pending request. Pickup and destination coordinates are required (WGS84 bounds, endpoints must differ); labels and notes are optional trimmed strings. `assignedProviderId` is always `null` initially; `status` is `PENDING`.

```bash
curl -s -X POST http://localhost:3000/requests \
  -H "Authorization: Bearer $CUSTOMER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "pickupLatitude": 30.06,
    "pickupLongitude": 31.22,
    "pickupLabel": "Zamalek, Cairo",
    "destinationLatitude": 29.96,
    "destinationLongitude": 31.26,
    "destinationLabel": "Maadi, Cairo",
    "notes": "Two sealed boxes. Please call on arrival."
  }'
```

`201 Created` - returns the request object with `status: "PENDING"`, `assignedProviderId: null`, `assignedProvider: null`, timestamps, and a generated `reference`.

#### 4. `GET /requests` - scoped listing

Query parameters: `status` (`PENDING|ACCEPTED|COMPLETED|CANCELLED`), `scope` (`all|assigned|eligible`, providers only), `page`, `limit`.

- **Customers** always see only their own requests; `scope` is ignored (`meta.scope = "own"`).
- **Providers** with default `scope=all` see requests assigned to them **plus** all pending unassigned requests.
  - `scope=assigned` → only requests assigned to the caller.
  - `scope=eligible` → only pending, unassigned requests (the open job board).

```bash
# Customer: my requests, pending only
curl -s "http://localhost:3000/requests?status=PENDING&page=1&limit=20" \
  -H "Authorization: Bearer $CUSTOMER_TOKEN"

# Provider: all visible requests
curl -s "http://localhost:3000/requests" -H "Authorization: Bearer $PROVIDER_TOKEN"
```

`200 OK`

```json
{
  "data": [ { "id": "…", "reference": "SR-1000A1", "status": "PENDING", "…": "…" } ],
  "meta": { "page": 1, "limit": 20, "total": 3, "totalPages": 1, "scope": "own" }
}
```

#### 5. `POST /requests/:id/accept` - provider only

Accept a pending request. Success returns the updated request (`status: "ACCEPTED"`, `assignedProviderId` = caller, `assignedProvider`, `acceptedAt`).

```bash
curl -s -X POST http://localhost:3000/requests/$REQUEST_ID/accept \
  -H "Authorization: Bearer $PROVIDER_TOKEN"
```

`200 OK` (also `200` on a retry by the **same** provider - idempotent, no duplicate assignment or timestamp change).

Failure modes:

| Situation | Status | `code` |
| --- | --- | --- |
| Request doesn't exist | 404 | `REQUEST_NOT_FOUND` |
| Caller is not a provider | 403 | `INSUFFICIENT_ROLE` |
| Provider is `UNAVAILABLE` | 409 | `PROVIDER_UNAVAILABLE` |
| Another provider already accepted | 409 | `REQUEST_ALREADY_ACCEPTED` |
| Provider already has another `ACCEPTED` request | 409 | `PROVIDER_HAS_ACTIVE_REQUEST` |
| Request is `COMPLETED` or `CANCELLED` | 409 | `INVALID_STATUS_TRANSITION` |
| Lost a race but the row is still pending (rare transient) | 409 | `REQUEST_NOT_AVAILABLE` |

#### 6. `POST /requests/:id/complete` - assigned provider only

Moves an `ACCEPTED` request to `COMPLETED` and sets `completedAt`. Only the provider currently assigned to the request may complete it.

```bash
curl -s -X POST http://localhost:3000/requests/$REQUEST_ID/complete \
  -H "Authorization: Bearer $PROVIDER_TOKEN"
```

- `200 OK` - updated request with `status: "COMPLETED"`, `completedAt` populated.
- `403 REQUEST_NOT_ASSIGNED_TO_YOU` - another provider owns it (or it was never assigned); `403 INSUFFICIENT_ROLE` for customers.
- `404 REQUEST_NOT_FOUND`.
- `409 INVALID_STATUS_TRANSITION` - request is `PENDING`, `CANCELLED`, or already `COMPLETED` (repeated completes do not succeed twice).

#### 7. `POST /requests/:id/cancel` - requesting customer only, while pending

Cancels a `PENDING` request and sets `cancelledAt`. Once accepted, a request can no longer be cancelled (the provider completes it).

```bash
curl -s -X POST http://localhost:3000/requests/$REQUEST_ID/cancel \
  -H "Authorization: Bearer $CUSTOMER_TOKEN"
```

- `200 OK` - updated request with `status: "CANCELLED"`.
- `403 REQUEST_ACCESS_DENIED` - a different customer (or role guard `403 INSUFFICIENT_ROLE` for providers).
- `404 REQUEST_NOT_FOUND`.
- `409 INVALID_STATUS_TRANSITION` - already `ACCEPTED` (including simultaneous accept race loser), `COMPLETED`, or `CANCELLED`.

### Additional endpoints

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /auth/me` | Any authenticated | Current user profile (fresh availability/location for the frontend) |
| `GET /providers/available?lat&lng&radiusKm&limit` | Any authenticated | Nearby `AVAILABLE` providers sorted by distance, Redis-cached |
| `GET /requests/available?lat&lng&radiusKm&limit` | Provider | Nearby `PENDING`, unassigned requests with `pickupDistanceKm` (redacted previews) |
| `GET /requests/:id` | Customer owner, assigned provider, or any provider while `PENDING`/unassigned | Full details for owner/assigned provider; redacted preview for eligible unassigned providers; otherwise `403 REQUEST_ACCESS_DENIED` |
| `GET /health` | Public | Dependency health: PostgreSQL required, Redis optional |

**`GET /providers/available`** - params: `lat` (-90..90, required), `lng` (-180..180, required), `radiusKm` (0.1..200, default 20), `limit` (1..50, default 10).

```bash
curl -s "http://localhost:3000/providers/available?lat=30.0444&lng=31.2357&radiusKm=15&limit=5" \
  -H "Authorization: Bearer $CUSTOMER_TOKEN"
```

```json
{
  "data": [
    {
      "id": "5d9e2f10-3c4b-4a5d-8e6f-7a7b8c9d0e1f",
      "fullName": "Omar Khaled",
      "availability": "AVAILABLE",
      "currentLatitude": 30.0444,
      "currentLongitude": 31.2357,
      "distanceKm": 0
    }
  ],
  "meta": { "latitude": 30.0444, "longitude": 31.2357, "radiusKm": 15, "limit": 5, "count": 1 }
}
```

**`GET /requests/available`** - provider only; params: `lat`, `lng`, `radiusKm` (0.1..200, default 30), `limit` (1..50, default 20). Only returns `PENDING` requests with `assignedProviderId = null`, ranked by great-circle distance from the given point to pickup, as redacted previews (no `customerId`, `customer`, or `notes`). Live data, not cached.

```bash
curl -s "http://localhost:3000/requests/available?lat=30.0444&lng=31.2357&radiusKm=25&limit=20" \
  -H "Authorization: Bearer $PROVIDER_TOKEN"
```

```json
{
  "data": [ { "id": "…", "reference": "SR-1000A1", "status": "PENDING", "pickupDistanceKm": 1.85, "…": "no customer or notes" } ],
  "meta": { "latitude": 30.0444, "longitude": 31.2357, "radiusKm": 25, "limit": 20, "count": 2 }
}
```

**`GET /health`**

```json
{
  "status": "ok",
  "checks": { "database": "up", "redis": "up" },
  "uptimeSeconds": 42,
  "timestamp": "2026-12-23T18:40:12.000Z"
}
```

Returns `503` only when PostgreSQL is unreachable. When Redis is down the status is `degraded` and HTTP stays `200` (REST continues via database fallback).

### Request lifecycle & authorization matrix

```text
                 accept (available provider, no active job)
   ┌─────────┐ ───────────────────────────────────────────────► ┌──────────┐
   │ PENDING │                                                   │ ACCEPTED │
   └─────────┘ ◄─────────────────────────────────────────────── └──────────┘
        │            (no transition back)                              │
        │ cancel (owning customer only)                               │ complete (assigned provider only)
        ▼                                                             ▼
   ┌───────────┐                                                ┌───────────┐
   │ CANCELLED │  terminal                                      │ COMPLETED │  terminal
   └───────────┘                                                └───────────┘
```

| Action | Customer (owner) | Customer (other) | Provider (assigned) | Provider (other) | Provider (unavailable) |
| --- | --- | --- | --- | --- | --- |
| `GET /requests` | own only (full) | own only (full) | assigned (full) + pending unassigned (preview) | assigned (full) + pending unassigned (preview) | same |
| `GET /requests/:id` | ✅ full | 403 `REQUEST_ACCESS_DENIED` | ✅ full always | ✅ preview only while `PENDING` & unassigned; else 403 | ✅ preview only while pending & unassigned |
| `POST /requests/:id/accept` | 403 `INSUFFICIENT_ROLE` | 403 `INSUFFICIENT_ROLE` | Idempotent 200 if `ACCEPTED` by them; 409 if terminal | 409 `REQUEST_ALREADY_ACCEPTED` once taken | 409 `PROVIDER_UNAVAILABLE` |
| `POST /requests/:id/complete` | 403 `INSUFFICIENT_ROLE` | 403 `INSUFFICIENT_ROLE` | ✅ if `ACCEPTED` & assigned; else 409 | 403 `REQUEST_NOT_ASSIGNED_TO_YOU` if another provider owns it; else 409 | 403 `REQUEST_NOT_ASSIGNED_TO_YOU` / 409 |
| `POST /requests/:id/cancel` | ✅ if `PENDING`; else 409 | 403 `REQUEST_ACCESS_DENIED` | 403 `INSUFFICIENT_ROLE` | 403 `INSUFFICIENT_ROLE` | 403 `INSUFFICIENT_ROLE` |
| `PATCH /providers/me/availability` | 403 `INSUFFICIENT_ROLE` | - | ✅ | ✅ | ✅ |

Role-level denials are enforced by `JwtAuthGuard` (401) + `RolesGuard` (403 `INSUFFICIENT_ROLE`); ownership/assignment-level denials are enforced in the service using fresh database state. JWT claims never override current DB state for availability, active flag, or role.

### Error envelope & error codes

Every error response shares one shape (produced by `AllExceptionsFilter`):

```json
{
  "success": false,
  "statusCode": 409,
  "error": "Conflict",
  "code": "REQUEST_ALREADY_ACCEPTED",
  "message": "This request has already been accepted by another provider.",
  "path": "/requests/8a1f0d6e-6a6c-4bd4-9f6a-0f4d8a2c7b11/accept",
  "method": "POST",
  "requestId": "3b0e6f1c-9c53-4a6d-9f0d-5c9c3a1b7e42",
  "timestamp": "2026-12-23T18:22:13.004Z"
}
```

Validation failures (`400`) add a `details` array of `{ field, message }` (unknown properties are rejected because `forbidNonWhitelisted` is enabled). Malformed JSON bodies return the same sanitised `VALIDATION_ERROR` envelope (with no parser internals and a valid `requestId`). Unexpected errors return a generic message without stack traces.

| HTTP | `code` values | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Invalid body, query, UUID path param, coordinate pair, or unknown field |
| 401 | `UNAUTHORIZED`, `INVALID_TOKEN`, `INVALID_CREDENTIALS` | Missing/invalid/expired token, disabled account, bad login |
| 403 | `FORBIDDEN`, `INSUFFICIENT_ROLE`, `REQUEST_ACCESS_DENIED`, `REQUEST_NOT_ASSIGNED_TO_YOU` | Authenticated but not allowed |
| 404 | `REQUEST_NOT_FOUND`, `NOT_FOUND` | Missing request (or unknown route) |
| 409 | `REQUEST_ALREADY_ACCEPTED`, `REQUEST_NOT_AVAILABLE`, `INVALID_STATUS_TRANSITION`, `PROVIDER_UNAVAILABLE`, `PROVIDER_HAS_ACTIVE_REQUEST` | Business-state conflict |
| 429 | `RATE_LIMITED` | Throttler limit exceeded |
| 500 | `INTERNAL_ERROR` | Unexpected server error (logged with stack + `requestId`) |

---

## Preventing duplicate / conflicting assignments

Three independent layers guarantee correctness - the HTTP pre-checks are convenience and good error messages; **the database is the authority**.

### 1. Database constraints (cannot be bypassed)

From `backend/prisma/migrations/20261223000000_init/migration.sql`:

```sql
-- A provider can hold at most ONE active (ACCEPTED) request.
-- COMPLETED requests are not active and therefore do not consume the slot.
CREATE UNIQUE INDEX "service_requests_one_active_per_provider_idx"
    ON "service_requests"("assigned_provider_id")
    WHERE "status" = 'ACCEPTED';
```

```sql
CONSTRAINT "service_requests_assignment_integrity" CHECK (
    ("status" = 'PENDING'   AND "assigned_provider_id" IS NULL     AND "accepted_at" IS NULL     AND "completed_at" IS NULL AND "cancelled_at" IS NULL)
 OR ("status" = 'ACCEPTED'  AND "assigned_provider_id" IS NOT NULL AND "assigned_provider_id" <> "customer_id" AND "accepted_at" IS NOT NULL AND "completed_at" IS NULL AND "cancelled_at" IS NULL)
 OR ("status" = 'COMPLETED' AND "assigned_provider_id" IS NOT NULL AND "assigned_provider_id" <> "customer_id" AND "accepted_at" IS NOT NULL AND "completed_at" IS NOT NULL AND "completed_at" >= "accepted_at" AND "cancelled_at" IS NULL)
 OR ("status" = 'CANCELLED' AND "assigned_provider_id" IS NULL     AND "accepted_at" IS NULL     AND "completed_at" IS NULL AND "cancelled_at" IS NOT NULL)
)
```

Plus `service_requests_coordinates_valid`, `service_requests_distinct_endpoints`, `service_requests_version_non_negative`, user constraints (`users_provider_location_pair`, `users_provider_coordinates_valid`, `users_customer_not_available`, lowercase email), foreign keys to `users`, and unique `reference` / `email`.

### 2. Accept transaction (`RequestsService.accept`)

Inside `prisma.$transaction` (interactive, `maxWait: 5s`, `timeout: 10s`):

1. Load the request.
   - Missing → `404 REQUEST_NOT_FOUND`.
   - Already `ACCEPTED` **by this provider** → return it unchanged (`changed=false`, HTTP `200`, no new notification). Handles repeated taps and concurrent duplicate requests by the same provider.
   - `ACCEPTED` by someone else → `409 REQUEST_ALREADY_ACCEPTED`.
   - Any non-`PENDING` status → `409 INVALID_STATUS_TRANSITION`.
2. Lock the provider row: `SELECT id, role, availability, is_active FROM users WHERE id = $providerId FOR SHARE`.
   - Prevents a concurrent availability change from committing mid-accept; validates role/active/`AVAILABLE` (`409 PROVIDER_UNAVAILABLE` if not available).
3. **One conditional UPDATE:**
   ```sql
   UPDATE service_requests
      SET status = 'ACCEPTED', assigned_provider_id = $providerId,
          accepted_at = now(), version = version + 1, updated_at = now()
    WHERE id = $requestId AND status = 'PENDING' AND assigned_provider_id IS NULL
   ```
   PostgreSQL takes a row lock for the update. For two concurrent accepts on the same request, the first updates one row (`count = 1`); the second blocks until the first commits, then re-evaluates the `WHERE` predicate and updates **zero** rows.
4. If `count = 1` → re-read with relations, commit, emit WebSocket events **after commit**.
5. If `count = 0` → re-read the current state inside the same transaction and classify:
   - owned by this provider (concurrent duplicate by same provider) → return unchanged (`200`, `changed=false`);
   - owned by another provider → `409 REQUEST_ALREADY_ACCEPTED`;
   - still `PENDING`/unassigned (rare transient) → `409 REQUEST_NOT_AVAILABLE`;
   - otherwise → `409 INVALID_STATUS_TRANSITION`.
6. If the **partial unique index** fires because this provider already has a different `ACCEPTED` request (e.g. they simultaneously accept two different requests) Prisma raises `P2002`; the service maps it to `409 PROVIDER_HAS_ACTIVE_REQUEST`.

Result: losing providers get `409` without side effects, the winner emits exactly one `request.accepted`/`request.assigned` fan-out, and notifications are only sent when `changed = true`.

### 3. Complete and cancel use conditional updates too

- **Complete:** `updateMany({ where: { id, assignedProviderId, status: 'ACCEPTED' }, data: { status: 'COMPLETED', completedAt, version + 1 } })`. If zero rows match, the service classifies the reason: missing (`404`), assigned to another provider (`403 REQUEST_NOT_ASSIGNED_TO_YOU`), or wrong status (`409 INVALID_STATUS_TRANSITION`). Two simultaneous completes produce one `200` and one `409`.
- **Cancel:** `updateMany({ where: { id, customerId, status: 'PENDING', assignedProviderId: null }, data: { status: 'CANCELLED', cancelledAt, version + 1 } })`. A cancel racing an accept resolves on the same row lock: exactly one transition succeeds, the other gets `409`.

### How this is verified

`backend/test/concurrency.e2e-spec.ts` runs against real PostgreSQL and proves:

1. **Five different available providers** fire `POST /accept` simultaneously on the same pending request using `Promise.all` → exactly **one** `200`, four `409 REQUEST_ALREADY_ACCEPTED` (or `PROVIDER_HAS_ACTIVE_REQUEST` where applicable), exactly one `ACCEPTED` row in the database with one provider.
2. **One provider accepts two different pending requests simultaneously** → exactly one succeeds, the other fails with `409 PROVIDER_HAS_ACTIVE_REQUEST`, and the database contains only one `ACCEPTED` row for that provider.
3. **Repeated and concurrent accepts by the same provider** → all successful responses return the same `acceptedAt` / `version`, one `ACCEPTED` row, no duplicate notifications.
4. **Direct SQL bypass** of the API confirms the database itself rejects inserting a second `ACCEPTED` request for the same provider (`23505` unique violation) and rejects malformed assignment states (`23514` check violation).
5. **Simultaneous cancel and accept** → exactly one transition wins; the final state is consistent (`ACCEPTED` with provider, or `CANCELLED` with no provider).

---

## Real-time notifications (WebSocket)

- **Transport:** Socket.IO (`/socket.io/`), WebSocket or polling fallback.
- **Authentication:** pass the JWT in the handshake - `io(url, { auth: { token: accessToken } })` (a raw token or `Bearer <token>`; an `Authorization: Bearer …` header is also accepted). The gateway verifies the JWT, confirms the user exists and is active, and rejects the connection with `UNAUTHORIZED` otherwise before any room is joined.
- **Session expiry & deactivation:** each handshake stores the JWT `exp`. A per-socket timer emits `UNAUTHORIZED` with `{ code: "TOKEN_EXPIRED", message }`, removes the socket from all rooms immediately, and disconnects it when the token expires. Independently, every `WS_REVALIDATE_INTERVAL_MS` (default 5000 ms) the gateway re-checks the user row in PostgreSQL and disconnects sockets whose account was deactivated (`ACCOUNT_DISABLED`) or whose role changed (`ACCOUNT_CHANGED`); rooms are also revalidated just before emitting events so a deactivated user cannot receive a new event. The frontend listens for the runtime `UNAUTHORIZED` event, clears the session and shows a single "Session expired" toast.
- **Rooms:**
  - `user:{userId}` - every authenticated socket joins their own room.
  - `role:providers` - every provider socket joins the provider room.
- **Multi-instance fan-out:** when `WS_REDIS_ADAPTER=true` the gateway attaches `@socket.io/redis-adapter` (dedicated pub/sub connections), so events emitted on one API replica reach sockets connected to another. If Redis is unavailable the gateway logs a warning and continues single-instance.

### Events and privacy model

| Event | Emitted to | Payload | When |
| --- | --- | --- | --- |
| `connected` | the connecting socket | `{ userId, role }` | After successful auth & room join |
| `request.created` | `role:providers` | **Redacted preview** of the pending request (no `customerId`, `customer`, or `notes`) | Request created |
| `request.accepted` | `user:{customerId}` | Full request view | Accept committed |
| `request.assigned` | `user:{assignedProviderId}` | Full request view | Accept committed (winner only) |
| `request.feed.changed` | `role:providers` | `{ id, status, action: "accepted" }` - **minimal**, no coordinates, notes, or customer data | Accept committed (so other providers drop it from their feed and refetch via RBAC-scoped REST) |
| `request.completed` | `user:{customerId}` and `user:{assignedProviderId}` | Full request view | Complete committed |
| `request.cancelled` | `user:{customerId}` | Full request view | Cancel committed |
| `request.feed.changed` | `role:providers` | `{ id, status, action: "cancelled" }` - minimal | Cancel committed |

Events are emitted **only after** the database transaction commits, and only when the state actually changed (idempotent accepts and failed requests emit nothing). The frontend reacts to any event by invalidating its React Query `['requests']` cache and showing context-aware toasts; duplicate self-notifications are suppressed by a short-lived action registry.

---

## Redis caching & invalidation

`GET /providers/available` is cache-aside cached in Redis:

- Coordinates are normalised to 5 decimals (~1 m) before querying and keying.
- **Versioned keys:** `serviceflow:cache:providers:v{version}:{lat}:{lng}:{radiusKm}:{limit}`; the counter lives at `serviceflow:cache:providers:version`.
- **TTL:** `CACHE_TTL_SECONDS` (default 30 s) protects against any missed invalidation.
- **O(1) invalidation:** every `PATCH /providers/me/availability` (availability or coordinates) executes `INCR serviceflow:cache:providers:version` after the database update. Old keys become unreachable instantly and expire on their TTL - no `KEYS`/`SCAN` scans. Every key created by ServiceFlow is namespaced under `serviceflow:`.
- **Graceful degradation:** all Redis operations are wrapped; if Redis is unreachable, reads return `null` and the service falls back to SQL while logging a throttled warning.
- **Test cleanup:** `RedisService.clearTestCache()` only deletes `serviceflow:*` keys via `SCAN` + `UNLINK` inside a dedicated non-zero Redis logical database (DB 15 in tests). It refuses to run outside `NODE_ENV=test` or against DB 0 and never uses `FLUSHDB`/`FLUSHALL`, so a shared Redis instance is safe.

---

## Geolocation discovery

- Distances use the **haversine great-circle formula** evaluated in PostgreSQL (`6371 * 2 * ASIN(SQRT(...))`), rounded to 2 decimals, with clamped intermediate values to avoid floating-point domain errors. `src/common/utils/geo.ts` has the equivalent TypeScript helper with unit tests.
- Inputs are validated (`lat` ±90, `lng` ±180, `radiusKm` 0.1–200, integer `limit` 1–50) and all values are bound as SQL parameters (no string interpolation).
- `GET /providers/available` returns only providers with `role = 'PROVIDER'`, `availability = 'AVAILABLE'`, `is_active = true`, non-null coordinates within `radiusKm`, ordered by distance then name; emails are not exposed.
- `GET /requests/available` returns only `PENDING`, unassigned requests within `radiusKm` of the search point, ordered by pickup distance then newest, each with `pickupDistanceKm`.
- Indexes: `users_role_availability_idx`, `service_requests_status_created_at_idx`, `service_requests_assigned_provider_id_status_idx`.
- Distances are straight-line ("as the crow flies"), not road-network routing.

---

## Frontend

A complete two-role dashboard is included as a bonus (the brief did not require a frontend). It is served by Nginx from the `web` container at **http://localhost:8080**.

- **Login** (`/`): branded split-screen with one-click demo account sign-in buttons for Mariam, Omar, Sara (and password visibility toggle). JWT stored in `localStorage`; expired/invalid tokens are cleared on `401`.
- **Customer workspace**
  - Create-request panel with saved Cairo locations or custom coordinates, live route preview, optional notes, validation mirroring the API.
  - Nearby providers discovery (`GET /providers/available`) with radius control and distance badges.
  - Stat tiles, request list with status tabs, pagination, cancellation with confirmation, detail drawer with route, people, timeline and contextual actions.
- **Provider workspace**
  - Availability switch and work-location editor (Cairo presets, custom coordinates, or one-shot browser geolocation via `navigator.geolocation`).
  - Active job card (dark route preview, pickup/drop-off, notes, Complete with confirmation, Details).
  - Nearby requests feed (`GET /requests/available`) with radius chips, distance badges, one-click Accept; disabled with clear explanations when off-duty or already holding a job.
  - "My jobs" tab with All / Accepted / Completed filters, completion and detail drawer.
- **Real-time:** `useRequestSocket` connects Socket.IO with the JWT, shows toasts for relevant events, and invalidates React Query caches so both dashboards update without manual refresh.
- **Design:** custom warm-paper / navy / orange theme, Plus Jakarta Sans + JetBrains Mono (bundled via `@fontsource`, no external CDN), custom SVG route-preview "map", accessible labels, focus rings, reduced-motion support, responsive down to mobile.

Screenshots (captured from the running Compose stack at `http://localhost:8080`):

| Login | Customer workspace |
| --- | --- |
| ![Login screen](docs/screenshots/01-login.jpg) | ![Customer dashboard](docs/screenshots/02-customer-dashboard.jpg) |

| Provider workspace | Live notification over WebSocket (through Nginx) |
| --- | --- |
| ![Provider dashboard](docs/screenshots/03-provider-dashboard.jpg) | ![Provider real-time notification](docs/screenshots/04-provider-realtime.jpg) |

---

## Automated tests

All e2e tests run against a **real PostgreSQL database** (`serviceflow_test`, created and migrated automatically from `backend/.env.test`) and a **real Redis** instance (dedicated DB 15) - no mocking of the database layer. Destructive helpers refuse to run unless `NODE_ENV=test`, the connected PostgreSQL database name passes a runtime `SELECT current_database()` check ending in `_test`, and Redis cleanup is restricted to `serviceflow:*` keys in a non-zero logical database.

```bash
# 1. Start PostgreSQL and Redis (host ports from backend/.env.test; defaults 5432 / 6379)
docker compose up -d db redis

# 2. If your host Redis/Postgres ports differ, copy and edit the test env
cp backend/.env.test.example backend/.env.test

# 3. Run
cd backend
npm test          # 20 unit tests (geo, test-safety guards, log redaction)
npm run test:e2e  # creates/migrates serviceflow_test, then runs 44 e2e tests
```

Current results (verified locally against PostgreSQL 16 + Redis 7):

| Suite | Tests | Coverage |
| --- | --- | --- |
| `src/common/utils/geo.spec.ts` (unit) | 4 | Haversine distance, coordinate validation |
| `src/common/utils/test-safety.spec.ts` (unit) | 14 | `_test` database-name guards, test runtime env checks, dedicated Redis DB index validation |
| `src/config/logger.config.spec.ts` (unit) | 2 | Pino redaction of passwords, tokens, cookies, auth headers and password hashes |
| `test/app.e2e-spec.ts` | 12 | Login success/failure, validation, `/auth/me`, availability patch & RBAC, health, 404/401 envelopes |
| `test/requests.e2e-spec.ts` | 15 | Create/accept/complete/cancel success paths, invalid transitions, repeated complete/cancel, idempotent accept, wrong-role & unrelated-user access, listing scopes/pagination, detail privacy, nearby provider/request discovery + Redis cache invalidation |
| `test/concurrency.e2e-spec.ts` | 5 | Simultaneous multi-provider accept, concurrent dual-accept by one provider, duplicate/concurrent retries, DB-level constraint bypass tests, simultaneous cancel/accept |
| `test/privacy.e2e-spec.ts` | 2 | Unassigned providers get redacted previews in list/detail/nearby; full customer data only after assignment; mixed lists hide other pending requests |
| `test/realtime.e2e-spec.ts` | 3 | Real Socket.IO: redacted `request.created`, full events after assignment, active-socket disconnect on JWT expiry, disconnect on account deactivation |
| `test/safety.e2e-spec.ts` | 7 | Test DB/Redis isolation, non-test DB refusal, `serviceflow:*`-scoped Redis cleanup, non-test/DB0 cleanup refusal, seed refusal in production, no seed password logging, working seeded login |
| **Total** | **64** | **44 e2e + 20 unit - all passing** |

Test design highlights:

- Each e2e suite uses its own freshly seeded users/requests with unique emails or cleanup so suites are order-independent; `--runInBand` avoids cross-suite interference.
- The concurrency tests issue genuinely parallel HTTP requests (`Promise.all`) and assert both response counts and resulting database rows.
- A dedicated test executes raw SQL to prove the partial unique index and integrity CHECK constraints hold even when the API is bypassed.
- Login throttling is configured high in `test/setup-env.ts` so the tests' own login calls are not rate-limited.
- Test isolation guards (`src/common/utils/test-safety.ts`) are covered by unit tests and by e2e tests that attempt to prepare a non-test database, clear Redis outside `NODE_ENV=test`, and target Redis DB 0; all are refused.
- Real Socket.IO clients (`socket.io-client`) connect to a listening test app to prove token-expiry disconnects, deactivation disconnects, and privacy-safe real-time payloads.
- The frontend was additionally smoke-tested end-to-end in a real Chromium browser through the Compose stack: login for both roles, request creation, real-time provider feed update + toast, accept, complete, cancel, location editor, and detail drawer - with zero console errors.

---

## Logging, health & observability

- **Structured logs:** `nestjs-pino` emits JSON logs in production (`LOG_PRETTY=false` in Compose; pretty-printed locally when `LOG_PRETTY=true`).
- **Request correlation:** every request gets an `x-request-id` (reused from the incoming header when present). Error logs, warning/error responses, and the `requestId` in error envelopes all reference the same ID so a failed API call can be traced to its log line.
- **What is logged:** startup routes, request completion with method/path/status/latency, expected domain errors at `warn`, unexpected 5xx errors with stack traces, Redis degradation warnings (throttled), and Socket.IO disconnects at debug.
- **Credential redaction:** pino redact paths (`src/config/logger.config.ts`) censor `password`, `currentPassword`, `newPassword`, `passwordHash`, `accessToken`, `refreshToken`, `token`, request-body password/email fields, `Authorization`/`Cookie` request headers and `Set-Cookie` response headers (including nested objects) to `[REDACTED]`; unit tests verify the redaction.
- **Seed logging:** `prisma/seed.js` never prints demo emails/passwords; it only reports completion and refuses to run outside `NODE_ENV=development`.
- **Health endpoint:** `GET /health` reports database and Redis connectivity, uptime and timestamp; Compose uses it for the `api` container health check, and `web` starts only after `api` is healthy.
- **Cache observability:** Redis fallback and Socket.IO Redis-adapter warnings are rate-limited to one log per 10 seconds per source.

---

## Security

- **Passwords:** hashed with bcryptjs (cost 12); never returned by any endpoint or log. Login compares against a dummy hash for unknown emails to equalise timing.
- **Tokens:** HS256 JWT with configurable expiry (default 1h), secret minimum length enforced at startup (≥16 chars). The strategy re-loads the user and rejects inactive accounts, so disabling a user invalidates access immediately.
- **RBAC:** global `JwtAuthGuard` (opt-out via `@Public()`), `RolesGuard` for role-restricted routes, and service-level ownership/assignment checks against fresh DB state.
- **Data privacy:** customers see only their own requests; providers see assigned requests in full plus pending unassigned work as redacted previews (no `customerId`, `customer`, or `notes`); other customers' and providers' completed/cancelled requests return `403`; WebSocket rooms enforce the same boundaries and `request.created` carries only the preview; only safe user fields are serialised.
- **WebSocket session lifecycle:** active sockets are disconnected at JWT expiry (`UNAUTHORIZED` + `TOKEN_EXPIRED`) and periodically re-checked against PostgreSQL for deactivation or role changes; pre-emit revalidation prevents events reaching revoked accounts.
- **Test isolation:** destructive test helpers guard on `NODE_ENV=test`, actual DB name `_test`, and a dedicated non-zero Redis DB with prefix-scoped key cleanup only.
- **Demo seed:** development-only (`NODE_ENV=development`) and silent about credentials in logs.
- **Input validation:** global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted`, and explicit transforms. Coordinates bounded; string lengths capped; UUID path params validated; request body size limit is Express's default.
- **HTTP hardening:** Helmet (CSP disabled only so Swagger UI can render inline assets), CORS allow-list with credentials, `trust proxy` set to 1 hop for correct client IPs behind Nginx.
- **Rate limiting:** global per-IP limit (300/min default) plus a stricter login limit (20/min default, configurable via env).
- **SQL injection:** Prisma parameterises all queries; raw SQL uses tagged-template parameters only.
- **Secrets:** `.env`, `.env.test` and local overrides are git-ignored; only `.env.example` templates with clearly labelled local demo values are committed.
- **Containers:** multi-stage builds, production-only dependencies, API runs as a non-root user, Nginx serves static assets with gzip and security headers.

---

## Assumptions & limitations

**Assumptions**

1. **Accounts are seeded only.** Per the brief there is no registration, email verification, or password recovery. New accounts would be added via the seed script or directly in the database.
2. **Single active request means one `ACCEPTED` request.** Pending requests are unassigned and do not occupy a provider's slot. A provider may be `AVAILABLE` while holding an active request; the API simply refuses new accepts with `PROVIDER_HAS_ACTIVE_REQUEST` until the active one is completed.
3. **Providers act on their own availability.** Only the authenticated provider can change their own availability/location.
4. **A request's lifecycle is strictly linear.** No re-opening completed/cancelled requests, no customer cancellation after acceptance, no admin overrides.
5. **Distance means great-circle distance** between WGS84 coordinates, not road distance.
6. **"Nearby" uses the provider's saved location**, updated explicitly via `PATCH /providers/me/availability` (or the UI's preset/browser-geolocation picker) - not continuous GPS streaming.
7. **Demo credentials and default secrets are for local evaluation only.**

**Limitations / deliberate non-goals**

- No automated request expiry, background matching, provider re-assignment, or notifications when an accepted job sits idle. (A provider could hold an accepted request indefinitely; an expiry/reassignment job would be a natural extension.)
- No refresh-token rotation, server-side token revocation/blacklist, or logout endpoint; JWTs simply expire (active WebSocket connections are disconnected at expiry, and deactivated accounts are disconnected within `WS_REVALIDATE_INTERVAL_MS` via periodic DB re-checks). Production would add short-lived access + refresh tokens and a revocation list.
- Rate limiting is in-memory per API instance (`@nestjs/throttler` default storage); horizontally scaled deployments would switch to a Redis-backed throttler storage.
- Redis caching is applied to provider discovery only; request lists are always read live to keep feeds fresh and correct.
- No file uploads, payments, chat, ratings, push/email/SMS notifications, or map-tile rendering (the UI renders a stylised SVG route sketch).
- WebSocket delivery is best-effort (at-most-once): clients must refetch via REST on reconnect; the React Query invalidation + polling fallback covers missed events.
- Only local Docker Compose is supplied; no cloud deployment/TLS/IaC or CI pipeline.
- The frontend is a bonus and intentionally kept to a single-page dashboard per role; it has no automated browser test suite in the repo (it was smoke-tested manually via browser automation during verification).

---

## AI tool disclosure

In line with the assessment's request for transparency: **this submission was built with the assistance of an AI coding agent (OpenCode)** for architecture planning, code generation (backend, frontend, tests, Docker configuration, and documentation), and verification support. All requirements were mapped to concrete code, and the result was exercised against a real running stack:

- `npm run build` and `npm run typecheck` (backend and frontend),
- 20 unit tests + 44 end-to-end tests against PostgreSQL 16 and Redis 7,
- full `docker compose up --build` with live HTTP, WebSocket, and Swagger checks,
- real-browser smoke tests of both dashboards.

---

## Submission notes

- **Source & Git:** the project lives in this repository. Local environment files (`.env`, `backend/.env`, `backend/.env.test`), `node_modules/`, `dist/` and build caches are excluded via `.gitignore`; only `.env.example` templates containing local demo defaults are tracked. To push to GitHub:

  ```bash
  git remote add origin git@github.com:<your-user>/serviceflow.git
  git push -u origin main
  ```

- **Where to look first when reviewing:**
  1. `backend/prisma/migrations/20261223000000_init/migration.sql` - database-level invariants.
  2. `backend/src/requests/requests.service.ts` - accept/complete/cancel transactions and discovery queries.
  3. `backend/test/concurrency.e2e-spec.ts` - proof of race safety against real PostgreSQL.
  4. `backend/src/notifications/notifications.gateway.ts` - authenticated WebSocket rooms and privacy model.
  5. `frontend/src/pages/CustomerPage.tsx` and `ProviderPage.tsx` - the two dashboards.
- **Runnable API examples:** [`docs/api-examples.http`](docs/api-examples.http).
- **OpenAPI:** live at `/docs` and `/docs-json`, exported at [`docs/openapi.json`](docs/openapi.json).
