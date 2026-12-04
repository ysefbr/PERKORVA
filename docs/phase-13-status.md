# Phase 13 status (plan §28 P13 — hardening and production readiness)

Updated 2026-12-04. Decisions: [ADR 0016](adr/0016-phase-13-hardening.md).

## Engineering scope

| P13 item | Where | Result |
| --- | --- | --- |
| k6 load (mixed categories and models) | `load/k6/mixed.js`, `npm run load:seed -w @lp/api`, [runbook](runbooks/load-test.md) | Script and seed done; local runs below. **The plan target must be confirmed on staging** |
| External penetration test | [scope](security/pentest-scope.md), [self-assessment](security/pre-pentest-assessment.md) | Ready to brief a firm; the test itself is external |
| Backup and PITR restore drill | `ops/backup/`, `npm run restore-check`, `.github/workflows/restore-drill.yml`, [runbook](runbooks/restore-drill.md) | Logical backup + restore drill done locally; PITR half needs the production database (EXT-09) |
| Alerts and runbooks | `core/observability`, `ops.monitor`, [runbooks](runbooks/README.md) | 9 alert codes (§27.4 list), 10 runbooks |
| §26.16 on production-like data | `test/perf/category-change.prodlike.test.ts` | Green |
| Full §26.13–§26.17 regression | DB, unit, browser suites | Green (below) |

## Evidence

**Tests**: 252 database tests (route and RBAC matrices, key rotation, operations, restore check, TOTP
replay), API unit 76, card 18, contracts 91, ui 3; lint and typecheck clean in every workspace;
`npm audit`: 0 vulnerabilities; bundle secret scan: 72 files, no findings.

**Browser (Playwright, built apps with production headers)**: 10/10, four consecutive green runs:
§26.17 journey in barbershop (per visit), spa (per amount: suggested amount, override with a reason,
several thresholds in one visit) and car wash (attribute), each with database assertions (ledger sums =
visit points, one active cycle, rewards, audit rows), the card updated and redeemed, no card token in API
URLs, no cookie from the card app, no CSP violation; PWA: offline badge, +8 days QR hidden, +31 days entry
gone, 410 purge, "Remove from this device", dots vs bar; Arabic RTL run with screenshots; header checks.

**Load (local Docker, production image, 1 vCPU per API replica, one machine for everything)**:

| Run | Offered | visit p95 | card p95 | Errors |
| --- | --- | --- | --- | --- |
| 1 replica, 45 s | 250 req/s (50 visits/s + 150 cards/s) | 143 ms | 113 ms | 0 % |
| 3 replicas, **15 minutes** | 250 req/s | **59 ms** | **31 ms** | **0 of 225,003** |
| 3 replicas, plan target | 500 req/s (100 + 300) | saturated | saturated | — |

The machine could not run the database, three replicas and k6 at the full plan rate (all cores busy).
Capacity model: one 1-vCPU replica ≈ 250 requests/s; the target needs ≥ 3 replicas (run 4 at launch).
EXPLAIN check (top 20 statements by time, `pg_stat_statements`): all index scans, mean ≤ 0.62 ms; the two
lookup functions `resolve_card_link` / `resolve_membership` are the largest share (0.6 / 0.4 ms).

**Wallet queue**: 10,000 Apple pass updates delivered in **7 min 16 s** including the 30-second fan-out (target < 10 min) after the worker
fix (it was 0.5 jobs/s before).

**§26.16 on 50,000 customers / 275,000 visits**: preview 31 ms, confirm 24 ms, reversal 22 ms; 13 tables
byte-identical; stale preview refused; visits still recorded; history and audit present.

**Restore drill (local)**: 380 MB database (50,000 customers, 274,859 visits): backup 17 s (42 MB dump),
restore 15 s, check 0.4 s — migrations, row counts, invariants I1–I4 and RLS catalog all passed.

**Analytics p95** (P12, re-run on the corrected fixture): unchanged, all < 500 ms.

## Fixed during P13 (found by the new tests and drills)

Confirm-visit button disabled for per-visit/per-service programs; expired card shown on the card's first
screen; all processes exiting on a database restart; keep-alive resets behind a proxy; job throughput
capped at 0.5/s per queue; TOTP code replay; 2 high advisories (joi). Details in the
[self-assessment](security/pre-pentest-assessment.md).

## §29 launch acceptance

| Criterion | State |
| --- | --- |
| G0 signed; no deferred feature promised | Done (DEC-37); forbidden-terms checks green |
| Pilots in ≥ 3 categories for ≥ 2 weeks | **Open** (EXT-12, pilot period) |
| Category matrix §26.14 incl. admin-created category | Green at API level; attribute fields seen in the browser (car wash journey) |
| §26.13 constraints, loyalty correctness, void cases, expiry | Green |
| Property and concurrency suites at nightly budget | PR budget green; nightly budget (10,000 model runs, 1,000 database runs) implemented as the `nightly-property` CI job; model budget run locally (below); database budget runs nightly in CI |
| Reconciliation over the pilot period: zero violations | **Open** (pilot) — alert `loyalty_reconciliation` in place |
| §26.15 amounts and audit completeness | Green |
| Owners reviewed flagged visits in the pilot | **Open** (pilot) |
| §26.16 on production-like data | Green |
| RLS catalog, cross-tenant route matrix, RBAC matrix, credential isolation | Green (generated matrices added in P13) |
| `lp_platform` only in admin-api; penetration test without open high/critical | Code: yes. **Pen test open** (external) |
| Onboarding < 15 min, scan-to-confirm medians, card LCP < 1.5 s on 4G, fr/ar reviewed | **Open**: pilot measurements and a native-speaker review of the Arabic texts |
| DEC-02, DEC-03, DEC-24 applied | **Open** (class C) |
| EXT-05 tax, EXT-06 legal sign-off, terms wording | **Open** (class C) |
| Restore drill with PITR within 30 days; alerts and runbooks | Alerts and runbooks done; **PITR drill open** (EXT-09) |
| Manual payments verified; gateway only if EXT-04 | Manual payments verified in tests; gateway open |
| Wallets only where EXT-01/02/03 complete | Flags off by default |

## Class C prerequisites (owner actions before production)

| ID | Item | State |
| --- | --- | --- |
| DEC-02 / EXT-07 | Domain and DNS | Open — then run `node scripts/security-headers.mjs --domain …` and set the Vercel/Railway domains |
| DEC-24 | Product name (applied everywhere: `PRODUCT_NAME`, `{PRODUCT}` placeholders, Pass Type ID) | Open |
| DEC-03 / EXT-05 | Legal entity; tax confirmations | Open — invoices stay specimens until confirmed (hard block) |
| DEC-12 / EXT-04 | Payment gateway | Open — launch with manual payments |
| DEC-13 / EXT-08 | Email provider, SPF/DKIM/DMARC | Open — no provider adapter yet |
| DEC-14 / EXT-09 | Production PostgreSQL with PITR | Open — then the PITR half of the restore drill |
| DEC-20 | Retention periods | Defaults applied (90-day content, 1-year rows, 12-month backups) — confirm |
| DEC-23 | Pilot data handling | Open |
| EXT-06 | Legal review (privacy, terms, DPA, messaging consent, Sentry as processor) | Open |
| EXT-01/02/03 | Apple and Google wallet accounts | Open — flags stay off |
| EXT-12 | Pilot businesses in ≥ 3 categories | Open |
| — | Install the Renovate app; add `BACKUP_*` secrets for the restore-drill workflow; Sentry project and DSNs | Open (owner, when accounts exist) |

## Not done in P13

- The plan-target load run (100 visits/s + 300 card loads/s for 15 minutes) on staging infrastructure.
- PITR restore drill (needs the production provider), the external penetration test, pilot measurements.
- Apple pass authentication-key rotation (pass reissue job) — needed only before Apple Wallet goes live.
- Fuzzing of search and filter parameters (§25); pixel baselines for the RTL screenshots.
