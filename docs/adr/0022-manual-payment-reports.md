# ADR 0022: Manual payments reported by owners, confirmed by billing admins

- Status: accepted
- Date: 2026-12-08
- Context: no payment gateway is chosen yet (DEC-12/EXT-04). The owner asked to hide online payment and make
  payment manual, with a confirmation step in the admin dashboard. Design:
  [spec](../superpowers/specs/2026-12-08-manual-payment-reports-design.md); plan:
  [plan](../superpowers/plans/2026-12-08-manual-payment-reports.md).

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Online payment switch | Platform setting `billing.gateway_enabled` (default `false`, editable in admin Configuration, audited). `gatewayAvailable` = provider configured **and** switch on; gateway checkout while off → `503 GATEWAY_UNAVAILABLE` before any invoice is issued. The "online payment coming soon" line is removed | Hide online payment everywhere, including environments that run the fake gateway, and turn it on later without a deploy |
| 2 | Payment reports | New tenant table `payment_reports` (migration 0020): invoice, amount, transfer date (`paid_on`, Africa/Tunis), reference, status `waiting` / `confirmed` / `rejected`, reporter, reviewer, reject reason, payment. At most one waiting report per invoice (unique partial index). Grants: `lp_app` select + insert, `lp_platform` select + update; no delete | A report is a claim, not money: the payments list keeps only money that arrived, rejected reports keep their history, the same reference can be reported again |
| 3 | Owner flow | `POST /t/{slug}/billing/invoices/{id}/payment-reports` (`billing:manage`) from "I've paid" on an open invoice or after the transfer details. The billing view returns each open invoice's latest report; a confirmed one on a still-open invoice means the payment went to review (e.g. a different amount), and the owner sees "transfer received, being checked" with Pay and "I've paid" hidden. Transfer reports only; no receipt upload, no edit or withdrawal | Owner decision 2026-12-08; cash and cheques stay admin-recorded |
| 4 | Admin flow | Payments → "To confirm" (first tab) and a count on the Payments menu (`GET /platform/payment-reports`, `/summary`). Confirm (`POST …/{id}/confirm {amountMinor, receivedAt, reference}`) runs the existing manual-payment path (`recordManualPaymentTx` → `settlePayment`) in the same transaction that closes the report; reject (`…/reject {reason}`) emails the owner (`billing_payment_report_rejected`, fr/ar/en). Same permission and no re-auth, like recording a manual payment | One settlement path; the admin corrects amount/date/reference from the bank statement |
| 5 | Grace period | A waiting report does **not** pause the grace period or suspension | Owner decision 2026-12-08 (option B) |
| 6 | Status codes | A future transfer date answers `400 VALIDATION_FAILED {field: 'paidOn'}`; new codes `PAYMENT_REPORT_EXISTS`, `PAYMENT_REPORT_NOT_WAITING` (409), `PAYMENT_REPORT_NOT_FOUND` (404). Confirming a report whose invoice is no longer open answers `409 INVOICE_NOT_OPEN` and leaves the report waiting (the admin rejects it) | Error codes map to one status each |
