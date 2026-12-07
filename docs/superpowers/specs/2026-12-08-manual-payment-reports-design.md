# Manual payments with admin confirmation — design

Date: 2026-12-08. Status: awaiting owner approval.

## Intent

No online payment for now. A business pays by bank transfer, tells us with "I've paid", and a billing admin
confirms (or rejects) the report in the admin dashboard. Only confirmed payments count.

## Goals

- Owner reports a transfer (reference, transfer date, amount) on an open invoice and sees its status.
- Admin sees waiting reports, confirms them (a real payment is recorded) or rejects them with a reason.
- The online payment option is hidden everywhere until a platform admin turns it on.

## Non-goals

- Receipt upload, cash or cheque reports by owners (admins still record those directly), editing or
  withdrawing a report, emails to the billing team (no email provider yet, DEC-13).

## Anti-goals

- An unconfirmed report must never activate an account, count as paid, or appear as a payment.
- No pause of the grace period while a report waits (owner decision: the account keeps its normal timeline).

## Approach (chosen: separate report record)

| Option | Trade-off | Verdict |
| --- | --- | --- |
| **`payment_reports` table**, confirm creates the payment through the existing manual-payment path | One more table and list; payments stay "money that arrived"; rejections keep history; the same reference can be reported again | **Chosen** |
| Pending `payments` row flagged as reported | Mixes claims with money; `recorded_by_user_id`/`received_at` rules and the unique manual reference block re-reporting | Rejected |
| Notes in the audit log only | No traceable record; list rebuilt from logs | Dropped |

## Design

**Data** (next free migration number): `payment_reports` (tenant RLS, `lp_app` S I, `lp_platform` S U):
`id, tenant_id, invoice_id, amount_minor (> 0), currency, paid_on date, reference text (3–60),
status ('waiting' | 'confirmed' | 'rejected'), reported_by_user_id, reported_at, reviewed_by_user_id,
reviewed_at, reject_reason (≥ 5 chars when rejected), payment_id (set when confirmed)`. Unique partial index:
one `waiting` report per invoice. Setting `billing.gateway_enabled = false`.

**Owner (web, `billing:manage`)**
- After the transfer instructions, and on each open invoice: "I've paid" → form with reference, transfer date
  (not in the future, Africa/Tunis), amount (pre-filled with the amount due, editable).
- `POST /api/v1/t/{slug}/billing/invoices/{id}/payment-reports` → 201. Invoice must be an open invoice of the
  business (`404 INVOICE_NOT_FOUND`, `409 INVOICE_NOT_OPEN`); a waiting report already exists →
  `409 PAYMENT_REPORT_EXISTS`. Audit `billing.payment_reported`.
- `GET /billing/subscription` open invoices carry their latest report (`status, reference, amountMinor,
  paidOn, rejectReason`). The screen shows "Payment reported on {date}, waiting for confirmation" (no second
  report button) or "Report rejected: {reason}" with "I've paid" available again.

**Admin (admin-api, `platform:billing`)**
- Payments page: new first tab "To confirm" with a count badge (also on the Payments nav item): business,
  invoice number and status, amount due, reported amount, transfer date, reference, reported by/at.
- `GET /api/v1/platform/payment-reports?status=waiting` (cursor list).
- `POST /platform/payment-reports/{id}/confirm {amountMinor, receivedAt, reference}` (pre-filled from the
  report; the admin corrects them to match the bank). Same transaction: the existing `recordManualPayment`
  logic with `method 'manual_transfer'`, report → `confirmed` with `payment_id`. Returns the settlement result
  (activated, or partial / needs review under the billing-fixes plan). Report not waiting →
  `409 PAYMENT_REPORT_NOT_WAITING`; invoice no longer open → `409 INVOICE_NOT_OPEN` (admin rejects instead);
  duplicate reference → existing `409 PAYMENT_REFERENCE_EXISTS`. Audit `billing.payment_report_confirmed`.
  The owner gets the existing "payment received" email.
- `POST /platform/payment-reports/{id}/reject {reason}` → `rejected`; audit `billing.payment_report_rejected`;
  owner email `billing_payment_report_rejected` (fr/ar/en, through the existing notify job).
- Same permissions and re-auth rules as recording a manual payment today (no re-auth).

**Online payment hidden**
- `gatewayAvailable = provider configured AND billing.gateway_enabled`. Checkout with `method: 'gateway'`
  while disabled → `503 GATEWAY_UNAVAILABLE`. The web dialog shows only bank transfer and drops the
  "online payment coming soon" line. The switch is editable in admin Configuration (audited).

## Constraints

Billing lock order and audit rules of ADR 0012; fr/ar/en copy; forbidden-terms test; money in millimes.

## Left to the builder

Exact copy, list layout, badge polling interval, error code statuses as stated above. Works with or before the
billing-fixes plan (`docs/superpowers/plans/2026-12-08-billing-fixes.md`); whichever lands second adapts the
confirm result type. Record the deviation in an ADR (gateway switch, payment reports).
