# Phase 8 status (plan §28 P8 — scanning, visits, review, rewards, redemption)

Updated 2026-12-03.

## Done and verified

| Screen / area | Route or endpoint | What | Evidence |
| --- | --- | --- | --- |
| B-03 Dashboard | `/t/:slug` | Tiles (today with trend vs last week, month visits and points in the unit label, customers, rewards), 30-day visits chart with location filter and table view, recent activity, "Needs attention" (reviews, expiring rewards, inactive customers, write-offs), first-customer prompt; staff land on the scanner | `analytics.test.ts`, build |
| B-04 Scanner | `/t/:slug/scan` | Location picker; a scan opens the visit sheet; manual search results open it too | build |
| B-05 Customers | `/t/:slug/customers` | "Has a reward" chip; inactive chip uses the business setting | `analytics.test.ts` (list), build |
| B-06 Registration | success panel | "Record a visit now?" | build |
| B-07 Profile | `/t/:slug/customers/:id` | Record visit, Adjust points, Redeem, Visits tab with void and partial refund | build |
| B-08 Visit confirmation | sheet | Adaptive by model, defaults, steppers for per-service, performer, suggested amount with reason and permission-gated increase, cooldown with override, live quote, success panel with "Redeem now" | `loyalty.test.ts` (API rules), build |
| B-09 Visits | `/t/:slug/visits` | Filters, Needs-review tab (accept / void), void with preview and acknowledgement, partial refund with "void instead" | `analytics.test.ts`, `loyalty.test.ts` |
| B-10 Redemption | dialog | Reward text, customer, expiry, location, value given, note; expired handled | `loyalty.test.ts` |
| B-11 Rewards | `/t/:slug/rewards` | Status tabs, expiring filter, redeem and cancel | `analytics.test.ts` |
| B-18 Audit | `/t/:slug/audit` | Filters and a plain-language timeline (every action has a sentence in fr/ar/en) with details | `analytics.test.ts` |
| Analytics | `/analytics/*` | Overview, series, customers, rewards, staff (advanced), write-offs; tenant time zone; tenant isolation tested | `analytics.test.ts` |
| §26.17 journey | API level | Barbershop, spa (suggested + manager override + multi-threshold), car wash (attribute) | `journey.test.ts` |

Totals: **180 database tests**, unit suites and the card's forbidden-terms check pass; lint and typecheck clean.
Dashboard initial JS ≈ 212 KB gzip (budget 250 KB).

## Acceptance (§28 P8)

- [ ] Scan-to-confirm median < 10 s (per visit) / < 15 s (per amount) — needs timing on real devices with staff.
- [~] §26.17 main journey green in 3 categories — green at API level; the Playwright browser run is still to do.
- [ ] Two weeks of pilot use with zero reconciliation violations — pilots with real businesses.
- [ ] All screens implement §21.4 states (UI review checklist) — loading skeletons, empty and error states with retry, offline banner and full-panel successes are in place; a person should walk the checklist.

## Not yet checked by hand

The screens were built and compiled but not clicked through in a browser here.
