# ADR 0011 — Phase 8 counter, history, rewards, dashboard, audit

- Status: accepted
- Date: 2026-12-03
- Plan references: §17, §19.6, §19.7, §21.4, §22 (B-03–B-11, B-18), §26.17, §28 P8

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Analytics | SQL over operational tables with day and month boundaries in the business's time zone; endpoints `overview`, `visits` (series), `customers`, `rewards`, `staff` (needs `analytics_advanced`, else 402), `write-offs`. No rollup table | §17: a rollup only if p95 > 500 ms on a 50,000-customer tenant (not measured yet) |
| 2 | Series granularity | Fixed SQL fragments chosen from a map (`day` / `week` / `month`), never string-built SQL | §3.3 rule 4 |
| 3 | Audit query | `GET /audit` under the tenant's RLS; `action` is an exact action or a group prefix; cursor on `(created_at, id)`; the actor's member name and a customer target's display name (none for anonymized customers) are joined in | B-18 |
| 4 | Enriched lists | `GET /visits` and `/visits/{id}` add customer, service names and quantities, location, performer and recorder names; `GET /rewards` adds customer, location and redeemer names. `GET /customers/{id}` and QR resolve add `lastServiceIds`; `GET /customers?hasReward=true` | B-08, B-09, B-11 columns and defaults without N+1 calls |
| 5 | Visit sheet | One Idempotency-Key per opened sheet; quote debounced 300 ms; the suggestion pre-fills the amount until staff type; a changed amount reveals the required reason; an increase without `visits:amount_override` blocks the button with "Ask a manager"; staff see the cooldown time, owners and managers can override with a reason. The camera ignores codes while a sheet is open | §11.16, B-08 |
| 6 | Success panel | Returns to the scanner after 4 seconds, except when a reward was just unlocked: then it waits for "Redeem now" or "Later" | An auto-close would hide the redemption choice |
| 7 | Retry | The web client retries a `503 TRANSIENT_CONFLICT` once after `Retry-After`, with the same request and Idempotency-Key | §10.4, B-08 errors |
| 8 | Offline (business app) | A banner; TanStack Query's online network mode holds queries and mutations until the connection returns | §21.4 |
| 9 | Current location | Remembered per business on the device; restricted members only see their branches | B-04 "Location ▾", branch scope |
| 10 | Dashboard chart | One series (visits per day), brand-600 bars in light mode and brand-500 in dark mode (both ≥ 3:1 against their surface, validated), ≤ 24 px columns with a 4 px rounded top and 2 px gaps, tooltip on hover and focus, table view | dataviz rules |
| 11 | Contracts in the web bundle | Money helpers are imported from `@lp/contracts/money` | Keeps the shared chunk small; initial dashboard JS ≈ 212 KB gzip (budget 250 KB) |
| 12 | Main journey | §26.17 runs at API level in three categories (`journey.test.ts`): registration, templates and attributes, loyalty template edited and previewed, customer and card, QR resolve, visits (spa: suggestion accepted and a manager override), multi-threshold visit, dashboard and card, redemption; database state asserted at each step | The browser version needs Playwright, not available here |
