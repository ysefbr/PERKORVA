# ADR 0018 — Engineering gaps closed after P15

- Status: accepted
- Date: 2026-12-04
- Context: the items listed as "not done" in the P13 and P15 status documents that need no owner input
  (the owner chose this over a staging-deployment prep, P14, or a pause).

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Unused dependency | `i18next` removed from `apps/api` (no import anywhere; emails use code templates) | Minimal dependencies |
| 2 | Apple auth-key rotation | Migration `0017`: `pending_auth_token_hash` / `pending_auth_key_version` on `wallet_passes`; `resolve_wallet_pass` returns them; definer `tenants_with_stale_apple_auth`. The worker's `security.rotate_credentials` stores the new token's hash as pending and queues a sync; `pass.json` carries the pending (new) token; the device fetches with its old token, receives the new one, and its first call with it promotes it (the old one then stops). `APPLE_PASS_AUTH_KEY` is a key ring; env validation no longer requires V1, and a pass whose key was retired is rebuilt with the current key | PassKit devices authenticate with the token inside the pass they hold: a new token must reach the device before the old one is dropped. Verification uses stored hashes only, so retiring the key never locks a device out |
| 3 | Fuzzing (§25) | `test/db/fuzz.test.ts`, generated from the route registry: every tenant and platform `GET` list/search route with random query parameters (27 names; random strings, graphemes, numbers, dates, UUIDs and injection payloads) — 600 + 300 cases per PR, 5,000 + 2,000 nightly. Must answer 2xx or a problem+json 4xx, never 5xx, never another business's data | First run found a 500: `z.coerce.date()` accepted extended years (`-089414-…`) that PostgreSQL rejects. All query dates now use `queryDate` (years 1970–9999) |
| 4 | Lighthouse (P15.9/10) | `npm run lighthouse -w @lp/site` against the served build: Home, Pricing, one category page and Arabic Home, mobile with Lighthouse's default throttling; fails below 95 in any category or LCP ≥ 1.2 s; `is-crawlable` skipped (non-production builds are noindex on purpose). In the CI browser job | Found and fixed: logo contrast in dark mode (4.02:1), heading order on Pricing, missing favicon (console 404). Result: 100/100/100/100, LCP ≈ 0.9 s |
