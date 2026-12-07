# Manual payment reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Owners report bank transfers ("I've paid"); billing admins confirm or reject them; online payment is hidden behind a platform switch (off).

**Architecture:** A new tenant-scoped `payment_reports` table. Confirm runs the existing manual-payment path (`recordManualPayment` → `settlePayment`) in the same transaction that closes the report. `billing.gateway_enabled` gates `gatewayAvailable` and gateway checkout.

**Tech Stack:** Express + Kysely/PostgreSQL (RLS), pg-boss, zod, React 19 + TanStack Query (web, admin), vitest + supertest.

**Spec:** `docs/superpowers/specs/2026-12-08-manual-payment-reports-design.md`

## Global Constraints
- Money in millimes (integers); dates for `paid_on` in the Africa/Tunis calendar (`tunisDate`).
- Lock order L1 tenant → subscription → invoice → payment; every change audited with the real actor.
- fr/ar/en copy for web and admin; the forbidden-terms test passes.
- Migration `0020_payment_reports.sql` (forward-only). The billing-fixes plan takes the next free numbers after it, and its ADR becomes 0023.

## Review Focus
- Double click on "I've paid": the second request gets `409 PAYMENT_REPORT_EXISTS`, and there is one waiting report.
- The admin confirms after the invoice was already paid another way: `409 INVOICE_NOT_OPEN`, the report stays waiting, nothing is recorded.
- A report on another business's invoice: `404 INVOICE_NOT_FOUND`.
- A transfer date in the future: `422`.
- Gateway checkout while the switch is off: `503 GATEWAY_UNAVAILABLE`, and **no invoice is issued**.

### Task 1: Online payment switch
**Files:** `db/migrations/0020_payment_reports.sql` (setting only in this task: `('billing.gateway_enabled','false')`),
`apps/api/src/modules/billing/settings.ts` (`gatewayEnabled: ['billing.gateway_enabled', z.boolean()]`),
`subscription.service.ts` (`getSubscription.gatewayAvailable = provider !== null && settings.gatewayEnabled`;
in `checkout` step 1, before `invoiceToPay`: `method === 'gateway'` and not available → `throw ProblemError('GATEWAY_UNAVAILABLE')`),
`apps/api/src/modules/platform/ops.service.ts` (`CONFIG_REGISTRY['billing.gateway_enabled'] = z.boolean()`),
`apps/admin/src/pages/Ops.tsx` (`FLAGS` adds the key) + `config.help.billing_gateway_enabled` in fr/ar/en,
`apps/web/src/features/billing/Billing.tsx` (drop the `billing.pay.onlineSoon` line),
`apps/api/test/db/helpers.ts` (`setGatewayFlag(on: boolean)`, like `setPerAmountFlag`). `billing.test.ts` and `onboarding.test.ts` turn it on in `beforeAll` and off in `afterAll`.
- [ ] Test `hides online payment until the platform enables it` (billing.test.ts):
  - flag off → `gatewayAvailable` false, gateway checkout `503 GATEWAY_UNAVAILABLE`, zero invoices;
  - flag on → `gatewayAvailable` true.

  Run it and watch it fail.
- [ ] Implement; the whole `billing.test.ts` and `onboarding.test.ts` pass. Commit `feat(billing): switch for online payment, off by default`.

### Task 2: Payment reports API
**Files:**
- `0020_payment_reports.sql`: the table from the spec.
  - Checks: `amount_minor > 0`; `length(reference) between 3 and 60`; `(status='rejected') = (reject_reason is not null)`; `(status='confirmed') = (payment_id is not null)`; `(status='waiting') = (reviewed_at is null)`.
  - FK `(tenant_id, invoice_id) → invoices`; `enable_tenant_rls`; `attach_updated_at`.
  - Unique index `payment_reports_one_waiting (invoice_id) where status='waiting'`.
  - Grants: `select, insert, update` to `lp_app, lp_platform`.
- `apps/api/src/core/db/schema.ts` (`PaymentReportsTable`).
- `packages/contracts/src/errors.ts`: `PAYMENT_REPORT_EXISTS: 409`, `PAYMENT_REPORT_NOT_WAITING: 409`, `PAYMENT_REPORT_NOT_FOUND: 404`.
- New `apps/api/src/modules/billing/payment-reports.ts`, plus `billing.schemas.ts`, `billing.routes.ts`, `platform.service.ts`.
- `jobs.ts` (`NotifyKind` + `'payment_report_rejected'`, `notifyOwners` passes `reason`) and `apps/api/src/core/email/templates.ts` (`billing_payment_report_rejected` fr/ar/en).

**Interfaces (produced):**
- `createPaymentReport(deps, t: TenantContext, userId, invoiceId, body: { amountMinor: number; paidOn: string /* YYYY-MM-DD */; reference: string })`
  → `Outcome<{ id; status: 'waiting' }>` (201). Checks, in order:
  - the invoice is an `invoice` of this tenant, else `404 INVOICE_NOT_FOUND`;
  - it is `issued`/`uncollectible`, else `409 INVOICE_NOT_OPEN`;
  - `paidOn ≤ tunisDate(now)`, else `422 VALIDATION_FAILED {field:'paidOn'}`;
  - unique violation on `payment_reports_one_waiting` → `409 PAYMENT_REPORT_EXISTS`.

  Audit `billing.payment_reported`. Route `POST /t/:slug/billing/invoices/:id/payment-reports` (`billing:manage`).
- `getSubscription.openInvoices[].report`: latest report of the invoice when its status is `waiting` or `rejected`, as `{ id, status, amountMinor, paidOn, reference, reportedAt, rejectReason }`; otherwise `null`.
- `platform.service.ts`: extract `recordManualPaymentTx(tx, deps, userId, tenantId, body: ManualPaymentBody, currency): Promise<Outcome<{ paymentId; result: SettleResult }>>`; `recordManualPayment` calls it.
- `listPaymentReports(deps, q: { status?; limit; cursor? })`:
  - Items: `{ id, status, amountMinor, currency, paidOn, reference, reportedAt, reportedBy (email), rejectReason, tenant {id,name,slug}, invoice {id, number, status, amountDueMinor} }`, newest first.
  - Route `GET /platform/payment-reports`. Summary: `GET /platform/payment-reports/summary` → `{ waiting: number }`.
- `confirmPaymentReport(deps, userId, id, body: { amountMinor; receivedAt; reference })` → `Outcome<{ paymentId; result }>`:
  - The report is locked after L1; not waiting → `409 PAYMENT_REPORT_NOT_WAITING`.
  - Calls `recordManualPaymentTx` with `method 'manual_transfer'`. A rejected outcome is returned as is and the report stays waiting.
  - Then sets the report `confirmed`, `payment_id`, `reviewed_by_user_id`, `reviewed_at`.
  - Audit `billing.payment_report_confirmed`.
- `rejectPaymentReport(deps, userId, id, body: { reason (5–500) })` → report `rejected`; audit `billing.payment_report_rejected`; enqueue `billing.notify {kind:'payment_report_rejected', invoiceId, reason}`.
- Routes: `POST /platform/payment-reports/:id/confirm|reject` (`platform:billing`).
- [ ] Tests (billing.test.ts, `describe('manual payment reports')`), run them and watch them fail:
  - `owner reports a transfer and an admin confirms it`: 201 → view shows `report.status 'waiting'`. A second report → `409 PAYMENT_REPORT_EXISTS`. Tenant still `trial`. The admin list contains it and the summary waiting is ≥ 1. Confirm → `result 'activated'`, tenant `active`, report `confirmed` with `payment_id`, payment `manual_reference 'VIR-123'`.
  - `admin rejects a report and the owner can report again`: reject → view `report.status 'rejected'` with the reason. Confirm on it → `409 PAYMENT_REPORT_NOT_WAITING`. A new report → 201.
  - `refuses reports on another business's invoice or with a future date`: `404 INVOICE_NOT_FOUND`; `422`.
  - `refuses to confirm when the invoice was already paid`: admin `POST /payments/manual` first, then confirm → `409 INVOICE_NOT_OPEN`; report still `waiting`.
- [ ] Implement until green; `npm run typecheck`. Commit `feat(billing): owners report transfers, admins confirm or reject`.

### Task 3: Owner screen
**Files:** `apps/web/src/features/billing/Billing.tsx`, `apps/web/src/lib/types.ts` (`report` on open invoices), `apps/web/src/locales/{fr,ar,en}.ts`.
- `ReportDialog({ invoice, onClose })`:
  - Fields: reference (3–60), transfer date (`<input type="date" max={today}>`), amount (TND, pre-filled with the amount due, parsed with `parseMillimes` from `@lp/contracts`).
  - Posts the report, invalidates `billingKey`, shows API errors with `errorMessage`.
- Open-invoice row:
  - Waiting report → "Payment reported on {date} (ref. {reference}) — waiting for confirmation"; no Pay or "I've paid" buttons.
  - Rejected report → warning "Your payment report was rejected: {reason}", then the Pay and "I've paid" buttons.
  - Otherwise → Pay and "I've paid".
- The transfer-instructions view in `PayDialog` gets an "I've paid" button that opens `ReportDialog` for that invoice.
- [ ] Implement; `npm run typecheck`, `npm test -w @lp/web`. Commit `feat(web): report a bank transfer`.

### Task 4: Admin "To confirm"
**Files:** `apps/admin/src/pages/Payments.tsx`, `apps/admin/src/Shell.tsx`, `apps/admin/src/i18n.ts`.
- New first tab `to_confirm` (the default):
  - List from `GET /payment-reports?status=waiting`.
  - Row: business, invoice number + status, amount due, reported amount, transfer date, reference, reported by/at.
  - **Confirm** opens an inline form pre-filled (amount, received date = transfer date at 12:00 Tunis, reference). It posts confirm and shows the result with the existing `payments.manual.result.*` strings.
  - **Reject** asks for a reason (≥ 5).
  - Both invalidate `['payment-reports']` and `['payments']`.
- Nav: the Payments item shows the waiting count from `/payment-reports/summary` (polled every 60 s, only for billing roles).
- [ ] Implement; `npm run typecheck`, `npm test -w @lp/admin`. Commit `feat(admin): confirm or reject reported transfers`.

### Task 5: Records, verification, push
- [ ] `docs/adr/0022-manual-payment-reports.md`: the switch, the table, confirm reuses manual payment, no grace hold (owner decision). Update the `docs/decisions.md` DEC-12 row (switch off). Update `docs/runbooks/payment-provider-outage.md` (use the switch instead of `PAYMENT_PROVIDER=none`). Add a "Payment reports" section to `docs/phase-9-status.md`. In `docs/superpowers/plans/2026-12-08-billing-fixes.md`, note the next free migration and ADR numbers.
- [ ] Full gate: `npm run lint && npm run typecheck && npm test && npm run test:db`. Then a browser check (web fr + ar: report; admin: confirm and reject).
- [ ] Commit `docs: ADR 0022 manual payment reports`; push.
