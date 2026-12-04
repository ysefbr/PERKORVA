# Load test (k6)

Plan §26.10 targets, measured on **staging** before launch and after changes to hot paths:

- 100 visits/s for 15 minutes across all earning models: `POST /visits` p95 < 300 ms, errors < 0.1 %;
- 300 card loads/s: p95 < 200 ms;
- seeded data: 1,000 tenants in mixed categories × up to 5,000 customers.

## 1. Seed a load database

The seed creates businesses through the real API code (six categories, the three earning models), then
bulk-inserts customers with card and QR credentials, and writes `.data/load/fixtures.json` (staff
sessions, branch, services and 50 customers per business). It **recreates** the database named by
`TEST_DATABASE_NAME`; never point it at a database you need.

```sh
cd apps/api
export TEST_DATABASE_NAME=loyalty_load \
  TEST_DATABASE_ADMIN_URL=postgres://postgres:…@host:5432/postgres \
  TEST_DATABASE_OWNER_URL=postgres://lp_owner:…@host:5432/loyalty_load \
  TEST_DATABASE_APP_URL=postgres://lp_app:…@host:5432/loyalty_load \
  TEST_DATABASE_PLATFORM_URL=postgres://lp_platform:…@host:5432/loyalty_load
LOAD_TENANTS=1000 LOAD_CUSTOMERS_MAX=5000 npm run load:seed
```

The fixtures carry test keys, so the API under test must use them: `CSRF_SECRET` and
`MFA_ENCRYPTION_KEY_V1` = base64 of 32 bytes `0x09`, `TOKEN_PEPPER_V1` = 32 × `0x03`,
`QR_DERIVATION_KEY_V1` = 32 × `0x05`, `APP_ORIGIN=https://app.test.invalid`. Use a dedicated staging
environment for this, never production keys.

## 2. Run

```sh
docker run --rm -v "$PWD/load/k6:/scripts:ro" -v "$PWD/.data/load:/load" \
  -e BASE_URLS=https://staging-api.<domain> -e DURATION=15m grafana/k6 run /scripts/mixed.js
```

`VISITS_RATE` (default 100/s) and `CARD_RATE` (300/s) set the open-model arrival rates. With several
replicas behind a load balancer use one URL; to spread load over replicas directly, list them in
`BASE_URLS`. Thresholds in the script fail the run when a target is missed.

The client simulates many customers by sending `X-Forwarded-For` (the API trusts one proxy hop, as in
production); otherwise the per-IP card rate limit (120/min) would throttle the test itself. Keep at least
~150 businesses: staff QR scans are limited to 60 per minute per member.

## 3. Read the result

- `http_req_duration{name:visit}` / `{name:card}` p95 against the targets; `http_req_failed` per name.
- `dropped_iterations` > 0 or "Insufficient VUs" means the system (or the client) fell behind: the
  latency numbers are then queueing, not service time.
- During the run: replica CPU, database CPU, `pg_stat_activity` (many `idle in transaction` = CPU-bound
  API holding transactions), `ALERT http_p95` lines.
- `pg_stat_statements` (if enabled) for calls per request and the slowest statements.

## Capacity reference (P13, local Docker, production image, one CPU per API replica)

| Setup | Offered | visit p95 | card p95 | Errors |
| --- | --- | --- | --- | --- |
| 1 replica | 200 req/s (40 visits/s + 120 cards/s) | 36 ms | 19 ms | 0 % |
| 1 replica | 250 req/s (50 + 150) | 143 ms | 113 ms | 0 % |
| 3 replicas, 15 minutes | 250 req/s (50 + 150) | 59 ms | 31 ms | 0 of 225,003 |

One API replica on one vCPU is CPU-bound at about **250 requests/s** (a visit is two requests: QR
resolve + visit). The plan target (100 visits/s + 300 cards/s = 500 req/s) therefore needs **at least 3
api replicas of 1 vCPU** (≈ 65 % CPU each), plus headroom: run 4 in production at launch and scale on
the `http_p95` alert. Re-measure on staging: these local numbers share one machine between the database,
the replicas and the load generator.
