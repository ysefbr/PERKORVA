# Alerts

Every alert is one JSON log line at level `error` (50) with an `alert` field, and, when `SENTRY_DSN` is
set, a Sentry event tagged `alert:<code>`. Configure the log drain (Better Stack, Axiom or similar) to
notify on `alert` being present. Each process raises a given alert key at most once per throttle window.

| Code | Raised by | Condition (plan §27.4) | Throttle | First steps |
| --- | --- | --- | --- | --- |
| `http_5xx_rate` | api, admin-api (each replica, every minute) | More than 1 % of requests answered 5xx over the last 5 minutes (at least 20 requests) | 15 min | Look for `unhandled error` lines and Sentry issues with the same `requestId`; check `/readyz`; recent deploy? → roll back ([incident response](incident-response.md)) |
| `http_p95` | api, admin-api | p95 latency above 1 s over the last 5 minutes | 15 min | CPU of the replicas (one replica handles about 250 requests/s, see [load test](load-test.md)); database CPU and slow queries; add a replica |
| `queue_lag` | worker (`ops.monitor`, every 5 min) | A queue's oldest due job waits more than 5 minutes | 30 min per queue | Is the worker running and logging `ops monitor ok`? Worker logs for that queue; a missing key (e.g. `TOKEN_PEPPER_V{n}`) disables notification and wallet handlers |
| `dead_letters` | worker | Jobs that failed for good or went to `wallet.dead_letter` exceed 1 % of jobs finished in the last hour | 60 min | Admin → Operations → dead letters: read the error, fix the cause, retry from there ([wallet outage](wallet-provider-outage.md)) |
| `deadlocks` | worker | `pg_stat_database.deadlocks` increased since the previous check | 15 min | [Deadlock investigation](deadlock-investigation.md) |
| `certificate_expiring` | worker | A wallet provider certificate expires in fewer than 30 days | 24 h per provider | [Apple certificate renewal](apple-certificate-renewal.md) |
| `payment_unmatched` | worker | At least one payment webhook in the last 24 hours matched no payment | 6 h | Admin → Billing → payment events; [payment outage](payment-provider-outage.md) |
| `loyalty_reconciliation` | worker (nightly `loyalty.reconcile`) | A customer's ledger, cycles or rewards break an invariant (§11.5) | none | Audit rows `security.loyalty_reconciliation_violation` name the customer; do not edit data by hand; escalate to engineering |
| `restore_check_failed` | restore-check CLI (monthly workflow, drills) | A restored copy failed migrations, row counts, invariants or the RLS catalog | none | [Restore drill](restore-drill.md): keep the scratch copy, read the report |

## Liveness without an alert line

- **Worker:** `ops.monitor` logs `ops monitor ok` every 5 minutes. Configure an "absence" alert: no such
  line for 15 minutes means the worker (or its scheduler) is down.
- **API / admin-api:** uptime checks on `/healthz` (process) and `/readyz` (database) every minute.
- **Backups:** the backup job prints `{"backup":"ok",…}`; alert when it is absent for 26 hours.
