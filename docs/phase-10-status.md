# Phase 10 status (plan §28 P10 — platform administration)

Updated 2026-12-03.

## Done and verified

| Screen / area | Route or endpoint | What | Evidence |
| --- | --- | --- | --- |
| A-02 Dashboard | `/dashboard`, `GET /overview` | Businesses by status and by category, trials ending, MRR, paying businesses, new subscriptions, cancellations, logo churn, failed payments, MRR trend (with table); money hidden without `platform:revenue` | `platform.test.ts`, dev smoke |
| Metrics | `snapshot_platform_metrics`, nightly job | Aggregates with `category=` dimensions | `platform.test.ts` |
| A-03 Businesses | `/tenants`, `GET /tenants` | Search by name, address, owner email, phone; filters status, plan, category, earning model, trial ending | `platform.test.ts` |
| A-04 Business detail | `/tenants/:id` | Overview, loyalty (versions, 30-day rates and flags), subscription and invoices, capabilities, status and category history, reason-gated data (customers, visits, audit, phone reveal), actions (status, support category change, purge request) | `platform.test.ts`, dev smoke |
| A-09 Platform users | `/users` | Grant roles (account separation, MFA required), change roles (last super admin kept), reset MFA | `platform.test.ts` |
| A-10 Support | `/support` | Lookup by email, unlock, reset owner MFA, resend invitation, identity checklist | `platform.test.ts` |
| A-11 Audit | `/audit` | Filters (actor, business, category, action, type, dates); scoped by role | `platform.test.ts` |
| A-12 Operations | `/operations` | Wallet flags (providers arrive in P11), failed jobs with retry | `platform.test.ts` |
| A-13 Configuration | `/config` | Per-key validation, TOTP re-auth, audited before/after | `platform.test.ts` |
| A-14 Approvals | `/approvals` | Request, approve or reject (never your own), 24-hour expiry, purge after 90 days | `platform.test.ts` |
| A-15 Categories | `/categories`, `/categories/:id` | General (immutable code, names fr/ar/en, icon picker, unit labels, status, capabilities), service templates, loyalty templates (same rules as B-12), attributes (typed, enum options, retire), preview per language | `platform.test.ts` (§26.14) |
| A-16 Loyalty monitor | `/loyalty-monitor` | Distribution by category/model/reward, businesses without an active program, median days to first reward, anomaly list (override, cooldown, review rates; adjustments; write-offs) | `platform.test.ts` |

Totals: **215 database tests** (15 new), API unit 52, contracts 91; lint and typecheck clean.
Admin console initial JS ≈ 152 KB gzip (budget 300 KB).

Dev smoke: admin-api and the console with a new super admin (password + TOTP): overview, businesses, detail,
reason-gated data, categories, loyalty monitor, configuration and audit answered; every console page loaded.

## Acceptance (§28 P10)

- [x] An admin-created category is used end to end without deployment (§26.14 `test_generic_service`): created through
  admin-api with a `per_service` template, a custom reward, an integer and a boolean attribute; onboarding loads it from
  the database; attribute type and required errors; template → program version; visits → reward → redemption on the card;
  a later field appears without deployment; retiring hides it from sign-up while the business keeps working.
- [x] Every tenant-data read is audited first; purge needs two admins.

## Not yet checked by hand

The console screens were built, compiled and loaded (HTTP 200) but not clicked through in a browser here.
The §26.14 Playwright part (attribute fields rendered in the browser) needs a browser run.
