# Phase 6 status (plan §28 P6 — loyalty engine)

Updated 2026-12-03.

## Done and verified (backend)

| Area | What | Evidence |
| --- | --- | --- |
| Database first | `0009_loyalty_programs`, `0010_loyalty_core`: exclusive field sets, eligibility and reward-service triggers, visit amount provenance, visit immutability (column grants + trigger), partial-refund ledger fields, commit-time balance triggers | `loyalty-constraints.test.ts` (§26.13: V1–V15, R1–R9, templates, provenance, immutability, ledger, RLS catalog) — green before any endpoint |
| Engine | `per_visit`, `per_service`, `per_amount`; cap; overflow across cycles; four reward types; `formatReward`; suggestion, classification and review flags; partial-refund points; void classification NC/A/B/C; tail recalculation | `loyalty-engine.test.ts` (unit, §11.15 examples, 300 property runs × 2) |
| Program (T6) | Get, templates with prefilled rules, rules change → version n+1, preview, activate, pause, versions; plan and flag gate | `loyalty.test.ts` |
| Visits (T1, T3) | Quote, record (IK), list, get, void preview, void (IK) with recalculation and write-off, review, partial refund | `loyalty.test.ts`, `loyalty-concurrency.test.ts` |
| Rewards (T2, T5) | List, redeem (IK, expired → 410 committed), cancel | `loyalty.test.ts` |
| Adjustments (T4) | Positive (may issue rewards), negative (active cycle, ≥ 0), size limit, re-auth threshold | `loyalty.test.ts` |
| Jobs (T7) | Hourly expiry (one customer per transaction), nightly reconciliation (I1–I13, audited, never fixed) | `loyalty.test.ts`, `loyalty-concurrency.test.ts` |
| Elsewhere | Progress and rewards in customer list/profile, QR resolve and the card; loyalty summary in the category-change preview; `SERVICE_IN_ACTIVE_REWARD`; onboarding loyalty step and `activate-program` | `loyalty.test.ts` |

Totals: **165 database tests** and the unit suites pass; lint and typecheck clean.

## Acceptance (§28 P6)

- [x] §26.3 property tests over random configurations of all models (overrides, reviews, partial refunds included): zero invariant violations — pure model 300 runs; database 50 runs comparing database and model after every step.
- [x] §26.6 concurrency, including multi-threshold spend visits: no deadlocks, no 500/503.
- [x] §26.15 green → the per-amount flag may be enabled in staging (it stays off by default).
- [x] Expired redemption → `410` committed; recalculation cancellations fill every cancellation column.
- [x] The §11.15 worked examples pass as integration tests.
- [x] A plan without `per_amount` cannot create such a version.

## Not done yet: frontend

B-12 rules form and preview, the onboarding loyalty and activate steps, profile cycles and ledger tabs, and the loyalty section of the category-change preview.

## Configuration

No new environment variables. To try spend-based programs locally, set the platform flag:
`update platform_settings set value = 'true' where key = 'loyalty.per_amount.enabled';` (as `lp_platform` or the owner).

## Deferred

- Wallet and notification jobs after visits and rewards (P7, P9).
- Write-off monthly report and the weekly pending-review email (notifications, P9).
- Visit recording, redemption and void screens (B-08–B-11) arrive in P8 as planned.
