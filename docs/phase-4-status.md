# Phase 4 status (plan §28 P4 — services, staff, attributes, category change)

Updated 2026-12-03.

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

## Not done yet: Phase 4 frontend

B-02 steps 4 (services) and 7 (team), B-14 services, B-15 team, B-17 category change, and the accept-invitation screen (B-01).
The APIs above are complete; the screens follow.

## Deferred to later phases

- `SERVICE_IN_ACTIVE_REWARD` and the loyalty section of the category-change preview: P6.
- `wallet.tenant_changed` after a category or profile change: P7.
- Platform-side category change (super admin, TOTP, reason): admin phase.
