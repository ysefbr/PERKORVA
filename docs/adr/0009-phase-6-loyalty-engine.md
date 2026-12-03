# ADR 0009 — Phase 6 loyalty engine

- Status: accepted
- Date: 2026-12-03
- Plan references: §9.7, §9.8, §10, §11, §19.6, §26.3, §26.6, §26.13, §26.15, §28 P6

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Migrations | `0009_loyalty_programs` and `0010_loyalty_core` (plan file names `0007_…`, `0008_…`). `idempotency_keys` already exists since `0007_services_staff` | Numbering continues from the applied migrations |
| 2 | Engine shape | The engine (`modules/loyalty/engine.ts`) is pure and returns a **plan** (cycles to insert/update, ledger entries, rewards to issue/cancel, recalculation). Services lock, load one customer's state, call the engine and persist the plan. The property tests run the same functions against an in-memory model | One implementation for the API, the model tests and reconciliation (§11.6, §26.3) |
| 3 | Recalculation entry signs | `recalc_reversal` / `recalc_rebook` may be negative or positive; the plan's "reversal < 0, rebook > 0" checks were not added. Each entry's sign follows its source | A superseded tail can hold a negative adjustment (a correction or a partial refund in the active cycle); with positive-only rebooks it could never balance to 0 (I1), so the void would fail. I6 is unchanged and checked by reconciliation |
| 4 | Plan bug in `assert_cycle_balanced` | `IF tg_table_name … THEN new.id ELSE new.cycle_id` instead of the plan's `CASE` | The `CASE` form reads `new.cycle_id` on `loyalty_cycles`, which has no such column (runtime 42703): every cycle insert would fail. Found by the §26.13 tests |
| 5 | Void classification details | Case A also requires that the reversal keeps the active cycle ≥ 0 and that the visit has no live partial refund; otherwise the void recalculates (case B) | A negative correction or a partial refund can make a plain reversal go below 0 |
| 6 | Partial refunds of a voided visit | Dropped with the visit during recalculation (their net becomes 0, I6) | Refunding points of a visit that no longer counts would remove them twice |
| 7 | Negative facts in a replay | A negative adjustment that no longer fits the rebuilt active cycle is dropped (net 0) and listed in the void response (`droppedAdjustments`) and its audit row | I6 allows only "fully kept" or "fully dropped"; progress never goes below 0. The owner sees it and may post a new correction |
| 8 | Partial refund with nothing to remove | `422 REFUND_NOT_APPLICABLE {reason: 'no_points_to_remove'}` (new code); also `{reason: 'not_per_amount'}` for other visits (§19.6 lists a bare 422) | Every recorded refund has a ledger entry, so later refunds compute from exact cumulative amounts (I13) |
| 9 | Quote | `POST /visits/quote` never rejects for a missing amount or an active cooldown: it returns `amountRequired`, `suggestedEligibleAmountMinor` and `cooldownUntil` | The confirmation sheet needs the suggestion before the amount is typed |
| 10 | Program states | Draft program (no version): visits and adjustments answer `409 PROGRAM_NOT_ACTIVE`. Paused: 0-point visits, redemption allowed (§11.3 rule 8). The draft program is created with the tenant (§14.1 step 3) and lazily for tenants created before P6 | — |
| 11 | `PUT /loyalty/program` | `Idempotency-Key` optional (not in the §10.5 required list); L1b lock on the program row | T6 claims a key when one is sent |
| 12 | Extra read endpoint | `GET /t/{slug}/customers/{id}/loyalty` (progress, cycles, ledger, rewards) for the B-07 cycles and ledger tabs | The P6 frontend needs them; `/cycles/{id}` alone would need N calls |
| 13 | Jobs | `loyalty.expire_rewards` hourly (:05) and `loyalty.reconcile` nightly (02:30 UTC, last 25 h). Fan-out uses two resolvers that return tenant ids only (`tenants_with_due_rewards`, `tenants_with_loyalty_activity`). Expiry runs one customer per transaction (L2 → L5) | §11.13, §10.2 |
| 14 | Deferred enqueues | `wallet.customer_changed`, `wallet.tenant_changed` and `notify.reward_unlocked` are not enqueued yet | Their queues arrive with wallets (P7/P11) and notifications (P9) |
| 15 | Monotonic ids | `uuidv7()` is monotonic within the process (RFC 9562 §6.2 method 2) | Rows of one transaction share `created_at`; ordering by `(created_at, id)` must follow creation (ledger, audit) |
| 16 | `per_amount` gate (DEC-25) | Requires the plan's `earning_models` AND `loyalty.per_amount.enabled = true`, else `402 EARNING_MODEL_NOT_IN_PLAN`. The flag stays false in dev and production; §26.15 is green, so staging may enable it | §28 P6 per-amount gate |
| 17 | Test volume | Pure-model property tests: 300 runs per PR (sequences up to 200). Database property test: 50 runs per PR (sequences up to 40), comparing the database with the model after every step. Concurrency tests use 12 connections | §26.3; the nightly CI job can raise both |
