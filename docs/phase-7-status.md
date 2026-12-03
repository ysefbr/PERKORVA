# Phase 7 status (plan §28 P7 — customer digital card)

Updated 2026-12-03.

## Done and verified

| Screen / area | Route or endpoint | What | Evidence |
| --- | --- | --- | --- |
| C-01 Card | `/c/:token` | Business identity (colours when entitled, category icon), greeting, QR, member code, `ProgressDisplay` "5 of 8 washes", "3 more washes to: …" (+ earn rate for spend programs), available reward, paused and ended states, "Updated …", "Remove from this device" | `text.test.ts`, smoke run |
| C-02 QR full screen | tap on the QR | Largest QR on white, member code, brightness hint, offline badge | build |
| C-03 Rewards | `/c/:token/rewards` | Available rewards with expiry and "show your QR"; past rewards (online only) | `card.test.ts` |
| C-04 History | `/c/:token/history` | Date, location, services, points, amount for spend visits; adjustments "by {business}"; voided visits hidden; paging | `card.test.ts` |
| C-05 Info | `/c/:token/info` | Rules in plain words, phone, locations with map link and hours per settings | `card.test.ts`, `text.test.ts` |
| C-07 Consent | on C-05 | One switch per channel, current state with date | `card.test.ts` |
| C-08 Self sign-up | `/j/:slug`, `GET/POST /public/join/{slug}` | Turnstile, 201 → card with home-screen guidance, neutral 202, closed → 404, 5/h/IP, owner alert | `card.test.ts`, smoke run with Cloudflare's test secret |
| C-09 Lost card | `/help/lost-card` | v1 wording | build |
| C-10 Device list | `/` | Saved cards with Open / Remove | `store.test.ts` |
| C-11 Install prompt | on C-01 | From the second opening (or after sign-up): Android button or iOS steps | build |
| Offline | service worker + Cache Storage | App shell offline; last card per `sha256(token)`; 7-day display, days 8–30 QR hidden, deleted after 30; 404/410 purge; refresh on reconnect/focus | `store.test.ts` |
| B-17 Join poster | Settings | Printable QR to `/j/{slug}` when self sign-up is on | build |
| Arabic / RTL | all screens | Strings in fr / ar / en; `dir="rtl"` from the shared i18n setup | `text.test.ts` |

Totals: card 17 unit tests, API 44 unit + database tests (8 new for the card and sign-up); lint and typecheck clean.
Initial card JS ≈ 52 KB gzip (budget 90 KB) — see ADR 0010 for the Preact decision.

## Acceptance (§28 P7)

- [ ] LCP < 1.5 s on throttled 4G; offline, 7/30-day and `410` purge tests in Playwright — the rules are unit-tested; the browser measurements need Playwright and a real browser, not available here.
- [x] Forbidden-terms check passes (balance / catalogue / "spend your points" and industry terms) on card strings, dashboard strings and the built bundle.
- [ ] Visual review in fr / ar for a per-visit and a per-amount business — needs a person on real phones.

## Configuration

- `TURNSTILE_SECRET_KEY` (API): required in staging and production; development uses Cloudflare's test secret.
- `VITE_TURNSTILE_SITE_KEY` (card) and `VITE_CARD_APP_URL` (dashboard): optional in development.
- Migration `0011_public_join` (applied to the dev database).

## Deferred

- Wallet buttons and passes (P11), per-business home-screen icons (needs logo uploads), OTP card recovery (DEC-09, v2).
