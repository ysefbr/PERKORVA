# Phase 5 status (plan §28 P5 — customers and credentials)

Updated 2026-12-03.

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

## Acceptance (§28 P5)

- [x] The same phone is accepted at two businesses and rejected twice in one.
- [x] Cross-format tokens → `422`; rotated QR → `404`.
- [ ] Field test in 3 categories: needs the scanner and card screens below.

## Not done yet: frontend

- P5: customers list/create with the handoff QR (B-04/B-05), scanner (camera + manual), minimal card app page.
- P4 (carried over): services (B-14), team (B-15), accept invitation, category change (B-17), onboarding steps 4 and 7.

## Configuration change

The API needs three new variables: `TOKEN_PEPPER_V1`, `QR_DERIVATION_KEY_V1` (32 random bytes, base64 each) and `CARD_APP_URL`. See `.env.example`.

## Deferred

- Loyalty data in customer, list, QR and card responses (P6); wallet passes (P7).
- Self sign-up (`/public/join`) — needs Turnstile keys (EXT-11).
- Export file deletion job and signed bucket URLs (object storage, EXT item).
