# ADR 0004 — Phase 2 identity, sessions and audit

- Status: accepted
- Date: 2026-12-02
- Plan references: §4, §5.5, §9.2, §9.4, §19.3

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Migration numbering | `0002_identity`, `0003_audit`; tenancy/categories becomes `0004` (plan §9 shows audit as 0004) | The migrator forbids out-of-order migrations; Phase 2 needs audit before tenancy exists |
| 2 | Pre-deploy migration edits | Migrations may be amended **only until the first staging deployment**; afterwards they are forward-only | `0001` was amended (see #3) while no environment besides local dev/test had applied it |
| 3 | Append-only guard | `reject_mutation()` exempts DELETE only when `current_user = 'lp_maintenance'` (its SECURITY DEFINER functions or explicit `SET ROLE`). The first version used role *membership*, which let `lp_owner` delete audit rows — found by the audit tests | §9.4 append-only must hold for the owner too |
| 4 | Audit partitions | `create_audit_partitions(int)` is owned by `lp_owner` (SECURITY DEFINER, fixed `search_path`), executable by `lp_app` | Attaching a partition requires owning the parent; plan's "owned by lp_maintenance" is not possible for this function |
| 5 | CSRF token | `csrfToken = HMAC(CSRF_SECRET, "csrf:" + sessionId)`; only its SHA-256 is stored (`sessions.csrf_token_hash`) | Lets `/auth/me` re-issue the token (§4.3) without storing it in clear |
| 6 | Bootstrap super admin | `platform_role_assignments.granted_by` is nullable **only** for the CLI bootstrap (`npm run create-platform-admin -w @lp/api`), which enrolls TOTP directly | admin-api requires MFA, so the first admin cannot enroll through the API |
| 7 | Error code | `SESSION_NOT_FOUND` (404) added for `DELETE /auth/sessions/{id}` | Not in the §19.2 registry; needed for an unknown or foreign session id |
| 8 | Commit-then-reject statuses | `Outcome` rejected statuses include 400/401/423/429 | Failed logins increment counters and lock accounts in the same committed transaction before returning 401/423 (§3.4) |
| 9 | Token links | Email links carry tokens in the URL **fragment** (`/verify-email#token=…`) | Fragments never reach servers or CDN logs (§4.4) |
| 10 | Breached passwords | A starter list ships in `core/auth/breached-passwords.txt` | A large offline list must replace it before launch (tracked in `docs/phase-2-status.md`) |
| 11 | MFA enrollment | `/mfa/setup` returns a fresh secret without storing it; `/mfa/enable` receives the secret plus a valid code, then stores it encrypted (AES-256-GCM) with 10 Argon2id-hashed recovery codes | The users table forbids a stored secret without `mfa_enabled_at` (§9.2 check) |
