# Phase 6 status (plan §28 P6 — loyalty engine)

Updated 2026-12-03 (screens added).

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

## Done: Phase 6 screens

| Screen | Route | What |
| --- | --- | --- |
| B-12 | `/t/:slug/loyalty` | Summary in plain words, activate / pause with confirmation, rules form adapting to the earning model (models outside the plan locked), eligible services (points per service for `per_service`), reward type fields, validity, cooldown presets, category template shortcut, live server preview, "keeps previous rules" confirmation, version history |
| B-02 step 6 | `/t/:slug/onboarding/loyalty` | Template cards ("10 visites → Coupe offerte") or start from scratch, then the same form |
| B-02 step 8 | `/t/:slug/onboarding/finish` | Summary and "Activate the program", then register the first customer or open the scanner |
| B-07 | `/t/:slug/customers/:id` | Progress (`ProgressDisplay`: dots ≤ 20, bar above), available rewards, Rewards / Cards (cycles) / Movements (ledger) / Consent tabs |
| Elsewhere | — | Progress and rewards in the customer list and after a scan (with the cooldown time); loyalty section in the category-change preview; "Finish setting up" on the home page; progress and rewards on the customer card |

Verified: typecheck, lint, every literal translation key present in fr (en/ar typed against fr), production builds (initial JS ≈ 177 KB gzip), and a smoke run through the web and card proxies (template → preview → save v1 → activate → visit → cooldown → profile tabs → card → category-change preview).
Not yet checked by hand in a browser.

## Configuration

No new environment variables. To try spend-based programs locally, set the platform flag:
`update platform_settings set value = 'true' where key = 'loyalty.per_amount.enabled';` (as `lp_platform` or the owner).

## Deferred

- Wallet and notification jobs after visits and rewards (P7, P9).
- Write-off monthly report and the weekly pending-review email (notifications, P9).
- Visit recording, redemption and void screens (B-08–B-11) arrive in P8 as planned.
