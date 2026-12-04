# Phase 12 status (plan §28 P12 — notifications and advanced analytics)

Updated 2026-12-04.

## Done and verified

| Area | Where | What | Evidence |
| --- | --- | --- | --- |
| Schema | `0015_notifications.sql` | `notifications`, fan-out and retention functions, tenant purge extended | `notifications.test.ts`, RLS catalog test |
| Pipeline | `modules/notifications` | Setting, entitlement, consent, address checks; quiet hours; dedupe; re-check at send; suppressions recorded | `notifications.test.ts` (7 tests), unit tests |
| Reward unlocked / expiring | loyalty signal, daily cron | One email per reward event, customer's language, opt-out text | `notifications.test.ts` |
| Weekly owner digest | weekly cron | Pending reviews ≥ 7 days, one email per owner per week, link to the review tab | `notifications.test.ts` |
| Email templates | `core/email/templates.ts` | 11 templates × fr/ar/en, HTML escaped, RTL for Arabic | `test/unit/notifications.test.ts` |
| Advanced analytics | `modules/analytics` | Spend, reviews and overrides, visit totals per location and service, cycle completion | `analytics.test.ts` (2 new tests) |
| B-03 / B-17 | `apps/web` | Advanced analytics panel; Notifications settings section | typecheck, build, key check |

Totals: **241 database tests** (9 new), API unit 66 (4 new), card 18, contracts 91; lint and typecheck clean; every web translation key (642) exists in fr, ar and en; the dashboard strings pass the forbidden-terms check.

## Acceptance (§28 P12)

- [x] **Suppression without consent recorded:** a customer without consent, with consent for another channel only, without an address, on a plan without notifications, or a business that turned the message off — each produces a `suppressed` row with its reason. Consent withdrawn after queueing is caught at send time.
- [x] **Analytics p95 < 500 ms:** on a seeded tenant of 50,000 customers and 274,835 visits, p95 over 25 calls through HTTP:

| Endpoint | p95 (ms) |
| --- | --- |
| overview | 98 |
| visits, 30 days | 26 |
| visits, 365 days by month | 256 |
| customers | 27 |
| rewards (30 / 365 days) | 25 / 27 |
| staff | 41 |
| spend (30 / 365 days) | 13 / 164 |
| reviews | 13 |
| write-offs | 27 |

Run it with `npm run test:perf -w @lp/api` (recreates `loyalty_test`, about 70 seconds).

Dev smoke (API and worker processes): a customer who agreed to emails earned a reward at 08:56 business time; the message was held by quiet hours and sent at 09:00:02 with the French subject; a customer without consent produced `suppressed / no_consent`; all analytics endpoints answered. No errors in either log.

## Not yet done

- A real email provider (DEC-13, EXT-08): messages are logged (development) or captured (tests).
- SMS and WhatsApp (DEC-09, EXT-10).
- Legal review of customer messaging (EXT-06) before enabling it in production.
- The new screens were built and compiled but not clicked through in a browser here.
