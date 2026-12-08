# Billing and payment fixes — design

Date: 2026-12-08. Source: billing/payment workflow analysis of `apps/api/src/modules/billing` (Phase 9, ADR 0012).
Implementation plan: `docs/superpowers/plans/2026-12-08-billing-fixes.md`.

## Decisions taken with the owner (2026-12-08)

| Topic | Decision |
| --- | --- |
| `needs_review` payments | A billing admin can **apply** (to the same or another open invoice of the same business), **refund**, or **dismiss** (handled outside the system) them. |
| Partial payments | A payment smaller than the invoice's open balance is accepted as a **partial payment**: the invoice stays open, the account activates when the balance reaches zero. A payment larger than the open balance goes to `needs_review`. |
| Credit notes | **Always paired with a refund.** The standalone `POST /platform/credit-notes` is removed; credit notes are issued only by a refund of a payment on a paid invoice. |
| Trial: paying early | **Warn only.** The paid period still starts at payment; the subscribe dialog says the remaining trial days end then. |
| Trial: ending | Owners can **end a trial**. Adds `trial → cancelled` to the tenant transitions (§14.2). No overdue status, no suspension, no overdue emails. |
| Arabic in PDFs | **Embed an open-licence Arabic font** (Noto Naskh Arabic, OFL) with shaping and bidi ordering; invoice language stays French. |

## Defaults applied (not asked; recorded in ADR 0024 and `docs/decisions.md`)

- **Old debt on reactivation:** kept as today: unpaid invoices of a cancelled subscription become `uncollectible` and do not block a new subscription.
- **Partially paid invoices are never voided silently.** Tenant actions that would void one are refused (`409 INVOICE_PARTIALLY_PAID`); system jobs skip it and raise an alert so an admin refunds the paid part.
- **Failed provider refunds keep the amount reserved** on the payment until an admin retries them.

## Required behaviour, by finding

1. **Review dead end:** apply / refund / dismiss as above; refunds of money never applied to a paid invoice need no credit note.
2. **No invoice to pay:** a `past_due` or `suspended` subscription without an open invoice gets one issued, by the lifecycle job and on checkout. A renewal skipped because the plan has no price for the interval is logged and audited, and an admin cannot remove a price that live subscriptions use.
3. **Double gateway charge:** checkout reuses a pending gateway payment for the same invoice and amount created within `billing.gateway_checkout_reuse_minutes` (default 30).
4. **Refund inside the transaction:** provider refunds run in the worker after commit, with the refund id as the provider idempotency key; failures retry, then fail with an alert and an admin retry action.
5. **Grace extension:** admins can set one subscription's grace end, or extend every overdue subscription by N days. The outage runbook uses this.
6. **Credit notes without refund:** removed (see decisions).
7. **Billing emails:** add `grace_ending` (sent once per grace end date, `billing.grace_reminder_days` before it, default 2), `suspended` and `cancelled`, in fr/ar/en.
8. **Arabic PDFs:** see decisions.
9. **Trials:** see decisions.
10. **First paid period** starts at the payment's own date (received date / provider paid date), clamped between the invoice's issue date and now.
11. **Checkout race:** the gateway step locks the invoice and re-checks it is open.
12. **Lifecycle:** runs hourly, fanned out as one job per due business.
13. **Upgrade after an early renewal:** the prorated invoice also covers the rest of the current period.
14. **Old debt:** default above.

## Out of scope

External decisions that still block production: DEC-03/EXT-05 (tax rules and seller identity), DEC-12/EXT-04 (real gateway), DEC-13 (email provider).
