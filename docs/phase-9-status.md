# Phase 9 status (plan §28 P9 — subscriptions and billing)

Updated 2026-12-03.

## Done and verified

| Area | Where | What | Evidence |
| --- | --- | --- | --- |
| Schema | `db/migrations/0012_billing.sql` | Invoices, lines, gapless number series, payments, refunds, raw payment events, usage records; `invoices_guard_issued` and line guard; resolvers; settings seeds; `incomplete` subscriptions | `billing.test.ts` (immutability, grants), RLS catalog test |
| Money | `packages/contracts/src/money.ts` | `divRoundHalfUp`, `lineTax`, `prorate` (BigInt-exact) | `contracts/test/billing.test.ts` |
| Entitlements | `packages/contracts/src/billing.ts` | Registry value schemas; partial (overrides) and full (plans) maps; unknown keys rejected | contracts tests, A-05 override test |
| Invoices | `modules/billing/documents.ts` | Draft → issue in one transaction; number from the locked counter (last lock); per-line tax, stamp duty; snapshot; void keeps the number | concurrency + rollback numbering test |
| Hard block | `issuanceRejection` | Production refuses invoices while tax rules are unconfirmed or the seller identity is missing; elsewhere specimens | `TAX_RULES_UNCONFIRMED` test |
| PDFs | `pdf.ts`, `invoice-pdf.ts` | Dependency-free PDF writer, French invoice/credit note, specimen notice | unit tests (xref offsets, escaping), download test, dev smoke |
| Checkout | `POST /t/{slug}/billing/checkout` | Open invoice or first-period invoice; gateway redirect or bank-transfer instructions; idempotent | `billing.test.ts` |
| Webhooks | `POST/GET /webhooks/payments/{provider}` | Raw body stored with dedupe, job enqueued, 200 for duplicates, 400 unparseable | §26.9 tests |
| Verification | `billing.process_payment_event` | Signature, server-side status fetch, `resolve_payment_reference`, activation; unmatched → alert | §26.9 tests |
| Reconciliation | `billing.reconcile_payments` (every 15 min) | Lost webhooks activate; pending > 24 h → failed | §26.9 test |
| Manual payments, refunds, credit notes | admin-api | Same activation transaction; duplicate reference refused; CN series; payment and invoice amounts; TOTP re-auth for refunds | §26.9 tests |
| Lifecycle | `billing.lifecycle` (daily) | Trial ending/expired, renewal invoices, period end, grace, suspended/cancelled/pending timeouts | controlled-clock tests |
| Plan changes | `POST /t/{slug}/billing/change-plan` | Trial immediate; prorated upgrade applied on payment; downgrade at renewal; usage and earning-model checks | tests incl. P9 acceptance |
| Overrides | `PATCH /platform/subscriptions/{id}` | Overrides with expiry, trial end, plan; audited | override expiry test |
| B-16 | `/t/:slug/billing`, `/billing/return` | Plan card, usage bars, earning models, pay / subscribe / change / cancel / resume, invoices with PDF, payments; return page polls; past-due banner with "Pay now"; downgrade dialog explains the earning-model case | build, dev smoke |
| A-01, A-05–A-08 | `apps/admin` | Sign-in with TOTP; subscriptions with override grid; plans and entitlements with price-change confirm and TOTP re-auth; payments queues, manual payment form, refund wizard, gateway notifications with reprocess; invoices with PDF, void, credit note | build, dev smoke |

Totals: **200 database tests** (20 new billing tests), API unit tests 52, contracts tests 91; lint and typecheck clean.
Initial JS: dashboard unchanged (billing is a 5 KB lazy chunk); admin console ≈ 143 KB gzip (budget 300 KB).

Dev smoke (all processes running): trial → "Pay online" → fake gateway page → Pay → return page → webhook →
worker verification → business `active`, invoice `INV-2026-000001` paid (71.210 TND: 59.000 + 19 % VAT + 1.000
stamp), PDF served, invoice and payment emails queued; admin console login with TOTP sees the payment and subscription.

## Acceptance (§28 P9)

- [x] §26.9 billing tests: forged webhook, duplicate webhook, amount mismatch, unknown reference, lost webhook,
  duplicate manual reference, trial → past_due → suspended → manual payment → active with a controlled clock,
  refund with CN credit note, invoice immutability.
- [x] Downgrade refused when the program uses a removed earning model.

## Manual payment reports (2026-12-08, ADR 0022)

- Online payment hidden behind `billing.gateway_enabled` (off): `billing.test.ts` "hides online payment until the platform enables it".
- Owners report transfers ("I've paid"); admins confirm (payment recorded, account activated) or reject (owner emailed):
  `billing.test.ts` "manual payment reports" (4 tests), cross-tenant probe in `route-matrix.test.ts`,
  owner-screen logic in `apps/web/test/billing-report.test.ts`.

## Trial plan (2026-12-08, ADR 0023)

- Every new business starts on the hidden Trial plan (Pro's features, 14 days) when its services are saved; setup has no plan step:
  `tenancy.test.ts` "starts one trial per owner email on the Trial plan", "takes no plan choice", browser `journey.spec.ts` (no Plan step, Trial plan, no invoice or payment).
- One "choose a plan" email and no invoice before the end; once overdue the owner chooses a plan and pays: `billing.test.ts` "Trial plan (ADR 0023)…", "the Trial plan cannot be bought or switched to"; Billing buttons in `apps/web/test/billing-plan.test.ts`.

## Waiting on others (class C)

- **DEC-03 / EXT-05:** real invoices need the legal entity, the seller identity and confirmed tax rules (VAT,
  stamp duty, rounding, mandatory mentions, numbering, invoice language). Until then production refuses to issue.
- **DEC-12 / EXT-04:** a real gateway adapter after the sandbox spike; production uses manual payments meanwhile.
- **DEC-13:** billing emails go through the log sender until an email provider is chosen.

## Not yet checked by hand

The screens were built, compiled and loaded (HTTP 200) but not clicked through in a browser here.
Arabic text in invoice PDFs is a known limitation (ADR 0012 #6).
