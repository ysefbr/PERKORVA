# Wallet provider outage (Apple or Google)

Plan §18.8, §18.12, ADR 0014. Wallets are optional: the card works without them. Wallet flags stay off
in production until EXT-01/02/03 are complete.

## How the system behaves

- Each pass update is a job: Apple and Google calls retry 8 times with exponential backoff from 30 s
  (≈ 4 hours in total), then go to `wallet.dead_letter` (kept 30 days).
- A credential failure (APNs 403, Google 401/403) marks the provider `degraded`; the API hides that
  wallet's button for new downloads (health cached 30 seconds). The next success clears it.
- An expired certificate pauses syncs as `retry` (not dead-lettered); nightly `wallet.reconcile`
  re-queues passes whose delivered version is behind.

## Steps

1. Admin → Operations → Wallet: provider status, 24-hour success rate, undelivered passes, dead letters.
2. **Provider outage** (Apple/Google status page): wait. Jobs retry; after recovery, retry dead letters
   from admin → Operations (each retry is audited). Optionally switch the flag off
   (`wallet.apple.enabled` / `wallet.google.enabled`) to hide the buttons during a long outage.
3. **Credentials** (`degraded`, 401/403): Apple → certificate expired or revoked
   ([renewal](apple-certificate-renewal.md)); Google → service-account key revoked or issuer access
   removed: create a new key, update `GOOGLE_WALLET_SERVICE_ACCOUNT_B64` on api and worker, deploy.
4. **Permanent errors** (400, invalid content) go to the dead-letter queue at once: read the error in the
   dead-letter list; usually business data (e.g. a logo URL) — fix it, then retry.
5. Verify: the dead-letter list empties, `queue_lag` and `dead_letters` alerts stop, a test pass on
   staging updates after a visit.
