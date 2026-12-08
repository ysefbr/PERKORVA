# Payment provider outage

Plan §15.5–§15.9, ADR 0012. Payments are confirmed only from the provider's verified status: a webhook
(stored first in `payment_events`, then processed) or the reconciliation job every 15 minutes
(`billing.reconcile_payments`). Bank transfers are recorded manually by billing admins and do not depend
on the gateway. Until DEC-12/EXT-04 are complete production runs with `PAYMENT_PROVIDER=none`
(bank transfer only).

## Symptoms

- Owners report "payment done, still unpaid"; payments stay `pending` past `billing.gateway_pending_fail_hours`.
- `payment_unmatched` alert; payment events stuck unprocessed (admin → Billing → payment events).
- Checkout errors `503 GATEWAY_UNAVAILABLE` (expected when no provider is configured).

## Steps

1. Check the provider's status page and the worker logs for `gateway payments reconciled` and
   `payment event processed`.
2. **Provider down:** nothing to do in our data. Reconciliation retries every 15 minutes; tell owners to
   wait or pay by bank transfer (the checkout page offers it). If the outage is long, turn off
   `billing.gateway_enabled` (admin → Configuration, audited) to hide online payment, and turn it back on
   afterwards. Owners then report their transfers with "I've paid"; confirm them in admin → Payments →
   To confirm (ADR 0022).
3. **Webhooks not arriving** but the provider is up: verify the webhook URL
   (`PUBLIC_API_URL/webhooks/payments/<provider>`) and secret at the provider. Reconciliation still
   confirms payments; no action is lost.
4. **Unmatched event:** open it (admin → Billing → payment events). Usually a reference typed by hand or
   a payment for a cancelled invoice. Match it by recording the payment against the right invoice, or
   refund through the provider; reprocess the event from the same screen.
5. **`needs_review` payment** (amount differs from the invoice): confirm with the owner, then settle,
   adjust with a credit note, or refund. Tenant status never changes automatically for these.
6. **Grace period:** if many businesses risk suspension because of the outage, extend
   `billing.grace_days` temporarily (admin → Configuration, audited) and restore it afterwards.
