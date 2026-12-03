# Phase 4 status (plan §28 P4 — services, staff, attributes, category change)

Updated 2026-12-03 (screens added).

## Done and verified (backend)

| Area | What | Evidence |
| --- | --- | --- |
| Schema | `0007_services_staff`: services, roster, service ↔ staff, typed attribute values, idempotency keys (composite tenant FKs, forced RLS) | Migrator on dev + test DBs |
| Services | List / create / update with price-type rules, informational duration, order, archive, `services_limit` (archived not counted, re-activation checked), `sourceTemplateId`, staff assignment | `services-team.test.ts` |
| Attributes | Rendered and validated from definitions (text, integer, decimal, boolean, enum); unknown keys rejected; required on create and next edit; hidden values read-only, owner-only audited delete | `services-team.test.ts`, `category-change.test.ts` |
| Onboarding services | Template picks + custom services while `pending`; allowance = smallest public `services_limit` | `services-team.test.ts` |
| Roster | CRUD, optional membership link (once), service assignment; not counted as seats | `services-team.test.ts` |
| Members | List, role/status/branch/extra-permission changes, removal; `staff:roles`, re-auth, manager scope, `LAST_OWNER` under L1 | `services-team.test.ts` |
| Invitations | Create (seats, `ALREADY_MEMBER`, manager scope, owner re-auth), list, revoke, resend; public inspect + accept (new account, signed-in, email mismatch, account separation, seat re-check, roster entry, branch scope, re-join) | `services-team.test.ts` |
| Category change | Preview, confirm (IK, re-auth, stale hash, blocking), history; non-destruction verified by row fingerprints; reversal | `category-change.test.ts` (§26.16) |
| Idempotency | §10.5 protocol: claim, replay ok/rejected outcomes, `IDEMPOTENCY_KEY_REUSED` | `category-change.test.ts` |

Totals: **38 contracts + 26 API unit + 3 UI tests, 81 database tests passing**; lint and typecheck clean.

## Acceptance (§28 P4)

- [x] An owner-only business without a roster or durations works.
- [x] The car-wash attribute renders and validates; other categories show none.
- [x] §26.16 tests for services and attributes: preview accuracy, stale preview, non-destruction, hidden and required attributes, reversal, history, permissions, blocking.

## Done: Phase 4 screens (ADR 0008)

| Screen | Route | What |
| --- | --- | --- |
| B-02 step 4 | `/t/:slug/onboarding/services` | Category templates, editable inline (name, price type, price, duration, typed attributes), "Add my own" |
| B-02 step 7 | `/t/:slug/onboarding/team` | Invite app users, add roster people, "Skip — I work alone" |
| B-14 | `/t/:slug/services` | List with price by type, duration, staff and attribute badges, archive; editor; suggestions; hidden previous-category values with delete |
| B-15 | `/t/:slug/team` | App users (invite, role, locations, extra permissions, suspend, remove, pending invitations) and staff roster |
| B-17 | `/t/:slug/settings/category` | Current category, impact preview, confirmation with re-auth and Idempotency-Key, stale-preview reload, history |
| B-01 | `/accept-invitation#token=` | Business, icon and role; join when signed in, create an account, sign in first, or "Sign out and continue" on email mismatch |

Verified: typecheck, lint, production build, and an API smoke run through the Vite proxy for every call these screens make.
Not yet checked by hand in a browser.

## Deferred to later phases

- `SERVICE_IN_ACTIVE_REWARD` and the loyalty section of the category-change preview: P6.
- `wallet.tenant_changed` after a category or profile change: P7.
- Platform-side category change (super admin, TOTP, reason): admin phase.
