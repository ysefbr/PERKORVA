# Phase 11 status (plan §28 P11 — digital wallet passes, optional for launch)

Updated 2026-12-03.

## Done and verified

| Area | Where | What | Evidence |
| --- | --- | --- | --- |
| Schema | `0014_wallet.sql` | Plan tables, revoked-pass guard, shared provider health, resolvers, device cleanup and retention, tenant purge extended | `wallet.test.ts`, RLS catalog test, purge test |
| Foundation (§18.2 concerns 1, 2, 5, 7, 8) | `modules/wallet` | Provider-neutral content and hash, provider contract, change signals, update pipeline with leases, retries and dead letters, reconciliation, certificate check | `wallet.test.ts` (fake providers, 13 tests) |
| Apple (concerns 3, 6) | `providers/apple`, PassKit routes | Signed `.pkpass`, APNs over HTTP/2, the web service (register, serials, pass, unregister, log), voided passes | `wallet-apple.test.ts` (test CA, fake APNs, 4 tests) |
| Google (concern 4) | `providers/google` | Class and object insert/patch, save JWT, `INACTIVE`, error mapping | `test/unit/wallet-google.test.ts` (fake Wallet API, 4 tests) |
| C-06 card buttons | `apps/card` | Shown when the API allows it and the device matches; ticket → download (Apple), save link (Google); "your card here still works" on failure | card tests, build |
| B-07 Wallet tab | `apps/web` | Passes per provider, delivery state, recent updates, "Resync wallet" | `wallet.test.ts` (API), typecheck, build |
| A-02 / A-04 / A-12 | `apps/admin` | Wallet summary, per-business Wallet tab, provider health with metrics and alerts, dead letters with retry | `wallet.test.ts` (admin API), typecheck, build |

§26.8 coverage:

- `.pkpass` build: the ZIP has `pass.json`, `manifest.json`, `signature`, `icon.png` and the three `pass.strings`; the manifest SHA-1 hashes match; the PKCS#7 signature verifies with the test chain (and fails on a tampered manifest); `pass.json` passes the schema; the barcode equals the derived QR.
- APNs: topic header and `{}` body over the client certificate; `410` deletes the registration and the orphaned device; `429` schedules a retry.
- Google: insert → `409` → patch; `404` on patch → re-insert; the JWT claims (`aud`, `typ`, `origins`) and RS256 signature verify.
- Update pipeline: unchanged hash → no job; QR rotation → the new barcode is sent; deactivation → voided pass without QR; a name change re-syncs every pass in batches, spread per provider; a stale job → `skipped_stale`.
- Health: an expired test certificate hides the button (`wallet.apple = false`) and the download returns `503 WALLET_UNAVAILABLE`.

Totals: **232 database tests** (17 new), API unit 62 (10 new), card 18 (1 new), contracts 91; lint and typecheck clean. Every translation key used by the admin (335), web (602) and card (74) apps exists in fr, ar and en.

Dev smoke (API and worker processes, `WALLET_PROVIDERS=fake`): card flags on; Google save link; Apple ticket → `.pkpass` download; a visit recorded through the API was picked up by the worker and both passes reached version 2/2 within seconds, with `class_sync`, `insert`, `create`, `patch` and `push` logged; B-07 tab; PassKit guards (`404` wrong pass type, `204` no serials); forged ticket `404`; health rows `ok`. No errors in either log.

## Acceptance (§28 P11)

- [ ] **Physical-device updates within 60 s** — needs EXT-01 (Apple certificate) and EXT-02 (Google issuer), a public HTTPS API and physical iPhones and Android phones. The pipeline delivers in seconds in development; not yet observed on a device.
- [x] Voiding: deactivation, anonymization and archiving revoke passes; Apple serves a voided pass, Google gets `INACTIVE`.
- [x] Certificate health: daily check with 60/30/7-day alerts; an expired certificate hides the button, refuses downloads and pauses syncs.
- [x] Correct labels and reward text: the tenant's unit labels and the shared reward formatter on both passes; labels localized fr/ar/en.
- [x] Production flags stay off: `wallet.apple.enabled` and `wallet.google.enabled` are `false` by default; nothing is configured without the EXT secrets.

## Still to do before enabling in production

- EXT-01 (Apple organization enrollment, Pass Type ID after DEC-24, certificate), EXT-02 (Google issuer, service account, publishing access), EXT-03 (Google Wallet usable by Tunisian users on ≥ 2 Android devices).
- Spikes that need those accounts: Apple push headers (`apns-push-type`), Google `reviewStatus` and class rules.
- Official "Add to Apple Wallet" / "Add to Google Wallet" badge artwork (C-06 uses plain buttons) and real pass artwork in `WALLET_ASSETS_DIR` (placeholders otherwise).
- A public program logo URL on `assets.DOMAIN` for Google (`GOOGLE_WALLET_LOGO_URL`).
- The screens were built, compiled and checked through the API, but not clicked through in a browser here.
