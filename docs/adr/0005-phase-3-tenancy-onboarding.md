# ADR 0005 — Phase 3 tenancy, onboarding, entitlements

- Status: accepted
- Date: 2026-12-02
- Plan references: §3.6, §5.2, §5.6, §6, §10.2, §14, §15.8, §19.4, §20, §22 (B-00, B-01, B-02, B-13, B-17)

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Status policy `configure` | New policy = `pending` ∪ `operate`. Used by `PATCH /t/{slug}` and `PATCH /t/{slug}/branches/{id}` | §14.1 step 4 edits the profile while the tenant is `pending`, but §19.4 lists `PATCH /t/{slug}` as `operate`. Creating a branch stays `operate`, as specified |
| 2 | Status policy `member` | New policy = every non-archived status. Used by `GET /t/{slug}`, `GET …/branches` and `GET …/onboarding` | Pending owners need these reads during onboarding; `read` excludes `pending`. Archived tenants are already filtered by the resolver |
| 3 | Pending-tenant cap | The 4th pending business returns `403 FORBIDDEN {reason: "pending_tenant_limit", limit: 3}`. The check runs under a per-user advisory lock, and pending tenants are counted through `resolve_memberships_for_user` | §14.1 sets the limit but the §19.2 registry has no code for it. RLS hides other tenants, so the count must go through the resolver |
| 4 | Account separation | `POST /onboarding/tenants` returns `403 FORBIDDEN {reason: "account_separation"}` for a user with an active platform role | §4.5 / DEC-22: memberships and platform roles never coexist. The invitation-accept path enforces the same rule in P4 |
| 5 | Same 404 for foreign tenants | `/t/{slug}` answers `404 TENANT_NOT_FOUND` alike for an unknown slug, another business's slug and an archived tenant | No probing of other businesses' slugs (§5.2) |
| 6 | Entitlements without a subscription | A tenant with no live subscription (`pending`) has an empty entitlement set: every limit is 0 and every feature is off. A malformed limit value also counts as 0 | Fail closed (§15.8). Pending tenants already have their default location and cannot create branches (`operate`) |
| 7 | Branch rules | `branches_limit` counts **active** branches. Re-opening a closed branch is checked against the limit under the L1c lock. Closing the last active branch returns `409 INVALID_TRANSITION {reason: "last_active_branch"}` | Closing a branch frees a slot, so re-opening must not bypass the limit. A business always needs somewhere to record visits |
| 8 | Error code | `BRANCH_NOT_FOUND` (404) added | The §19.4 branch errors list no 404 code for an unknown id |
| 9 | Trial grants | One trial per owner email hash and per business phone hash (`trial_grants` unique indexes, `ON CONFLICT DO NOTHING` → `409 TRIAL_ALREADY_USED`). Hashes are SHA-256 with a domain prefix (`email:`, `phone:`), like `auth_events` | §14.1 abuse guard. `trial_grants` has no RLS and lp_app can read it, so only hashes are stored |
| 10 | Reserved slugs | Infrastructure words (`admin`, `api`, `app`, `card`, `www`, …) are refused as `SLUG_TAKEN` | They collide with hosts and paths the product owns |
| 11 | Default location name | Localized from the business language: "Principal" / "الفرع الرئيسي" / "Main"; renamable | §14.1 says "Main"; a French or Arabic business should not see English by default |
| 12 | Settings PATCH | `settings` accepts whole top-level groups; the server merges them into the stored V2 document and re-validates it. `visitForm.defaultServiceIds` must be empty until services exist (P4) | §14.5. No id can reference a service before the services table exists |
| 13 | Category defaults for settings | `inactiveCustomerDays` uses the global default of 45 for every category in P3 | §14.5 mentions category defaults (e.g. fitness 21), but §9.3 has no column for them. Revisit with P4 category work rather than adding an unplanned column |
| 14 | Dependencies | API: `libphonenumber-js` (E.164 normalization). Web: `react-router` (routing), `@tanstack/react-query` and `react-hook-form` + `@hookform/resolvers` (named in §20), `zod` (shared schemas). UI: `lucide-react` (the line-icon set named in §20 rule 5) | Hand-written phone rules miss numbering plans; the rest are named by the plan or are the standard router for React 19 |
| 15 | Lint scope | The category-code rule exempts test files | Tests assert on seeded data by code. A unit test (`lint-guardrails.test.ts`) proves the rule fires on a planted conditional in core, module and web code (P3 acceptance) |
| 16 | Dev setup | Vite proxies `/api` to the API in development, so requests are same-origin and `APP_ORIGIN=http://localhost:5173`. API dev scripts load the root `.env` with Node's `--env-file-if-exists` | Matches production cookie/Origin behaviour without CORS in dev; no dotenv dependency |
| 17 | Deferred within P3 scope | Logo upload (needs object storage, §19.4 uploads), the loyalty draft program created with the tenant (P6 tables), `wallet.tenant_changed` enqueue (P7), category change (P4 per §28, DEC-26 default applies) | Each depends on tables or infrastructure from a later phase |
