# ADR 0007 — Phase 5 customers, credentials, card, exports

- Status: accepted
- Date: 2026-12-03
- Plan references: §9.6, §10.5, §12, §13.1–§13.7, §19.5, §19.9

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Migration | `0008_customers` (plan file name: `0006_customers`) holds customers, credentials, consent events, exports and `resolve_card_link` | Numbering continues from the migrations already applied |
| 2 | New keys | `TOKEN_PEPPER_V1`, `QR_DERIVATION_KEY_V1` (32 random bytes, base64), `CARD_APP_URL`; tokens follow §12.1 exactly (`ct1_` / `LC1.`, keyed and domain-separated hashes, current pepper first with lazy re-hash) | §12.2. Missing keys stop the API at boot |
| 3 | One-time links and idempotency | Stored idempotent responses for customer creation and credential rotation have the card link removed (`cardLinkUrl: null`, `cardLinkRedacted: true`). A replay therefore does not show the link again; staff rotate it if it was lost | §12.1 "the database stores only keyed hashes" outranks the §10.5 verbatim replay |
| 4 | Error detail names | Details that the plan calls `status` are renamed: `PHONE_EXISTS {customerId, customerStatus}`, `CUSTOMER_INACTIVE {customerStatus}`, `TENANT_STATUS_BLOCKED {tenantStatus, policy}` | `status` is the HTTP status member of problem+json (§19.1); the P3 tenant status was silently overwritten |
| 5 | Error codes | `CARD_TOKEN_MALFORMED` (422, card endpoint format check), `CONFIRMATION_MISMATCH` (422, anonymize), `EXPORT_NOT_FOUND` (404) | §12.1 requires a 422 before lookup; §19.5 lists a bare 422 for anonymize |
| 6 | DEC-21 | Default applied: the phone is required unless the request sets `noPhone: true` | Class B decision with no recorded answer |
| 7 | Customers limit | `customers_limit` counts **active** customers; reactivation is checked | §15.8 lists reactivation as an enforcement point, so inactive customers do not count |
| 8 | QR-miss alert | A counter over a 10-minute window per member. The 21st miss writes one `security.qr_resolve_misses` audit row | §12.5 ("20 consecutive 404s") approximated with the existing rate-limit counters |
| 9 | Object storage | `ObjectStore` interface; `LocalObjectStore` (directory `OBJECT_STORE_DIR`) for dev and tests. Production needs an S3-compatible private bucket (EXT item) | No bucket yet; the interface keeps the swap local |
| 10 | Export download | `GET /t/{slug}/exports/{id}/download`, behind the session, `customers:export`, audited. The 10-minute signed URL arrives with the bucket. Files are kept 24 hours (status `expired` afterwards); the deletion job arrives with the job registry work | §13.7 |
| 11 | CSV safety | Every cell is quoted; values starting with `= + - @ TAB CR` get a leading `'`; UTF-8 BOM so spreadsheets read Arabic correctly | CSV formula injection |
| 12 | Card CORS | `/api/v1/public/card` is mounted outside the session chain. It sends CORS headers only for the card origin, never allows credentials, and answers `Cache-Control: no-store` and `Referrer-Policy: no-referrer` | §4.4, §12.5 |
| 13 | Card content in P5 | Business name, colours (only with `custom_branding`), address and phone per `cardDisplay`, first name, member code, category icon, QR value. Program, progress and rewards (P6) and wallets (P7) are null | Minimal card for field tests (§28 P5) |
| 14 | API job queue | The API starts pg-boss with `supervise` and `schedule` off: it only enqueues inside the business transaction. The worker runs `customers.export` | Maintenance belongs to the worker |
