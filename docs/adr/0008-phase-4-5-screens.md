# ADR 0008 — Phase 4 and 5 screens

- Status: accepted
- Date: 2026-12-03
- Plan references: §2 (stack), §20, §21.1, §22 (B-01, B-02, B-04–B-07, B-14, B-15, B-17), §23

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | New dependencies | `qrcode` (in `@lp/ui`) draws QR codes; `@zxing/browser` + `@zxing/library` (in `@lp/web`) read them when the browser has no `BarcodeDetector` | Both are named in the §2 stack table; no substitution |
| 2 | QR drawing | `QRCode` builds an SVG path from the `qrcode` matrix (no generated markup injected). It is exported from `@lp/ui/qr`, not the `@lp/ui` index | Keeps the encoder (≈ 10 KB gzip) out of the initial bundle; initial JS is ≈ 196 KB gzip against the 250 KB budget (§20) |
| 3 | Scanner | `BarcodeDetector` first; zxing loads with a dynamic import only as the fallback. Torch when the camera supports it, vibration on read, the same code ignored for 3 seconds, manual search always shown; camera denied or missing → search | B-04 behaviour; the zxing chunk (≈ 117 KB gzip) never loads on browsers with `BarcodeDetector` |
| 4 | Re-authentication | One prompt (`useReauth`) wraps sensitive calls: on `401 REAUTH_REQUIRED` it asks for the password (and TOTP if enabled), calls `/auth/reauthenticate`, then repeats the call once | Same pattern for owner invitations, role and extra-permission changes, category change and anonymization |
| 5 | Idempotency keys | `crypto.randomUUID()` per logical submission, kept across retries and the re-auth repeat, renewed after success (and after `CATEGORY_PREVIEW_STALE`) | §10.5: a double tap or a lost response never creates twice |
| 6 | Invitation token | The email link carries `#token=`; the accept screen removes it from the address bar and keeps it in `sessionStorage` (this tab only) across a sign-in detour, then deletes it once accepted | The token never reaches a server log; an existing account can sign in and come back |
| 7 | Handoff QR | Shown full-panel after registration or a new card link, hidden after 2 minutes; an idempotent replay shows "link shown only once" (ADR 0007 #3) | B-06; the link is never stored |
| 8 | Export download | The ready file downloads through the session-protected `GET …/exports/{id}/download` link | Signed bucket URLs arrive with object storage (ADR 0007 #10) |
| 9 | Card app (P5 minimum) | `/c/:token` page: business, first name, member code, QR, address/phone per settings, every §19.9 error state; refreshes when the page becomes visible; requests omit cookies. In development a Vite proxy forwards `/api` | Field-test scope (§28 P5). Progress and rewards (P6), wallet buttons and the device card list (P7) come later. The consent switch waits until `GET /public/card` returns the current consent state |
| 10 | Not yet built | Drag-to-reorder services (B-14 "sortable"); "Record a visit now?" after registration and the B-08 visit sheet (P6); the location picker on the scanner (P6, visits) | Out of P4/P5 scope or needs P6 |
