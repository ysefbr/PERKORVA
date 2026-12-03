# Phase 5 status (plan §28 P5 — customers and credentials)

Updated 2026-12-03 (screens added).

## Done and verified (backend)

| Area | What | Evidence |
| --- | --- | --- |
| Schema | `0008_customers`: customers, credentials (one active per kind), append-only consent events, exports, `resolve_card_link` | Migrator on dev + test DBs |
| Customers | Create (IK, `customers_limit`, `PHONE_EXISTS`, member code, consent event, both credentials, handoff QR), search (phone suffix, member code, name), get, edit (masked audit diff), deactivate, reactivate, anonymize (owner, re-auth, typed name) | `customers.test.ts` |
| Credentials | `ct1_` card links (shown once) and `LC1.` QR codes (re-derivable); keyed, domain-separated hashes; rotation (IK) | `customers.test.ts` |
| QR resolve | Format check before lookup; card links explained (`reason: card_link`); foreign, unknown and revoked → the same 404; 60/min/member; miss alert | `customers.test.ts` |
| Public card | `GET /public/card`, `PUT /public/card/consent`; 404 / 410 `CARD_LINK_REPLACED` / `CARD_INACTIVE` / `PROGRAM_ENDED`; card-origin CORS without credentials | `customers.test.ts` |
| Exports | Request (entitlement `export`) → transactional job → worker writes a CSV (formula-safe) → status → audited download | `customers.test.ts` |

Totals: **93 database tests** plus unit tests passing; lint and typecheck clean.

## Done: Phase 5 screens (ADR 0008)

| Screen | Route | What |
| --- | --- | --- |
| B-04 Scanner | `/t/:slug/scan` | Camera (`BarcodeDetector`, zxing fallback), torch, vibration, 3-second repeat guard, card-link hint, not-found → search, manual search |
| B-05 Customers | `/t/:slug/customers` | Search (phone digits, member code, name), filters (active, no visit for 45 days, deactivated, all), paging, export (request → progress → download) |
| B-06 Registration | `/t/:slug/customers/new` | DEC-21 phone rule, consent unticked, Idempotency-Key, `PHONE_EXISTS` → open profile, full-panel handoff QR hidden after 2 minutes |
| B-07 Profile | `/t/:slug/customers/:id` | Details, edit (changed fields only), new QR / card link with reason and handoff, deactivate / reactivate, anonymize (owner, re-auth, type the first name), credential status, consent history |
| Card | `card…/c/:token` | Business, first name, member code, QR; every §19.9 error state |

Verified: typecheck, lint, production builds, and a smoke run through the web and card proxies: register → handoff link → card page → card QR → scanner resolve → rotate (old link 410, old QR 404) → export CSV.

## Acceptance (§28 P5)

- [x] The same phone is accepted at two businesses and rejected twice in one.
- [x] Cross-format tokens → `422`; rotated QR → `404`.
- [ ] Field test in 3 categories: the screens are ready; this needs real phones, real people and three businesses.

## Configuration change

The API needs three new variables: `TOKEN_PEPPER_V1`, `QR_DERIVATION_KEY_V1` (32 random bytes, base64 each) and `CARD_APP_URL`. See `.env.example`.

## Deferred

- Loyalty data in customer, list, QR and card responses (P6); wallet passes (P7).
- Self sign-up (`/public/join`) — needs Turnstile keys (EXT-11).
- Export file deletion job and signed bucket URLs (object storage, EXT item).
