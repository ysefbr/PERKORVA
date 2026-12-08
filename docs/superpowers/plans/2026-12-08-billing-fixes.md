# Billing and payment fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the 14 gaps found in the billing/payment workflow: every received payment can be resolved, no business is left with nothing to pay, gateway and refund flows are safe, and owners are told what happens to their account.

**Architecture:** All money rules stay in `apps/api/src/modules/billing`. `settlePayment` remains the single settlement path and gains partial payments and an admin "review" mode; provider calls leave database transactions (refunds move to a worker job); the lifecycle becomes an hourly per-tenant fan-out. Schema changes are new forward-only migrations `0022`–`0025` (0020/ADR 0022 manual payment reports and 0021/ADR 0023 Trial plan are taken; this plan's ADR is 0024).

**Tech Stack:** Node 22, Express, Kysely + PostgreSQL (RLS), pg-boss, zod, React 19 (web, admin), vitest + supertest. New: `fontkit`, `bidi-js` (Task 12 only).

**Spec:** `docs/superpowers/specs/2026-12-08-billing-fixes-design.md` (decisions taken with the owner + defaults). Background: ADR 0012.

## Global Constraints

- Money is integer minor units (millimes); use `divRoundHalfUp`, `lineTax`, `prorate` from `@lp/contracts`. No floating point.
- Lock order: L1 tenant `FOR UPDATE` → subscription → invoice → payment; the invoice number series row is always the last lock. Admin actions that re-point a payment take L1 first.
- Every state change writes `recordAudit` with the real actor; platform writes run in the tenant's context (`withTenantTx(db, pctx(tenantId, userId), …)`).
- admin-api never calls the payment provider (it holds no gateway secrets, ADR 0012 #15): provider calls happen in the worker.
- Money-moving admin actions (apply, refund, dismiss, refund retry) need TOTP re-auth (`requireRecentReauth()`).
- Migrations are forward-only and numbered `0022_…` onwards (0020 is payment reports, ADR 0022; 0021 is the Trial plan, ADR 0023); add grants for `lp_app` and `lp_platform` as 0012 does.
- New error codes go in `packages/contracts/src/errors.ts` with their HTTP status.
- UI copy in fr/ar/en for web (`apps/web/src/locales/*.ts`) and admin (`apps/admin/src/i18n.ts`); the forbidden-terms test must pass.
- Do not work around DEC-03, DEC-12 or DEC-13 (tax rules, gateway, email provider).

Commands: unit `npm test -w @lp/api -- <file>`; database `npm run test:db -w @lp/api -- <file> -t "<name>"` (Docker DB up: `npm run db:up`); full gate `npm run lint && npm run typecheck && npm test && npm run test:db`.

## Review Focus

- Two manual payments recorded at the same moment for one invoice that together exceed it: one is applied, the other goes to `needs_review` (never an overpaid invoice). → Task 1 test.
- A trial owner changes plan after a partial transfer: refused with `INVOICE_PARTIALLY_PAID`, no second invoice issued. → Task 1 test.
- Applying a review payment to an invoice of another business: `404 INVOICE_NOT_FOUND`, nothing changes. → Task 2 test.
- A provider refund job that runs twice (retry after a crash) refunds once. → Task 6 test.
- An overdue business with no open invoice presses "Pay": an invoice is issued, not `409 nothing_to_pay`. → Task 4 test.

---

### Task 1: Partial payments, safe voiding, period start at payment date

**Files:**
- Modify: `apps/api/src/modules/billing/activation.ts`, `documents.ts`, `subscription.service.ts`, `jobs.ts`, `platform.service.ts` (`recordManualPayment` result type)
- Modify: `packages/contracts/src/errors.ts`
- Test: `apps/api/test/db/billing.test.ts` (new `describe('partial payments (ADR 0024)')`)

**Interfaces:**
- Produces: `type SettleResult = 'activated' | 'partial' | 'already_settled' | 'needs_review' | 'not_found'`
- Produces: `settlePayment(tx, deps, input: { …existing; review?: { reason: string } })`: with `review`, the payment must be `needs_review` and the early `needs_review` return is skipped (used by Task 2).
- Produces in `documents.ts`: `voidOpenInvoices(tx: Tx, deps: { logger?: Logger }, input: { tenantId: string; subscriptionId: string; kind?: DocumentKind; reason: string; now: Date; mode: 'refuse' | 'skip' }): Promise<Outcome<never> | null>`
  - `refuse`: if any matching open invoice has `amount_paid_minor > 0`, return `rejected(409, 'INVOICE_PARTIALLY_PAID', { invoiceNumber })` **before** voiding anything.
  - `skip`: void the unpaid ones. For each partly paid one, audit `billing.void_skipped_partial` and log `ALERT billing: partly paid invoice not voided`. Returns null.
- Produces: error code `INVOICE_PARTIALLY_PAID: 409`.

- [ ] **Step 1: Write the failing tests** in `billing.test.ts`:
  - `records a short transfer as a partial payment and activates on the balance`: trial business, manual-transfer checkout for `pro`/`month` → invoice total `T`. Admin `POST /payments/manual` with `amountMinor: T - 10000` → `result: 'partial'`, invoice `status 'issued'`, `amount_paid_minor = T - 10000`, tenant still `trial`. Second manual payment `10000` → `result: 'activated'`, invoice `paid`, tenant `active`. Audit contains `billing.payment_partial`.
  - `sends an overpayment to needs_review`: manual payment `T + 1` → `needs_review`, invoice `amount_paid_minor = 0`.
  - `serialises two payments that together exceed the invoice`: `Promise.all` of two manual payments of `0.6·T` (different references) → results sorted equal `['needs_review', 'partial']`; invoice `amount_paid_minor = 0.6·T` (rounded the same way).
  - `refuses a trial plan change while the first invoice is partly paid`: after a partial payment, `POST /billing/change-plan` to `starter` → `409 INVOICE_PARTIALLY_PAID`; invoice count unchanged.
  - `starts the first paid period on the date the transfer was received`: issue invoice at `t0`, set the clock to `t0 + 3 days`, record a payment with `receivedAt = t0 + 1 day` → `subscription.current_period_start = t0 + 1 day`.
- [ ] **Step 2: Run them, expect FAIL** (`partial` not a result; overpayment and period start assertions fail).
- [ ] **Step 3: Implement.**
  - In `settlePayment`, the amount check becomes: `observed ≠ payment.amount` or `observed > open` → mismatch `amount`. If `observed < open` → payment `succeeded`, `invoice.amount_paid_minor += observed`, invoice status unchanged, audit `billing.payment_partial {paidMinor, remainingMinor}`, notify `payment_received`, return `'partial'` (no subscription or tenant effect).
  - First-period start = `max(invoice.issued_at, min(observed.paidAt, now))`.
  - Replace every `for … voidInvoice(…)` loop over `openInvoices`. Use `mode 'refuse'` in tenant actions: `invoiceToPay`, `changePlan` (×3), `cancel`. Use `mode 'skip'` in system paths: `settlePayment` renewal/upgrade, `jobs.ts` `period_end` (both). In `cancelled_timeout` and `pending_timeout`, add `.where('amount_paid_minor', '=', '0')` to the bulk void and alert for partly paid invoices left behind.
- [ ] **Step 4: Run the new tests and the whole `billing.test.ts`, expect PASS.**
- [ ] **Step 5: Commit** `feat(api): partial payments and safe voiding of partly paid invoices`.

### Task 2: Resolve `needs_review` payments (apply, refund, dismiss)

**Files:**
- Create: `db/migrations/0022_payment_review.sql`. Payments status check adds `'dismissed'`; `alter table refunds alter column credit_note_id drop not null`.
- Modify: `apps/api/src/core/db/schema.ts` (`PaymentStatusDb`, refunds type), `packages/contracts/src/billing.ts` (`PAYMENT_STATUSES`), `errors.ts`
- Modify: `apps/api/src/modules/billing/platform.service.ts`, `billing.routes.ts`, `billing.schemas.ts`
- Modify: `apps/admin/src/pages/Payments.tsx`, `apps/admin/src/i18n.ts`; web `PaymentStatus` type + locales (`dismissed`)
- Test: `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Consumes: `settlePayment(…, { review })` and `'partial'` from Task 1.
- Produces: `applyReviewPayment(deps, userId, paymentId, body: { invoiceId?: string; reason: string }): Promise<Outcome<{ paymentId: string; result: SettleResult }>>`
  - Payment must be `needs_review`, else `409 PAYMENT_NOT_IN_REVIEW`. Takes L1.
  - If `invoiceId` is given it must belong to the same tenant and be `document_type 'invoice'`, else `404 INVOICE_NOT_FOUND`. Then re-point `payments.invoice_id`.
  - Then calls `settlePayment` with `observed = payment amount, paidAt = received_at ?? created_at`. If the result is still `needs_review`, the new `failure_reason` is returned.
- Produces: `dismissReviewPayment(deps, userId, paymentId, body: { reason: string })` → status `'dismissed'`, `failure_reason = reason`, audit `billing.payment_dismissed`.
- Produces: `refundPayment` credit-note rule:
  - **Paid invoice and a `succeeded`/`partially_refunded` payment:** credit note as today.
  - **Payment applied to an unpaid invoice (partial):** no credit note; `invoice.amount_paid_minor -= amount`.
  - **`needs_review` payment:** no credit note, invoice untouched; `succeeded_at = coalesce(succeeded_at, received_at, now)`.
- Produces routes (all `platform:billing` + `requireRecentReauth()`): `POST /platform/payments/:id/apply`, `POST /platform/payments/:id/dismiss`. Error code `PAYMENT_NOT_IN_REVIEW: 409`.

- [ ] **Step 1: Write the failing tests:**
  - `applies a review payment to the reissued invoice`:
    1. Trial on `starter`, then gateway checkout (payment P).
    2. Change plan to `pro`; this voids the first invoice and P fails.
    3. `fake.complete(P,'succeeded')` and process the webhook → P is `needs_review`.
    4. Manual-transfer checkout on `pro` → invoice B.
    5. Apply P to B → `result: 'partial'`, B `amount_paid_minor = P amount`.
  - `refunds a review payment without a credit note`: needs_review P → `POST /payments/P/refund {method:'manual_transfer', amountMinor: P amount}` → 201, `refunds.credit_note_id` null, P `refunded`, no `credit_note` document created.
  - `dismisses a review payment`: → status `dismissed`, audit `billing.payment_dismissed`. A second dismiss → `409 PAYMENT_NOT_IN_REVIEW`.
  - `refuses to apply a payment to another business's invoice`: → `404 INVOICE_NOT_FOUND`; P still `needs_review` on its own invoice.
  - `refunds part of a partial payment by lowering the invoice's paid amount`: partial payment 10000 on open invoice, refund 4000 → invoice `amount_paid_minor = 6000`, no credit note, payment `partially_refunded`.
- [ ] **Step 2: Run, expect FAIL** (404 route, constraint on `credit_note_id`).
- [ ] **Step 3: Write the migration and implement the services, routes and schemas** (`ApplyBody = { invoiceId?: uuid, reason }`, `DismissBody = { reason }`).
- [ ] **Step 4: Admin `Payments.tsx`:** on the "Needs review" tab show the row's `failureReason` and three actions:
  - **Apply:** invoice defaults to the payment's own invoice; reuse the manual-payment invoice search to pick another.
  - **Refund:** the existing wizard; the credit-note preview is hidden when none will be issued.
  - **Dismiss.**

  Each needs a reason, and all go through the existing re-auth flow. Add the fr/ar/en strings.
- [ ] **Step 5: Run the db tests, `npm test -w @lp/admin`, typecheck, expect PASS. Browser check (admin, fr): resolve one review payment each way.**
- [ ] **Step 6: Commit** `feat(billing): resolve payments that need review`.

### Task 3: Credit notes only through refunds

**Files:**
- Modify: `apps/api/src/modules/billing/billing.routes.ts` (remove `POST /credit-notes`), `platform.service.ts` (remove `createCreditNote`, keep `issueCreditNote` private), `billing.schemas.ts` (remove `CreditNoteBody`)
- Modify: `apps/admin/src/pages/Invoices.tsx` (remove the credit action and its strings; keep the credit-note list), `apps/admin/src/i18n.ts`
- Test: `apps/api/test/db/billing.test.ts`; convert any test using `createCreditNote` or `/credit-notes` into a refund (`grep -rn "credit-notes\|createCreditNote" apps`)

- [ ] **Step 1: Failing test** `has no standalone credit-note endpoint`: admin `POST /platform/credit-notes` → `404`.
- [ ] **Step 2: Run, expect FAIL (201/422).**
- [ ] **Step 3: Remove the route, function, schema and admin action; convert old tests.**
- [ ] **Step 4: Run `billing.test.ts` and `npm test -w @lp/admin`, expect PASS.**
- [ ] **Step 5: Commit** `refactor(billing): credit notes are issued only by refunds`.

### Task 4: Never leave an overdue business without an invoice

**Files:**
- Modify: `apps/api/src/modules/billing/subscription.service.ts`, `jobs.ts`, `platform.service.ts` (`updatePlan`), `packages/contracts/src/errors.ts`
- Test: `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Produces in `subscription.service.ts` (not `jobs.ts`: `jobs.ts` already imports `subscription.service.ts`, so the reverse import would be circular): `issueRenewalInvoice(tx, deps, tenantId: string, sub: Sub, now: Date): Promise<Outcome<{ id: string }> | null>`. This is the body of today's `billing.renewal_invoices` step from the existing-invoice check onwards (pending plan + `checkDowngrade`, issue, `afterIssue`). Returns null when the invoice already exists. Returns `rejected(409, 'PLAN_NOT_FOUND', { reason: 'no_price_for_interval' })` after auditing `billing.renewal_skipped` and logging `ALERT billing: renewal skipped`.
- Produces in `subscription.service.ts`: `ensureDueInvoice(tx, deps, tenantId: string, sub: Sub, now: Date): Promise<Outcome<{ id: string }>>`, for `past_due`/`suspended`:
  - an open invoice exists → it;
  - the subscription has no paid invoice → a `first_period` invoice (due `now + checkoutDueDays`);
  - otherwise → `issueRenewalInvoice`.
  - a subscription still on the Trial plan (ADR 0023) gets no invoice: the owner chooses a plan through checkout, which already issues it.
- Produces: error code `PLAN_PRICE_IN_USE: 409` (`{ interval, subscriptions: number }`).

- [ ] **Step 1: Failing tests:**
  - `issues an invoice on checkout when an overdue business has none` (review focus): trial ends unpaid → `past_due`; admin voids the open first invoice; tenant `POST /billing/checkout {planCode:'pro', interval:'month', method:'manual_transfer'}` → 200 with a new `invoiceNumber`, not `409`.
  - `lifecycle reissues a missing invoice for an overdue business`: same setup, `runLifecycle` → result contains `billing.due_invoice`; one open `first_period` invoice.
  - `refuses removing a plan price that live subscriptions use`: an `annual` subscription on `pro`; admin `PATCH /plans/:id {priceAnnualMinor: null}` (with re-auth) → `409 PLAN_PRICE_IN_USE`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - Lifecycle step `billing.due_invoice`, placed after `billing.period_end`: for `past_due`/`suspended` with no open invoice, call `ensureDueInvoice` (notify through `afterIssue`).
  - `invoiceToPay`: for `past_due`/`suspended` call `ensureDueInvoice` instead of `nothing_to_pay`.
  - The renewal step uses `issueRenewalInvoice`.
  - `updatePlan` counts subscriptions with status in `incomplete, trialing, active, past_due, suspended` on that plan and interval (or `pending_plan_id`/`pending_interval`) before nulling a price.
- [ ] **Step 4: Run `billing.test.ts`, expect PASS.**
- [ ] **Step 5: Commit** `fix(billing): overdue businesses always have an invoice to pay`.

### Task 5: Gateway checkout reuses a pending payment and locks the invoice

**Files:**
- Create: `db/migrations/0023_gateway_checkout_reuse.sql`. `payments` adds `checkout_url text`; setting `('billing.gateway_checkout_reuse_minutes', '30')`.
- Modify: `apps/api/src/modules/billing/provider.ts`, `settings.ts` (`gatewayCheckoutReuseMinutes`), `subscription.service.ts` (`checkout`), `schema.ts`
- Test: `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Produces: `PaymentProvider.createPayment(i: { …existing; merchantRef: string })`: our payment id, so an orphaned provider payment can be traced. `FakeProvider` stores it in its state.
- Produces: checkout gateway response `{ invoiceId, paymentId, redirectUrl, reused: boolean }`: 201 when created, 200 when reused.

- [ ] **Step 1: Failing tests:**
  - `reuses a pending gateway payment for the same invoice`: two gateway checkouts with different idempotency keys → same `paymentId` and `redirectUrl`, second has `reused: true`, one payment row.
  - `starts a new gateway payment after the reuse window`: clock `+31 min` → new `paymentId`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Inside the `idempotent` block, before calling the provider:
  - Lock the invoice `FOR UPDATE` and re-check it is `issued`/`uncollectible` with `amountDue > 0` (`409 INVOICE_NOT_OPEN` otherwise; this fixes the two-transaction race).
  - Look for a `pending` gateway payment on this invoice with the same provider and amount, `checkout_url` not null and `created_at > now − reuse minutes`. If one exists, return it.
  - Otherwise create a new one and store `checkout_url`.
- [ ] **Step 4: Run `billing.test.ts`, expect PASS.**
- [ ] **Step 5: Commit** `fix(billing): one pending gateway payment per invoice`.

### Task 6: Provider refunds in the worker

**Files:**
- Create: `db/migrations/0024_refund_jobs.sql`. `refunds` adds `attempts int not null default 0`, `error text`.
- Modify: `apps/api/src/core/jobs/boss.ts` (queue `billing.provider_refund`), `apps/api/src/worker.ts`, `apps/api/src/modules/billing/provider.ts`, `jobs.ts`, `platform.service.ts`, `billing.routes.ts`, `errors.ts`, `schema.ts`
- Modify: `apps/admin/src/pages/Payments.tsx` (Refunds tab: status, error, Retry), `apps/admin/src/i18n.ts`
- Test: `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Produces: `PaymentProvider.refund?(providerRef: string, amountMinor: number, idempotencyKey: string): Promise<{ refundRef: string }>`. `FakeProvider` returns the existing `refundRef` for a repeated key and has a test switch `failRefunds: boolean`.
- Produces: `refundPayment` with `method 'provider'`:
  - Admin-api checks only `payment.method === 'gateway'`.
  - In one transaction: credit note (Task 2 rule), a `refunds` row with status `'pending'`, payment `refunded_minor` reserved, and enqueue `billing.provider_refund { tenantId, refundId }`.
  - Responds `202 { refundId, status: 'pending', creditNoteNumber }`.
- Produces in `jobs.ts`: `processProviderRefund(deps: BillingDeps, data: { tenantId: string; refundId: string }): Promise<'succeeded' | 'failed' | 'retrying' | 'skipped'>`:
  1. Only `pending` refunds are processed; anything else returns `'skipped'`.
  2. If the provider has no `refund`, mark the refund failed with error `provider_refund_unavailable`.
  3. Otherwise call `provider.refund(ref, amount, refundId)` outside any transaction.
  4. On success: set `succeeded`, `provider_refund_ref`, `completed_at`; audit `billing.refund_completed`.
  5. On error: `attempts + 1`, store the error. Below 5 attempts, re-enqueue with `startAfter: 300` and return `'retrying'`. At 5, set `failed`, audit `billing.refund_failed`, log `ALERT`.
- Produces route: `POST /platform/refunds/:id/retry` (`platform:billing`, re-auth). Only a `failed` provider refund can be retried (`409 REFUND_NOT_RETRYABLE` otherwise); it resets to `pending`, `attempts 0`, `error null` and is enqueued.

- [ ] **Step 1: Failing tests:**
  - `queues a provider refund and completes it in the worker`: succeeded gateway payment → admin refund `method:'provider'` → 202 `pending`. `processProviderRefund` → `'succeeded'`; fake state has one refund.
  - `does not refund twice when the refund job runs again` (review focus): call `fake.refund(ref, amount, refundId)` first (crash after the provider call), then `processProviderRefund` → `'succeeded'`; fake state still has one refund. A second `processProviderRefund` → `'skipped'`.
  - `fails a refund after five attempts and lets an admin retry it`: `fake.failRefunds = true`, call `processProviderRefund` 5× → last result `'failed'`. `POST /refunds/:id/retry` → 202, refund `pending`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement migration, provider, service, job, worker wiring (`workEach` on `billing.provider_refund`), route.**
- [ ] **Step 4: Admin Refunds tab shows status/error and a Retry button for failed ones (fr/ar/en).**
- [ ] **Step 5: Run `billing.test.ts`, admin tests, typecheck, expect PASS.**
- [ ] **Step 6: Commit** `fix(billing): provider refunds run in the worker, outside the database transaction`.

### Task 7: Billing emails for grace ending, suspension and cancellation

**Files:**
- Create: `db/migrations/0025_grace_reminders.sql`. `subscriptions` adds `grace_reminder_for timestamptz`; setting `('billing.grace_reminder_days', '2')`.
- Modify: `apps/api/src/modules/billing/settings.ts` (`graceReminderDays`), `jobs.ts` (`NotifyKind`, `notifyOwners`, lifecycle), `apps/api/src/core/email/templates.ts`, `schema.ts`
- Test: `apps/api/test/db/billing.test.ts`; template completeness test if one exists for `templates.ts`

**Interfaces:**
- Produces: `NotifyKind` adds `'grace_ending' | 'suspended' | 'cancelled'`. `notifyOwners` data adds `graceEndsAt?: string` (ISO), passed to templates as `{date}` formatted for the tenant's locale in Africa/Tunis.
- Copy (en / fr; write ar to match):
  - `billing_grace_ending`:
    - en: subject `Account suspended on {date} — {business}`, line `A payment is still due. Pay it before {date} to keep your account active.`, action `Pay now`
    - fr: `Suspension du compte le {date} — {business}` / `Un paiement est toujours dû. Réglez-le avant le {date} pour garder votre compte actif.` / `Régler maintenant`
  - `billing_suspended`:
    - en: `Account suspended — {business}` / `Your account is suspended because a payment is overdue. Pay it to restore access right away.` / `Pay now`
    - fr: `Compte suspendu — {business}` / `Votre compte est suspendu car un paiement est en retard. Réglez-le pour rétablir l’accès immédiatement.` / `Régler maintenant`
  - `billing_cancelled`:
    - en: `Subscription ended — {business}` / `Your subscription has ended. Your data stays available read-only for 30 days; you can subscribe again at any time.` / `See billing`
    - fr: `Abonnement terminé — {business}` / `Votre abonnement est terminé. Vos données restent consultables pendant 30 jours ; vous pouvez vous réabonner à tout moment.` / `Voir la facturation`

- [ ] **Step 1: Failing tests** (assert on `billing.notify` jobs in `pgboss.job` by `data->>'kind'`, or on the capture email sender the tests already use):
  - `sends one grace reminder per grace end date`: overdue business, clock at `grace_ends_at − 1 day`. `runLifecycle` twice → one `grace_ending`. Admin changes the grace end (Task 8 path, or a direct update in the test) and the clock moves inside the new window → a second one.
  - `emails owners when the account is suspended and when it is cancelled`: run to `suspended` → one `suspended` notify; run past `suspended_to_cancelled_days` → one `cancelled` notify.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - Lifecycle step `billing.grace_reminder` before `billing.grace_expired`. Condition: `past_due` and `grace_ends_at − graceReminderDays ≤ now < grace_ends_at` and `grace_reminder_for is distinct from grace_ends_at`. Action: enqueue the notify and set `grace_reminder_for = grace_ends_at`.
  - Enqueue `suspended` in `grace_expired`, and `cancelled` in `period_end` (cancel branch) and `suspended_timeout`.
  - Add the templates in all three locales.
- [ ] **Step 4: Run tests, expect PASS.**
- [ ] **Step 5: Commit** `feat(billing): grace, suspension and cancellation emails`.

### Task 8: Extend grace periods (one business or all overdue)

**Files:**
- Modify: `apps/api/src/modules/billing/billing.schemas.ts`, `platform.service.ts`, `billing.routes.ts`
- Modify: `apps/admin/src/pages/Subscriptions.tsx` (grace date field on an overdue subscription; "Extend grace for all overdue" action), `apps/admin/src/i18n.ts`
- Modify: `docs/runbooks/payment-provider-outage.md` step 6
- Test: `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Produces: `PatchSubscriptionBody.graceEndsAt?: ISO datetime`. Allowed only when the subscription is `past_due` (else `409 INVALID_TRANSITION { reason: 'not_past_due' }`); must be `> now` (else `422 VALIDATION_FAILED`). Updates `subscriptions.grace_ends_at` and `tenants.grace_ends_at`; recorded in the audit `changes`.
- Produces: `extendGraceForAll(deps, userId, body: { days: number /* 1–30 */; reason: string }): Promise<Outcome<{ count: number }>>`, route `POST /platform/subscriptions/extend-grace` (`platform:billing`, re-auth). One tenant transaction per `past_due` subscription (L1 first); audit `subscription.grace_extended` each.

- [ ] **Step 1: Failing tests:**
  - `extends one overdue subscription's grace`
  - `extends grace for every overdue business` (two past_due, one active → `count: 2`, active untouched)
  - `refuses a grace date on an active subscription`
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement API and admin UI (fr/ar/en).** Rewrite runbook step 6: "use Subscriptions → Extend grace for all overdue (audited); changing `billing.grace_days` only affects businesses that become overdue later".
- [ ] **Step 4: Run tests + admin tests, expect PASS.**
- [ ] **Step 5: Commit** `feat(billing): extend grace for one or all overdue businesses`.

### Task 9: Trials: end a trial, warn about remaining days

**Files:**
- Modify: `apps/api/src/modules/tenants/tenant-status.ts` (`trial: ['active', 'past_due', 'cancelled']`), `apps/api/src/modules/billing/subscription.service.ts`, `billing.routes.ts`, `billing.schemas.ts`
- Modify: `apps/web/src/features/billing/Billing.tsx`, `apps/web/src/locales/{fr,ar,en}.ts`
- Test: `apps/api/test/db/billing.test.ts`; any tenant-status transition test that pins the map

**Interfaces:**
- Consumes: `voidOpenInvoices` (Task 1), notify kind `'cancelled'` (Task 7).
- Produces: `endTrial(deps, t: TenantContext, userId: string, body: { reason?: string }): Promise<Outcome<{ status: 'cancelled' }>>`, route `POST /t/:slug/billing/end-trial` (`billing:manage`, `requireRecentReauth()`):
  1. `lockTenant`; the subscription must be `trialing`, else `409 INVALID_TRANSITION`.
  2. `voidOpenInvoices(first_period, 'trial ended by owner', 'refuse')`.
  3. Subscription → `cancelled` with `cancelled_at`; `transitionTenant` → `cancelled`.
  4. Audit `subscription.trial_ended`; notify `cancelled`.

- [ ] **Step 1: Failing tests:**
  - `ends a trial without overdue or suspension`:
    1. Trial → end-trial (with re-auth) → tenant `cancelled`, subscription `cancelled`, first invoice `void`.
    2. `runLifecycle` at trial end + 10 days → no `past_due`, no `past_due` notify.
    3. Manual-transfer checkout `pro` → new `incomplete` subscription; full manual payment → tenant `active`.
  - `refuses to end a trial that is not running`: active subscription → `409`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement API.**
- [ ] **Step 4: Web `Billing.tsx`:**
  - "End trial" action on a trialing subscription: confirm dialog → `useReauth().run` → `POST end-trial`.
  - In the subscribe/pay dialog when `sub.status === 'trialing'`, add the note: en `Your paid period starts on the day of payment. The remaining trial days (until {date}) end at that point.` / fr `Votre période payée commence le jour du paiement. Les jours d’essai restants (jusqu’au {date}) prennent fin à ce moment-là.` (ar to match).
  - End-trial copy in fr/ar/en.
- [ ] **Step 5: Run db tests, `npm test -w @lp/web`, typecheck. Browser check (web, fr and ar): note visible, end trial works.**
- [ ] **Step 6: Commit** `feat(billing): owners can end a trial; warn that paying ends the trial`.

### Task 10: Upgrade after an early renewal

**Files:**
- Modify: `apps/api/src/modules/billing/settings.ts`, `subscription.service.ts` (`changePlan` upgrade branch)
- Test: `apps/api/test/unit/billing.test.ts`, `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Produces: `subtractInterval(d: Date, interval: 'month' | 'year'): Date`, month-end clamped like `addInterval`.
- Rule: when `sub.current_period_start > now` (next period already paid):
  - `tail = current_period_start − now` (seconds);
  - `prev = current_period_start − subtractInterval(current_period_start, interval)`;
  - `credit = prorate(old, periodSeconds, periodSeconds) + prorate(old, tail, prev)`, and `charge` the same with the new price.

  Otherwise the rule is unchanged.

- [ ] **Step 1: Failing tests:**
  - unit `subtracts months with month-end clamping`: `2027-03-31 − month = 2027-02-28`; `2028-03-31 − month = 2028-02-29`; `2028-02-29 − year = 2027-02-28`.
  - db `charges the rest of the current period when upgrading after an early renewal`:
    1. Active monthly `pro`. Clock to `period_end − 3 days`; pay the renewal invoice.
    2. Upgrade to `business`.
    3. Upgrade subtotal = `(prorate(new, P, P) + prorate(new, tail, prev)) − (prorate(old, P, P) + prorate(old, tail, prev))`, computed in the test with the same helpers.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both files, expect PASS.**
- [ ] **Step 5: Commit** `fix(billing): upgrade after an early renewal covers the current period`.

### Task 11: Hourly per-tenant lifecycle

**Files:**
- Modify: `apps/api/src/core/jobs/boss.ts` (queue `billing.lifecycle_tenant`), `apps/api/src/modules/billing/jobs.ts`, `apps/api/src/worker.ts`
- Test: `apps/api/test/db/billing.test.ts`

**Interfaces:**
- Produces: `enqueueLifecycle(deps: Pick<BillingDeps, 'db' | 'jobs'>, now: Date): Promise<number>`: one `billing.lifecycle_tenant { tenantId }` per `tenantsWithBillingDue`, `singletonKey: lifecycle:<tenantId>`.
- Worker: `billing.lifecycle` handler calls `enqueueLifecycle`. `workEach('billing.lifecycle_tenant', job => runLifecycle(billing, job.data.tenantId))` keeps the per-tenant error log. Schedule `'15 * * * *'`.

- [ ] **Step 1: Failing test** `fans the lifecycle out as one job per due business`: a trial ending within the notice window. `enqueueLifecycle` with a recording `jobs` fake (`{ enqueue: vi.fn() }`) → called with `'billing.lifecycle_tenant'`, `{ tenantId }`, `{ singletonKey: 'lifecycle:' + tenantId }`; returns ≥ 1.
- [ ] **Step 2: Run, expect FAIL. Step 3: implement. Step 4: run, PASS.**
- [ ] **Step 5: Commit** `perf(billing): hourly lifecycle, one job per business`.

### Task 12: Arabic text in invoice PDFs

**Files:**
- Create: `apps/api/assets/fonts/NotoNaskhArabic-Regular.ttf` and `apps/api/assets/fonts/OFL.txt`, from the Noto project (`github.com/notofonts/arabic` releases or Google Fonts; SIL Open Font License). Check the licence file is included.
- Create: `apps/api/src/modules/billing/arabic.ts`
- Modify: `apps/api/src/modules/billing/pdf.ts`, `invoice-pdf.ts`, `apps/api/package.json` (`fontkit`, `bidi-js`; dev `@types/fontkit`), `Dockerfile` (runtime: `COPY --from=build --chown=node:node /app/apps/api/assets apps/api/assets`)
- Test: `apps/api/test/unit/billing.test.ts` (`describe('PDF writer')`)

**Interfaces:**
- Produces in `arabic.ts`:
  - `apiAssetPath(rel: string): string`: walks up from `import.meta.url` to the directory whose `package.json` name is `@lp/api` (works from `src/` and `dist/src/`).
  - `arabicFont(): Font`: lazy fontkit singleton.
  - `hasArabic(s: string): boolean` (U+0600–06FF, 0750–077F, FB50–FDFF, FE70–FEFF).
  - `visualRuns(text: string): { text: string; rtl: boolean }[]`: bidi-js levels, runs in visual order.
  - `shapeArabic(text: string): { glyphIds: number[]; advance: number /* font units */ }`: fontkit `layout`, glyphs in visual order.
- `PdfDocument`:
  - Splits each text op into `visualRuns`. Arabic runs use font resource `F4`: `Type0` / `Identity-H` / `CIDFontType2`, with a `FontFile2` subset (`font.createSubset()`), `W` widths and a `ToUnicode` CMap. Other runs use the current WinAnsi fonts.
  - `F4` is embedded only when a page uses it.
  - `textWidth` and right alignment sum the run widths.
- `unsupportedCharacters` stays true only for characters that are neither WinAnsi nor Arabic.

- [ ] **Step 1: Failing tests:**
  - `shapes Arabic letters into joined forms`: `shapeArabic('بب').glyphIds` ≠ two copies of `shapeArabic('ب').glyphIds[0]`.
  - `orders a mixed line visually`: `visualRuns('Salon الأمل 2').map(r => r.rtl)` equals `[false, true, false]`, and the RTL run's text is `الأمل`.
  - `renders an Arabic buyer name without unsupported characters`: `renderInvoicePdf` with buyer name `صالون الأمل` → `unsupportedCharacters === false`, PDF text contains `/FontFile2`.
  - `keeps Latin-only invoices free of embedded fonts`: existing fixture → no `/FontFile2`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Add the dependencies and font, implement `arabic.ts` and the writer changes.**
- [ ] **Step 4: Run unit tests, expect PASS.** Write the Arabic-buyer PDF to the scratchpad and open it with the Read tool: the name reads right to left with joined letters, and the French text is unchanged. Run `docker build .` and confirm the image contains `apps/api/assets/fonts`.
- [ ] **Step 5: Commit** `feat(billing): Arabic text in invoice PDFs`.

### Task 13: Records and full verification

**Files:**
- Create: `docs/adr/0024-billing-fixes.md`. Rows:
  - partial payments and `INVOICE_PARTIALLY_PAID` rule;
  - review actions + `dismissed` status + refunds without credit notes;
  - credit notes only via refunds (amends ADR 0012 #7);
  - provider refunds in the worker (amends #8);
  - `ensureDueInvoice` and `PLAN_PRICE_IN_USE`;
  - gateway checkout reuse;
  - new emails;
  - grace extension;
  - `trial → cancelled` (amends §14.2, owner decision 2026-12-08);
  - first period starts at the payment date (amends #9);
  - upgrade after early renewal;
  - hourly lifecycle (amends #13);
  - Arabic font (amends #6);
  - old debt not required on reactivation (default).
- Modify: `docs/decisions.md`. Add a row for "Old debt on reactivation — Open (default applied: not required)" and the trial-end owner decision.
- Modify: `docs/runbooks/payment-provider-outage.md` step 5. Replace "settle" with the three admin actions; failed provider refunds → Refunds tab → Retry.
- Modify: `docs/phase-9-status.md`. Append a "Fixes 2026-12-08" section listing the tasks and their tests.

- [ ] **Step 1: Write the ADR, decisions, runbook and status updates.**
- [ ] **Step 2: Full gate:** `npm run lint && npm run typecheck && npm test && npm run test:db`. Expected: all green; report any failure with its output.
- [ ] **Step 3: Commit** `docs: ADR 0024 billing fixes` **and push** to the remote (phase workflow).
