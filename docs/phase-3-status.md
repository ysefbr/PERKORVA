# Phase 3 status (plan §28 P3 — categories, tenant configuration, plans and trials)

Updated 2026-12-02.

## Done and verified

| Area | What | Evidence |
| --- | --- | --- |
| Schema | `0004_categories_tenancy` (categories and exclusive-field templates, tenants, memberships, branches, invitations, capability overrides, `tenant_category_history`, `v_member_profiles`, SECURITY DEFINER resolvers owned by `lp_resolver`), `0005_plans_subscriptions` (plans, entitlements, subscriptions, trial grants, platform settings), `0006_seed_categories` (8 categories with fr/ar/en content, service and loyalty templates, car-wash attribute) | Migrator on dev + test DBs |
| Permission registry | `packages/contracts/permissions.ts`: 33 tenant permissions, role bundles, grantable extras, status policies (+ `configure`, `member`, ADR 0005) | `permissions.test.ts` |
| Tenancy middleware | `resolveTenant` (membership-derived tenant; identical 404 for foreign/unknown/archived slugs), `requirePermission`, `requireRole`, `requireStatus`, L1 `lockTenant` (KEY SHARE / UPDATE), L1c `lockLimit` | `tenancy.test.ts` |
| Entitlements | Plan entitlements + unexpired overrides; fail-closed limits; `checkLimit` under the L1c advisory lock | Concurrent creation test (exactly one of two passes at limit − 1) |
| Status machine | `transitionTenant`: §14.2 transitions, timestamps, audit `tenant.status_changed` | Trial test + audit assertion |
| Categories API | `GET /categories` (public, 1 h cache, localized), `GET /categories/{code}/templates` (session) | `tenancy.test.ts`, incl. a category inserted as data (§26.14 item 1) |
| Plans API | `GET /plans` (public; money as `{amountMinor, currency}`) | `tenancy.test.ts` |
| Onboarding API | `POST /onboarding/tenants` (verified email, account separation, ≤ 3 pending, slug checks, owner + default location + audit in one tx), `GET /onboarding/slug-availability`, `GET /t/{slug}/onboarding` (checklist), `POST /t/{slug}/onboarding/start-trial` (one trial per email/phone) | `tenancy.test.ts` |
| Tenant API | `GET /t/{slug}` (tenant, category, capabilities, entitlements, usage, settings, membership), `PATCH /t/{slug}` (profile, E.164 phone, branding gated by `custom_branding` + WCAG contrast, settings V2 merge) | `tenancy.test.ts` |
| Branches API | List / create / update with `branches_limit`, `NAME_TAKEN`, re-open limit check, last-active guard | `tenancy.test.ts` |
| `/auth/me` | Memberships populated through `resolve_memberships_for_user` (empty on the platform surface) | `tenancy.test.ts` |
| RBAC and isolation | Staff can read but gets `403 FORBIDDEN` on profile, branch and onboarding writes; CSRF required; lp_app under tenant A sees no tenant B rows in tenants, branches, subscriptions or memberships | `tenancy.test.ts` |
| Lint guardrail | Category-code rule fires on a planted conditional in core, a module and the web app; allowed in the categories module | `lint-guardrails.test.ts` |
| Web app | B-00 shell (tenant switcher, status banner, sign-out), B-01 sign in (+ TOTP step) / register / verify / forgot / reset, B-02 steps category → business → details → plan → finish, B-13 locations, B-17 profile + branding (contrast check, card preview) + card display + void window; fr/ar/en with en/ar type-checked against fr | Typecheck, lint, production build; live smoke test through the dev proxy |

Totals: **38 contracts + 26 API unit + 3 UI tests, 61 database tests passing**; lint and typecheck clean.
Web initial JS ≈ 183 KB gzip (budget 250 KB); feature screens are lazy chunks of 1–3 KB.

Live smoke test (dev DB, API + Vite proxy): register → login (`__Host-lp_staff` cookie + CSRF) → create a car-wash business →
start a Pro trial → `GET /t/{slug}` (localized category, plan, usage) → `/auth/me` memberships → SPA deep link.

## Acceptance (§28 P3)

- [x] A business can be onboarded in each seeded category. The flow has no category conditionals, and the data-only test category onboards like the seeded ones.
- [x] A category inserted as data appears with its templates (§26.14 item 1).
- [x] The category-code lint rule fails on a planted conditional.
- [x] Template constraint tests and the RBAC checks for P3 routes pass. The full generated role × permission matrix (§26.5) grows with each phase's routes.

## Deferred (with the phase that unblocks them)

- Logo upload (§19.4 uploads): needs object storage. B-17 shows colours only.
- Draft loyalty program created with the tenant: needs the P6 loyalty tables.
- Onboarding steps 4 (services, P4), 6 (loyalty, P6), 7 (team, P4) and the real "activate program" step (P6). The P3 wizard ends with a summary page.
- Category change (preview, re-auth, history): P4 per §28. DEC-26 default (owners may change, with preview) applies.
- `wallet.tenant_changed` enqueue on profile/branding changes: P7.
- Category-specific settings defaults (e.g. `inactiveCustomerDays` 21 for fitness): see ADR 0005 #13.

## Carried over from Phase 2 (unchanged)

- Large breached-password list, Turnstile after 3 failures, real email provider, TOTP replay protection.
