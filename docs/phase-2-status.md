# Phase 2 status (plan §28 P2 — identity, tenancy foundation, RLS)

Updated 2026-12-02.

## Done and verified

| Area | What | Evidence |
| --- | --- | --- |
| Schema | `0002_identity` (users, sessions, auth tokens, platform roles, auth events, rate-limit counters, grants), `0003_audit` (partitioned, append-only, tenant RLS) | Migrator on dev + test DBs |
| Sessions | Opaque 256-bit tokens hashed at rest; `__Host-lp_staff` (api) / `__Host-lp_admin` (admin-api): Secure, HttpOnly, SameSite=Strict, no Domain; idle/absolute lifetimes 7 d/30 d and 30 min/8 h; sliding idle expiry; scope bound to surface | `auth.test.ts` |
| CSRF / Origin / CORS | Exact-Origin guard on every write; derived CSRF token required on session writes; credentialed CORS for one origin per surface | `auth.test.ts` |
| Auth flows | Register (no enumeration), email verification, resend, login, logout, `/auth/me`, re-authentication, forgot/reset password (revokes all sessions), change password, profile update, list/revoke own sessions | `auth.test.ts` (22 tests) |
| Passwords | Argon2id (19 MiB, t=2, p=1), 10–128 chars, breached/common list, email local-part check, timing equalizer for unknown emails | unit + DB tests |
| Lockout | 5 failures → 15 min lock, doubling to 24 h; failures committed before 401 (commit-then-reject); `lockout` auth event | `auth.test.ts` |
| MFA | TOTP (RFC 6238, ±1 step), AES-256-GCM-encrypted secret, 10 single-use recovery codes; disable requires recent re-auth | `auth.test.ts` |
| Rate limits | PostgreSQL fixed windows, hashed keys: login per email/IP, register/forgot per IP, resend per email; `Retry-After` | `auth.test.ts` |
| admin-api | Platform login = password + mandatory TOTP + active platform role (uniform `INVALID_CREDENTIALS`); separate cookie; mounts only `/api/v1/platform/*`; bootstrap CLI for the first super admin | `auth.test.ts`, live smoke test |
| Credential separation | api/worker refuse platform/owner DB URLs; admin-api refuses the app URL | unit tests |
| Audit | `recordAudit` in caller's transaction; RLS isolates tenants; lp_app cannot write other/null-tenant rows; append-only even for the owner; partitions inaccessible to app roles | `audit.test.ts` |

Totals: **51 unit tests + 41 database tests passing**; typecheck and lint clean; live boot of both surfaces verified.

## Moved to Phase 3 (needs tenant tables)

- `resolveTenant`, `requirePermission`, `requireTenantStatus`, `resolve_membership(s)` resolvers, `v_member_profiles`, and populated `memberships` in `/auth/me` — they depend on `tenants` / `tenant_memberships` (migration 0004).
- Account separation (platform users cannot hold memberships, §4.5) — enforced where memberships are created.

## Outstanding before launch (tracked)

- Replace the starter breached-password list with a large offline list.
- Turnstile challenge after 3 failed logins per IP (§4.6) — needs EXT-11 keys.
- Real email provider (DEC-13 / EXT-08); today `EMAIL_MODE=log|capture`.
- TOTP replay protection (reject a code reused within its 30 s window) — small schema addition, recommended for P13 hardening.
