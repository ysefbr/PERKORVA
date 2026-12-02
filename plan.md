# BARBER CLUB — SaaS Technical Development Plan

Prepared 2026-12-02 · Status: planning only, nothing implemented

## 1. Executive summary

BARBER CLUB is a greenfield build: the workspace `barber/` contains no files, so every component in this plan is **proposed**, not existing. Nothing in this document describes implemented functionality.

The recommended shape is a **TypeScript modular monolith** (Node.js 22 LTS + Express 5) on Railway, three Vite + React 19 front-ends on Vercel (tenant dashboard, super-admin console, customer card PWA), and one shared PostgreSQL database with **mandatory `tenant_id`, composite tenant foreign keys and forced Row-Level Security** as the isolation backstop. Background work (wallet updates, emails, expirations, billing) runs in a separate Railway worker process on **pg-boss**, a Postgres-backed queue, so no Redis is needed in v1.

Core decisions:

- **Tenant identity comes from the server session and membership**, set per transaction with `set_config('app.tenant_id', …, true)`; client-supplied tenant ids are never trusted.
- **Two separate customer secrets**: a private *card link token* (opens the customer's card) and a *QR scan token* (only resolvable by authenticated staff of that tenant). Both are 256-bit random values stored as HMAC-SHA256 hashes.
- **Loyalty engine** = immutable program versions, one active `loyalty_cycle` per customer, exactly one reward per completed cycle, all writes in one transaction under a customer row lock plus idempotency keys.
- **Wallets** sit behind one `WalletProvider` interface. The loyalty engine emits a job; Apple (PassKit web service + APNs) and Google (Loyalty Class/Object REST API) adapters consume it asynchronously.
- **Billing is provider-independent** and built for Tunisia: TND stored in millimes (3 decimals), manual payments first, a local gateway (Konnect, Flouci or ClicToPay — decision pending) second, activation only from verified server-side payment confirmation.

The roadmap has 11 phases. The critical path runs foundation → tenancy/auth → customers/QR → loyalty engine → dashboard/PWA; wallets, billing and admin can proceed in parallel once the loyalty engine's event contract is fixed. Apple Wallet and Google Wallet both depend on external approvals (Apple Developer Program, Google Wallet issuer publishing access) that must be started in Phase 1 because they gate production launch, and **Google Wallet availability in Tunisia must be verified** before committing to it as a launch feature.

## 2. Existing repository analysis

The repository is empty: there is no code, configuration, schema or deployment setup to analyze. Inspection on 2026-12-02 of `c:\Users\youse\OneDrive\Desktop\barber` (recursive, including hidden files) returned zero files and zero subdirectories; the folder is not a git repository and was created the same day.

| Area | Item requested | Finding | Evidence |
| --- | --- | --- | --- |
| Frontend | Framework, build, routing, UI kit, styling, state, API layer, auth, dashboard, PWA, QR | None exist | No `package.json`, `vite.config.*`, `src/` |
| Backend | Runtime, folders, routes, controllers/services/repos, auth, middleware, validation, errors, integrations, jobs, webhooks | None exist | No server entry point or dependency manifest |
| Database | Engine, tables, FKs, migrations, indexes, tenant fields, transactions, pooling, access patterns | None exist | No `migrations/`, `schema.sql`, ORM config or connection string |
| Infrastructure | Deployment config, env vars, external services, storage, logging, CI/CD, tests | None exist | No `vercel.json`, `railway.json`/`railway.toml`, `Dockerfile`, `.env*`, `.github/` |
| Code quality | Conventions, duplication, N+1, missing indexes, vulnerabilities, debt | Not applicable | No code |

Consequences for this plan:

- The stack in the brief (Node.js + Express, React 19 + Vite, PostgreSQL, Vercel + Railway) is **adopted as the target**, not verified as existing. There is nothing to migrate and no compatibility constraint.
- "Reuse existing infrastructure" reduces to reusing **platform primitives**: PostgreSQL for the job queue (pg-boss), sessions, idempotency and audit; Node's built-in `crypto` and `http2` for tokens and APNs; Railway and Vercel built-ins for deploys and TLS.
- Every convention (folder layout, error format, validation, testing) is defined here for the first time, so Phase 1 must commit them as written standards before feature work begins.

**Verification step (blocking, 5 minutes):** confirm no BARBER CLUB code exists elsewhere — another folder, a GitHub repository, an earlier prototype, or a Railway/Vercel project already created. If one exists, re-run this analysis against it before Phase 1; sections 3–4 would then change, the rest of the plan largely would not.

## 3. Current architecture assessment

There is no current architecture, so the gap to the target is the whole system; the real decisions are the technology choices the brief leaves open. Each choice below favours fewer moving parts and Postgres-native features over extra services.

| Concern | Brief says | Recommendation | Why | Rejected alternative |
| --- | --- | --- | --- | --- |
| Language | Node.js | TypeScript (strict) on Node.js 22 LTS, both API and web | Shared types for API contracts; catches tenant-id mistakes at compile time | Plain JavaScript |
| HTTP framework | Express | Express 5 (native async error propagation) | Matches brief; v5 removes the need for async wrappers | Fastify, NestJS |
| DB access | PostgreSQL | `pg` driver + Kysely query builder; SQL migrations via Kysely migrator | Explicit SQL, transaction-scoped `set_config` for RLS is trivial, no ORM hidden queries | Prisma (RLS + per-transaction settings are awkward), TypeORM |
| Validation | — | Zod schemas shared in `packages/contracts` | One schema validates API input and types the frontend client | Joi, class-validator |
| Jobs/queue | — | pg-boss on the same PostgreSQL | Retries, dead-letter, cron, transactional enqueue; no Redis to run | BullMQ + Redis |
| Sessions | — | Opaque server sessions in Postgres, HttpOnly cookie | Revocable instantly (suspensions, role changes); no token theft via XSS | JWT in localStorage |
| Password hashing | — | Argon2id (`@node-rs/argon2`) | Current OWASP recommendation | bcrypt |
| Frontend data | React 19 + Vite | TanStack Query + React Router 7 (library mode); Tailwind CSS 4 + Radix primitives | Server state caching without a global store; accessible primitives | Redux, MUI |
| QR | — | `qrcode` (render), `@zxing/browser` or native `BarcodeDetector` (scan) | Mature libraries; no custom QR encoding | Hand-written encoder |
| Apple Wallet | PassKit | `passkit-generator` for .pkpass signing; Node `http2` for APNs | Well-maintained; APNs needs no extra dependency | Hand-rolled PKCS#7 signing |
| Google Wallet | Wallet API | `google-auth-library` + REST calls | Official auth; API surface is small | Full `googleapis` package |
| Observability | — | `pino` structured logs, Sentry (API + web), Railway metrics | Low cost, enough for v1 | Self-hosted ELK |

Open points this assessment cannot settle from the repository: production domain names, the payment provider, email/SMS providers, and whether Google Wallet works for Tunisian users (section 30).

## 4. Recommended architecture

Build one modular monolith deployed as two Railway processes from the same image — `api` (HTTP) and `worker` (jobs) — plus three static front-ends on Vercel. Microservices are not justified: one team, one database, and the hard problems (tenant isolation, loyalty consistency) are easier inside one transaction boundary.

```mermaid
flowchart TB
  subgraph CLIENTS["Clients"]
    WEB["Tenant dashboard<br/>app.DOMAIN · Vercel"]
    ADM["Admin console<br/>admin.DOMAIN · Vercel"]
    CARD["Customer card PWA<br/>card.DOMAIN · Vercel"]
    WAL["Wallet apps<br/>Apple + Google passes"]
  end
  API["API · Express 5 on Railway<br/>Sessions, RBAC, tenant context per request<br/>Loyalty transactions, QR resolve<br/>PassKit web service, payment webhooks"]
  WRK["Worker · pg-boss on Railway<br/>Wallet updates for Apple and Google<br/>Emails, reward expiry, renewals<br/>Retries and dead-letter queue"]
  DB[("PostgreSQL 17+<br/>Shared tables, tenant_id on every row<br/>Forced RLS and composite tenant FKs<br/>pg-boss job queue in the same database")]
  subgraph EXT["External services"]
    APNS["APNs pass push"]
    GW["Google Wallet API"]
    PAY["Payment gateway"]
    MAIL["Email provider"]
  end
  WEB & ADM & CARD & WAL -->|"HTTPS /api/v1"| API
  API -->|withTenantTx| DB
  WRK -->|jobs| DB
  WRK -->|async calls| APNS & GW & MAIL
  API -->|"checkout, save links"| PAY & GW
```

*One API and one worker share a single RLS-protected database.*

All clients reach only the API; slow or failure-prone provider calls (APNs, Google, email) run in the worker from jobs stored in the same PostgreSQL database. The API also calls the payment gateway and Google synchronously for checkout and save links.

**Monorepo layout (npm workspaces, no extra build tool):**

```text
barber-club/
  apps/
    api/          Express 5 API + worker entry points
    web/          Tenant dashboard (app.DOMAIN)
    admin/        Super-admin console (admin.DOMAIN)
    card/         Customer card PWA (card.DOMAIN)
  packages/
    contracts/    Zod schemas, API types, permission keys, error codes
    ui/           Shared React components, Tailwind preset, tokens
    api-client/   Typed fetch wrapper used by all three apps
  docs/           ADRs, runbooks, this plan
  .github/workflows/
```

**Runtime topology:**

| Component | Host | Domain (placeholder) | Notes |
| --- | --- | --- | --- |
| Tenant dashboard | Vercel | `app.DOMAIN` | SPA; session cookie on `.DOMAIN` is same-site with the API |
| Super-admin console | Vercel | `admin.DOMAIN` | Separate build and session scope; optional IP allow-list |
| Customer card PWA | Vercel | `card.DOMAIN` | Small bundle, no staff code shipped |
| API | Railway service | `api.DOMAIN` | Stateless; horizontal scale |
| Worker | Railway service | none (no public port) | pg-boss consumers + cron schedules |
| PostgreSQL 17+ | Railway Postgres (or managed alternative, see §26) | private network | RLS, pg-boss schema, backups |
| Object storage | S3-compatible (Cloudflare R2 or Railway volume) | `assets.DOMAIN` | Tenant logos, pass images |

**Module boundaries inside the monolith.** Each domain module owns its routes, service, repository and SQL tables. Modules call each other only through exported service functions, never another module's repository. Cross-module side effects (wallet updates, notifications) go through jobs, not direct calls. The loyalty module imports nothing from `wallet` or `notifications`.

## 5. Multi-tenant architecture

Use a shared database with shared tables, a mandatory `tenant_id` on every tenant-owned row, and three independent layers of defence: application authorization, tenant-aware repositories, and forced PostgreSQL RLS. A bug in any one layer must not leak data on its own.

**Model evaluation**

| Option | Verdict | Reason |
| --- | --- | --- |
| Database per tenant | Rejected | Hundreds of small barbershops; migrations and pooling multiply; platform analytics become hard |
| Schema per tenant | Rejected | Same migration fan-out; Postgres catalog bloat at scale |
| Shared tables + `tenant_id` + RLS | **Chosen** | One migration path, cheap tenants, RLS gives database-level enforcement |

**Layer 1 — tenant context resolution (API).**

1. `authenticate` middleware loads the session from the `sessions` table by the cookie's opaque id (hash lookup), rejecting expired/revoked sessions.
2. Tenant-scoped routes live under `/api/v1/t/:tenantSlug/...` (slug is a routing hint only). `resolveTenant` looks up the user's **active membership** for that slug. No membership → `404` (not 403, to avoid confirming the tenant exists).
3. The resolved `{tenantId, membershipId, role, permissions, tenantStatus}` is stored on `req.ctx`. Request bodies are never read for `tenant_id`; Zod schemas for tenant routes reject a `tenantId` field outright.
4. `requirePermission('visits:create')` checks the permission set; `requireTenantStatus(...)` enforces the status matrix (§18).

**Layer 2 — tenant-aware data access.** All tenant queries go through `withTenantTx(ctx, fn)`:

```ts
async function withTenantTx<T>(ctx: TenantCtx, fn: (tx: Tx) => Promise<T>) {
  return db.transaction().execute(async (tx) => {
    await sql`select set_config('app.tenant_id', ${ctx.tenantId}, true),
                     set_config('app.user_id',   ${ctx.userId},   true)`.execute(tx);
    return fn(tx);
  });
}
```

The third argument `true` makes the setting **transaction-local**: it is discarded at `COMMIT`/`ROLLBACK`, so a pooled connection can never carry tenant A's context into tenant B's request. Repositories additionally include `where tenant_id = :tenantId` explicitly — RLS is the backstop, not the only filter (it also keeps query plans index-friendly). Session-level `SET` (without `LOCAL`) is banned by a lint rule.

**Layer 3 — PostgreSQL enforcement.**

- **Database roles:** `bc_owner` owns tables and runs migrations; `bc_app` (API and worker) has DML only, is **not** the table owner and has no `BYPASSRLS`; `bc_platform` has `BYPASSRLS` and is used only by the platform-admin module through a separate pool (§21).
- Every tenant table has `ENABLE` **and** `FORCE ROW LEVEL SECURITY` and a policy `USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (same)`. If the setting is missing, `current_setting(..., true)` returns NULL and the query sees **zero rows** — fail closed.
- **Composite foreign keys:** every tenant table declares `UNIQUE (tenant_id, id)`; children reference `(tenant_id, parent_id)`. A visit can then never point at another tenant's customer, even via a buggy insert.

**Public (unauthenticated) entry points** — customer card links, the Apple PassKit web service, payment webhooks — have no session. They resolve tenant identity from the presented secret through narrow `SECURITY DEFINER` SQL functions (e.g. `resolve_card_token(hash) returns (tenant_id, customer_id)`), owned by `bc_owner`, with a fixed `search_path`. The API then opens a normal `withTenantTx` with the returned tenant id. No public endpoint ever accepts a tenant id as input.

**Background jobs.** Every job payload carries `tenantId`; the job runner wraps the handler in `withTenantTx({tenantId, userId: 'system:worker'})`. Cross-tenant scheduled jobs (reward expiry sweep, subscription renewals) first list tenant ids through a `SECURITY DEFINER` function, then fan out one job per tenant.

**Caching.** No shared cache in v1. If added later (e.g. Redis for rate limits or entitlements), keys must be prefixed `t:{tenantId}:` and built by one helper; never cache across tenants by customer id alone.

**Super Admin access.** Platform endpoints use the `bc_platform` pool and require a platform role, MFA-verified session and an `X-Access-Reason` for any tenant-data read; every call writes an `audit_logs` row with `actor_type='platform'` and the tenant id touched (§21).

**Isolation tests (merge-blocking in CI):** seed tenants A and B; for every tenant-scoped route, call it as A's owner with B's resource ids and assert `404`; run raw SQL as `bc_app` with tenant A's context and assert zero rows from B for every RLS table; assert a query with no context returns zero rows; and a catalog test fails if any table with a `tenant_id` column lacks `relforcerowsecurity`.

## 6. Role and permission matrix

Permissions are fine-grained string keys (e.g. `visits:void`) checked in middleware; roles are fixed bundles of keys defined in code (`packages/contracts/permissions.ts`), so a new role or a per-tenant override can be added later without touching route handlers. Platform roles and tenant roles never mix: a platform admin has no tenant membership and a tenant owner has no platform role.

**Roles**

| Role | Scope | Who | Authentication |
| --- | --- | --- | --- |
| `super_admin` | Platform | BARBER CLUB founders/ops (2–3 people) | Password + mandatory TOTP, admin origin only |
| `support` | Platform | Support staff | Password + mandatory TOTP |
| `billing_admin` | Platform | Finance/accounting | Password + mandatory TOTP |
| `owner` | Tenant | Barbershop owner (1+ per tenant, at least 1 always) | Password; TOTP optional, recommended |
| `manager` | Tenant | Shop manager | Password |
| `barber` | Tenant | Employee at the chair | Password |
| Customer | Single customer card | Card-link bearer | Possession of the card link token (no account) |

**Tenant permission matrix** (✓ allowed, — denied, *branch* = limited to branches assigned to the member)

| Feature / permission key | Owner | Manager | Barber |
| --- | --- | --- | --- |
| View dashboard KPIs `analytics:read` | ✓ | ✓ | — (own daily count only) |
| Search/view customers `customers:read` | ✓ | ✓ | ✓ |
| Register customer `customers:create` | ✓ | ✓ | ✓ |
| Edit customer `customers:update` | ✓ | ✓ | ✓ (name/phone typo fixes, audited) |
| Deactivate customer `customers:deactivate` | ✓ | ✓ | — |
| Export customers `customers:export` | ✓ | — | — |
| Regenerate QR / card link `customers:rotate_credentials` | ✓ | ✓ | ✓ (at the counter, audited) |
| Scan QR / resolve customer `qr:resolve` | ✓ | ✓ | ✓ |
| Record visit `visits:create` | ✓ | ✓ | ✓ *branch* |
| View visit history `visits:read` | ✓ | ✓ | ✓ |
| Void visit `visits:void` | ✓ | ✓ | — (own visit within 15 min, configurable) |
| Redeem reward `rewards:redeem` | ✓ | ✓ | ✓ |
| Cancel reward `rewards:cancel` | ✓ | ✓ | — |
| Configure loyalty program `loyalty:manage` | ✓ | — (grantable) | — |
| Manage services `services:manage` | ✓ | ✓ | — |
| Manage branches `branches:manage` | ✓ | — | — |
| Edit business info/branding `tenant:update` | ✓ | — | — |
| Invite/remove staff `staff:manage` | ✓ | ✓ (barbers only) | — |
| Change staff roles `staff:roles` | ✓ | — | — |
| View audit log `audit:read` | ✓ | ✓ | — |
| View subscription/invoices `billing:read` | ✓ | — | — |
| Change plan, pay, cancel `billing:manage` | ✓ | — | — |
| Delete/archive tenant `tenant:delete` | ✓ (with re-auth) | — | — |

**Platform permission matrix**

| Feature / permission key | Super Admin | Support | Billing Admin |
| --- | --- | --- | --- |
| Platform overview and analytics `platform:analytics` | ✓ | ✓ (no revenue) | ✓ |
| List/search tenants `platform:tenants:read` | ✓ | ✓ | ✓ |
| View tenant operational data (customers, visits) `platform:tenant_data:read` | ✓ (reason required) | ✓ (reason required) | — |
| Suspend/reactivate tenant `platform:tenants:status` | ✓ | — | ✓ (billing-driven only) |
| Archive/purge tenant `platform:tenants:purge` | ✓ (two-person approval) | — | — |
| Manage plans and entitlements `platform:plans` | ✓ | — | — |
| Manage subscriptions, record manual payments, refunds `platform:billing` | ✓ | — | ✓ |
| Resend owner invite / reset owner MFA `platform:support_actions` | ✓ | ✓ | — |
| Manage platform users `platform:users` | ✓ | — | — |
| Read audit logs `platform:audit` | ✓ | ✓ (own tenant tickets) | ✓ (billing events) |
| Platform config, wallet certificates `platform:config` | ✓ | — | — |

**Rules enforced by tests:** a barber calling `PATCH /loyalty/program` gets `403`; a manager cannot promote anyone to owner or manager; the last owner cannot be removed or demoted; no platform role can write tenant loyalty data (visits, rewards) — support fixes go through the tenant owner, so audit trails stay tenant-attributable. Impersonation ("log in as tenant") is deliberately **not** in v1.

## 7. Complete database design

The schema has 35 application tables in seven categories (identity, global platform, tenant-owned, billing, wallet, notifications, audit) plus the pg-boss schema it manages itself. Conventions: UUID primary keys (`uuidv7()` on PostgreSQL 18, otherwise application-generated UUIDv7 for index locality), `timestamptz` everywhere in UTC, money as `bigint` minor units (TND millimes), `citext` for emails, soft status columns instead of deletes for business records, and `created_at`/`updated_at` on every table.

| Table | Category | RLS | Why it exists |
| --- | --- | --- | --- |
| `users` | Identity | — | One login identity per email for tenant staff and platform staff; password hash, MFA secret (encrypted), email verification |
| `sessions` | Identity | — | Opaque, revocable server sessions; `scope` = `tenant_app` or `platform` |
| `auth_tokens` | Identity | — | Hashed single-use tokens: email verification, password reset, invitation acceptance |
| `platform_role_assignments` | Identity / platform | — | Grants `super_admin`/`support`/`billing_admin`; separate from tenant memberships |
| `tenants` | Tenant root | ✓ (`id`) | The barbershop: name, slug, status, branding, locale, timezone, trial dates |
| `tenant_memberships` | Tenant-owned | ✓ | User ↔ tenant with role and status; the source of tenant authorization |
| `membership_branches` | Tenant-owned | ✓ | Restricts a barber to specific branches |
| `invitations` | Tenant-owned | ✓ | Pending staff invites (email, role, token hash, expiry) |
| `branches` | Tenant-owned | ✓ | Physical locations; visits attach to a branch |
| `services` | Tenant-owned | ✓ | Haircut, beard, etc.; price for display, loyalty eligibility is per program version |
| `customers` | Tenant-owned | ✓ | Tenant-specific customer profile; phone unique per tenant; consent flags |
| `customer_credentials` | Tenant-owned | ✓ | Hashed card-link and QR tokens with status, so rotation revokes old ones |
| `loyalty_programs` | Tenant-owned | ✓ | The tenant's program; points to its current version |
| `loyalty_program_versions` | Tenant-owned | ✓ | Immutable rule snapshot (threshold, reward, validity, cooldown) |
| `loyalty_program_version_services` | Tenant-owned | ✓ | Eligible services (and credit weight) per version |
| `loyalty_cycles` | Tenant-owned | ✓ | One run toward a reward; pinned to a program version |
| `visits` | Tenant-owned | ✓ | Confirmed visit, assigned to exactly one cycle; voidable, never deleted |
| `visit_services` | Tenant-owned | ✓ | Services performed in a visit (drives eligibility and analytics) |
| `rewards` | Tenant-owned | ✓ | Exactly one per completed cycle; state machine available → redeemed/expired/cancelled |
| `idempotency_keys` | Tenant-owned | ✓ | Stores request hash and response for mutating endpoints, 48 h |
| `wallet_provider_objects` | Wallet, tenant-owned | ✓ | Per-tenant provider resources, e.g. the Google Loyalty Class |
| `wallet_passes` | Wallet, tenant-owned | ✓ | One per customer per provider: serial/object id, auth token hash, content version |
| `wallet_devices` | Wallet, global | — (API-only access) | Apple devices (device library id, push token); a device can hold passes of many tenants |
| `wallet_registrations` | Wallet, tenant-owned | ✓ | Device ↔ pass link used to decide whom to push |
| `wallet_update_logs` | Wallet, tenant-owned | ✓ | Each provider update attempt, outcome and error, for support and retries |
| `plans` | Billing, global | — | Sellable plans and prices (monthly/annual, currency) |
| `plan_entitlements` | Billing, global | — | Database-driven limits and feature flags per plan |
| `subscriptions` | Billing, tenant-owned | ✓ | Tenant's plan, billing period, status, overrides |
| `invoices` | Billing, tenant-owned | ✓ | Legal invoice header with sequential number and totals |
| `invoice_lines` | Billing, tenant-owned | ✓ | Invoice line items (plan, period, tax) |
| `payments` | Billing, tenant-owned | ✓ | Payment attempts, manual or provider, with status |
| `payment_events` | Billing, global | — | Raw, deduplicated provider webhooks/notifications before tenant resolution |
| `usage_records` | Billing, tenant-owned | ✓ | Daily snapshots of metered counts (customers, staff, branches) for limits and analytics |
| `notifications` | Tenant-owned | ✓ | Outbound message log (channel, template, status) with consent check result |
| `audit_logs` | Audit | ✓ (+ platform pool) | Append-only record of security- and money-relevant actions |

`tenant_id` is nullable only in `audit_logs` (platform-only events). Tables deliberately **not** added: a global "person" table linking customers across shops (out of scope for v1, privacy risk), per-tenant role tables (fixed roles suffice), and an analytics warehouse (§17).

**Data retention**

| Data | Retention | Mechanism |
| --- | --- | --- |
| Active tenant data | Life of subscription | — |
| Cancelled tenant | Read-only 30 days, then `archived`; data kept 90 days after archive, then purged | Nightly job; export offered before purge |
| Deactivated customer | Kept for history; anonymized on owner request or after 24 months inactive (configurable) | Anonymize name/phone, keep visit counts |
| Sessions | 30 days idle, 90 days absolute | Nightly delete |
| `auth_tokens`, `idempotency_keys` | 48 h after expiry | Nightly delete |
| `wallet_update_logs` | 90 days | Nightly delete |
| `audit_logs` | 2 years (tenant), 5 years (platform/billing) | Monthly partition drop |
| Invoices, payments | 10 years (Tunisian accounting retention to confirm, §30) | Never purged with the tenant; tenant name kept on invoice |
| Backups | 7 daily + 4 weekly + 12 monthly | Provider + offsite dump (§26) |

## 8. Mermaid ER diagram

The diagram shows keys and relationships only; full columns are in §9. Every tenant-owned relationship below is enforced by a composite `(tenant_id, …)` foreign key.

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o{ auth_tokens : has
    users ||--o{ platform_role_assignments : granted
    users ||--o{ tenant_memberships : joins

    tenants ||--o{ tenant_memberships : has
    tenants ||--o{ invitations : sends
    tenants ||--o{ branches : operates
    tenants ||--o{ services : offers
    tenants ||--o{ customers : serves
    tenants ||--|| loyalty_programs : runs
    tenants ||--o{ subscriptions : pays
    tenants ||--o{ audit_logs : records
    tenant_memberships ||--o{ membership_branches : limited_to
    branches ||--o{ membership_branches : assigned

    loyalty_programs ||--o{ loyalty_program_versions : versions
    loyalty_program_versions ||--o{ loyalty_program_version_services : eligible
    services ||--o{ loyalty_program_version_services : counted_in

    customers ||--o{ customer_credentials : holds
    customers ||--o{ loyalty_cycles : progresses
    loyalty_program_versions ||--o{ loyalty_cycles : governs
    loyalty_cycles ||--o{ visits : contains
    customers ||--o{ visits : makes
    branches ||--o{ visits : at
    tenant_memberships ||--o{ visits : recorded_by
    visits ||--o{ visit_services : includes
    services ||--o{ visit_services : performed
    loyalty_cycles ||--o| rewards : yields
    tenant_memberships ||--o{ rewards : redeemed_by

    tenants ||--o{ wallet_provider_objects : owns
    customers ||--o{ wallet_passes : has
    wallet_passes ||--o{ wallet_registrations : registered
    wallet_devices ||--o{ wallet_registrations : holds
    wallet_passes ||--o{ wallet_update_logs : logs

    plans ||--o{ plan_entitlements : grants
    plans ||--o{ subscriptions : selected
    subscriptions ||--o{ invoices : bills
    invoices ||--o{ invoice_lines : lists
    invoices ||--o{ payments : settled_by
    payment_events }o--o| payments : confirms
    tenants ||--o{ usage_records : measured
    customers ||--o{ notifications : receives

    tenants {
        uuid id PK
        citext slug UK
        text status
    }
    customers {
        uuid id PK
        uuid tenant_id FK
        text phone_e164
        text status
    }
    loyalty_cycles {
        uuid id PK
        uuid tenant_id FK
        uuid customer_id FK
        uuid program_version_id FK
        int required_credits
        int earned_credits
        text status
    }
    visits {
        uuid id PK
        uuid tenant_id FK
        uuid cycle_id FK
        uuid customer_id FK
        int credits
        text status
    }
    rewards {
        uuid id PK
        uuid tenant_id FK
        uuid cycle_id FK "unique"
        text status
        timestamptz expires_at
    }
    wallet_passes {
        uuid id PK
        uuid tenant_id FK
        uuid customer_id FK
        text provider
        text serial_number UK
    }
```

**Category key:** identity = `users`, `sessions`, `auth_tokens`, `platform_role_assignments` · global platform = `plans`, `plan_entitlements`, `payment_events`, `wallet_devices` · billing = `subscriptions`, `invoices`, `invoice_lines`, `payments`, `usage_records` (+ global plan tables) · wallet = `wallet_*` · audit = `audit_logs` · everything else is tenant-owned.

## 9. SQL schema, constraints, RLS and migrations

The DDL below is the proposed target for the core tables; it is a specification, not a migration to run as-is. Omitted for brevity on every table: `created_at timestamptz not null default now()` and `updated_at` (maintained by one shared trigger).

**Roles and extensions**

```sql
-- Created by infrastructure (not by app migrations):
--   bc_owner     LOGIN, owns all objects, runs migrations
--   bc_app       LOGIN, DML only, subject to RLS (API + worker)
--   bc_platform  LOGIN, BYPASSRLS, used only by the platform-admin pool
--   bc_resolver  NOLOGIN, BYPASSRLS, owns SECURITY DEFINER lookup functions,
--                SELECT on customer_credentials, customers, tenants,
--                tenant_memberships, wallet_passes only
create extension if not exists citext;
create extension if not exists pg_trgm;    -- fuzzy name search
create extension if not exists btree_gin;  -- (tenant_id, name) in one GIN index
```

**Identity**

```sql
create table users (
  id                  uuid primary key,
  email               citext not null unique,
  email_verified_at   timestamptz,
  password_hash       text not null,                 -- argon2id encoded string
  full_name           text not null check (length(full_name) between 1 and 120),
  mfa_totp_secret_enc bytea,                         -- AES-256-GCM, key from env
  mfa_enabled_at      timestamptz,
  status              text not null default 'active' check (status in ('active','locked','disabled')),
  failed_login_count  int  not null default 0,
  locked_until        timestamptz
);

create table sessions (
  id              uuid primary key,
  token_hash      bytea not null unique,             -- sha256(cookie value)
  user_id         uuid  not null references users(id) on delete cascade,
  scope           text  not null check (scope in ('tenant_app','platform')),
  mfa_verified_at timestamptz,
  ip inet, user_agent text,
  last_seen_at    timestamptz not null default now(),
  expires_at      timestamptz not null,
  revoked_at      timestamptz
);
create index sessions_user_active on sessions (user_id) where revoked_at is null;

create table auth_tokens (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('email_verify','password_reset')),
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create table platform_role_assignments (
  user_id    uuid not null references users(id),
  role       text not null check (role in ('super_admin','support','billing_admin')),
  granted_by uuid not null references users(id),
  revoked_at timestamptz,
  primary key (user_id, role)
);
```

**Tenancy**

```sql
create table tenants (
  id                uuid primary key,
  slug              citext not null unique check (slug ~ '^[a-z0-9](-?[a-z0-9]){2,39}$'),
  name              text not null check (length(name) between 2 and 80),
  status            text not null default 'pending'
                    check (status in ('pending','trial','active','past_due','suspended','cancelled','archived')),
  status_changed_at timestamptz not null default now(),
  trial_ends_at     timestamptz,
  grace_ends_at     timestamptz,
  country_code      char(2) not null default 'TN',
  timezone          text not null default 'Africa/Tunis',
  locale            text not null default 'fr' check (locale in ('fr','ar','en')),
  phone_e164        text,
  address           jsonb,
  branding          jsonb not null default '{}',     -- {logoAssetKey, primaryColor, ...}; Zod-validated
  onboarding_step   text,
  created_by        uuid not null references users(id)
);

create table tenant_memberships (
  id           uuid primary key,
  tenant_id    uuid not null references tenants(id),
  user_id      uuid not null references users(id),
  role         text not null check (role in ('owner','manager','barber')),
  status       text not null default 'active' check (status in ('active','suspended','removed')),
  display_name text,
  unique (tenant_id, id),
  unique (tenant_id, user_id)
);

create table branches (
  id        uuid primary key,
  tenant_id uuid not null references tenants(id),
  name      text not null,
  address   jsonb,
  status    text not null default 'active' check (status in ('active','closed')),
  unique (tenant_id, id),
  unique (tenant_id, name)
);

create table services (
  id          uuid primary key,
  tenant_id   uuid not null references tenants(id),
  name        text not null,
  price_minor bigint check (price_minor >= 0),      -- display only
  status      text not null default 'active' check (status in ('active','archived')),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
```

**Customers and credentials**

```sql
create table customers (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  full_name                text not null check (length(full_name) between 1 and 120),
  phone_e164               text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  email                    citext,
  status                   text not null default 'active'
                           check (status in ('active','deactivated','anonymized')),
  source                   text not null check (source in ('staff','self_signup','import')),
  home_branch_id           uuid,
  marketing_consent_at     timestamptz,
  marketing_channels       text[] not null default '{}',
  last_visit_at            timestamptz,               -- denormalized, updated in visit tx
  created_by_membership_id uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, home_branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id)
);
-- same phone may exist in other tenants, never twice in one tenant
create unique index customers_phone_uq on customers (tenant_id, phone_e164)
  where phone_e164 is not null and status <> 'anonymized';
create index customers_name_search on customers using gin (tenant_id, full_name gin_trgm_ops);
create index customers_recent      on customers (tenant_id, created_at desc);
create index customers_inactive    on customers (tenant_id, last_visit_at);

create table customer_credentials (
  id                       uuid primary key,
  tenant_id                uuid not null,
  customer_id              uuid not null,
  kind                     text not null check (kind in ('card_link','qr')),
  token_hash               bytea not null unique,     -- HMAC-SHA256(TOKEN_PEPPER, token)
  token_hint               text not null,             -- last 4 chars, for support
  key_version              smallint not null default 1, -- derivation/pepper key version (see §14)
  status                   text not null default 'active' check (status in ('active','revoked')),
  created_by_membership_id uuid,
  revoked_at timestamptz, revoked_reason text, last_used_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id)
);
create unique index credentials_one_active on customer_credentials (tenant_id, customer_id, kind)
  where status = 'active';
```

**Loyalty**

```sql
create table loyalty_programs (
  id                 uuid primary key,
  tenant_id          uuid not null unique references tenants(id),  -- one program per tenant (v1)
  status             text not null default 'draft' check (status in ('draft','active','paused')),
  current_version_id uuid,
  unique (tenant_id, id)
);

create table loyalty_program_versions (           -- immutable: trigger rejects UPDATE/DELETE
  id                         uuid primary key,
  tenant_id                  uuid not null,
  program_id                 uuid not null,
  version_no                 int  not null,
  required_credits           int  not null check (required_credits between 1 and 100),
  reward_name                text not null check (length(reward_name) between 1 and 80),
  reward_description         text,
  reward_validity_days       int  check (reward_validity_days between 1 and 730),  -- null = never expires
  min_minutes_between_visits int  not null default 240 check (min_minutes_between_visits >= 0),
  all_services_eligible      boolean not null default false,
  created_by_membership_id   uuid not null,
  unique (tenant_id, id),
  unique (program_id, version_no),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id)
);
alter table loyalty_programs add foreign key (tenant_id, current_version_id)
  references loyalty_program_versions (tenant_id, id) deferrable initially deferred;

create table loyalty_program_version_services (
  tenant_id          uuid not null,
  program_version_id uuid not null,
  service_id         uuid not null,
  credits            int  not null default 1 check (credits = 1),  -- weights >1 reserved for later
  primary key (program_version_id, service_id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);

create table loyalty_cycles (
  id                 uuid primary key,
  tenant_id          uuid not null,
  customer_id        uuid not null,
  program_version_id uuid not null,
  sequence_no        int  not null,
  required_credits   int  not null check (required_credits > 0),  -- snapshot of version
  earned_credits     int  not null default 0 check (earned_credits >= 0),
  status             text not null default 'active' check (status in ('active','completed','superseded')),
  started_at         timestamptz not null default now(),
  completed_at       timestamptz,
  superseded_at      timestamptz,
  check ((status = 'completed') = (completed_at is not null)),
  check (status <> 'completed' or earned_credits >= required_credits),
  check (status <> 'active' or earned_credits < required_credits),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id)
);
create unique index cycles_one_active on loyalty_cycles (tenant_id, customer_id) where status = 'active';
create unique index cycles_seq on loyalty_cycles (tenant_id, customer_id, sequence_no)
  where status <> 'superseded';

create table visits (
  id                        uuid primary key,
  tenant_id                 uuid not null,
  customer_id               uuid not null,
  cycle_id                  uuid,                  -- null when no eligible service / program paused
  branch_id                 uuid not null,
  recorded_by_membership_id uuid not null,
  credits                   int  not null check (credits in (0,1)),
  source                    text not null check (source in ('qr_scan','manual_search')),
  occurred_at               timestamptz not null default now(),
  status                    text not null default 'confirmed' check (status in ('confirmed','voided')),
  voided_at timestamptz, voided_by_membership_id uuid, void_reason text,
  check ((status = 'voided') = (voided_at is not null)),
  check (status <> 'voided' or length(void_reason) >= 3),
  check (cycle_id is not null or credits = 0),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, recorded_by_membership_id) references tenant_memberships (tenant_id, id)
);
create index visits_customer on visits (tenant_id, customer_id, occurred_at desc);
create index visits_timeline on visits (tenant_id, occurred_at desc);
create index visits_cycle    on visits (tenant_id, cycle_id) where status = 'confirmed';
create index visits_staff    on visits (tenant_id, recorded_by_membership_id, occurred_at desc);

create table visit_services (
  tenant_id uuid not null, visit_id uuid not null, service_id uuid not null,
  primary key (visit_id, service_id),
  foreign key (tenant_id, visit_id) references visits (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);

create table rewards (
  id                        uuid primary key,
  tenant_id                 uuid not null,
  customer_id               uuid not null,
  cycle_id                  uuid not null unique,  -- exactly one reward per cycle
  program_version_id        uuid not null,
  name                      text not null,         -- snapshot
  description               text,
  status                    text not null default 'available'
                            check (status in ('available','redeemed','expired','cancelled')),
  issued_at                 timestamptz not null default now(),
  expires_at                timestamptz,
  redeemed_at timestamptz, redeemed_by_membership_id uuid, redeemed_branch_id uuid,
  cancelled_at timestamptz, cancel_reason text,
  check ((status = 'redeemed') = (redeemed_at is not null and redeemed_by_membership_id is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, redeemed_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, redeemed_branch_id) references branches (tenant_id, id)
);
create index rewards_customer on rewards (tenant_id, customer_id, status);
create index rewards_expiring on rewards (tenant_id, expires_at) where status = 'available';

create table idempotency_keys (
  tenant_id       uuid  not null,
  key             text  not null check (length(key) between 16 and 64),
  membership_id   uuid  not null,
  request_hash    bytea not null,                  -- sha256(method + route + canonical body)
  response_status int,
  response_body   jsonb,
  expires_at      timestamptz not null default now() + interval '48 hours',
  primary key (tenant_id, key)
);
```

**Wallet**

```sql
create table wallet_provider_objects (
  id uuid primary key, tenant_id uuid not null references tenants(id),
  provider text not null check (provider in ('apple','google')),
  object_type text not null check (object_type in ('loyalty_class')),
  external_id text not null unique,                -- e.g. '<issuerId>.tenant_<uuid>'
  content_hash bytea, review_status text, last_synced_at timestamptz,
  unique (tenant_id, provider, object_type)
);

create table wallet_passes (
  id                 uuid primary key,
  tenant_id          uuid not null,
  customer_id        uuid not null,
  provider           text not null check (provider in ('apple','google')),
  serial_number      text not null unique,         -- random, never the customer id
  auth_token_hash    bytea,                         -- Apple authenticationToken hash
  external_object_id text unique,                   -- Google object id
  content_version    bigint not null default 1,
  delivered_version  bigint not null default 0,
  content_hash       bytea,                         -- hash of last PassContent, skips no-op updates
  last_updated_at    timestamptz not null default now(),  -- drives Apple passesUpdatedSince
  status             text not null default 'active' check (status in ('active','revoked')),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id)
);
create unique index wallet_pass_one_active on wallet_passes (tenant_id, customer_id, provider)
  where status = 'active';

create table wallet_devices (                       -- global; accessed only by PassKit service
  id uuid primary key,
  device_library_id text not null unique,
  push_token        text not null
);

create table wallet_registrations (
  tenant_id uuid not null, pass_id uuid not null, device_id uuid not null references wallet_devices(id),
  primary key (pass_id, device_id),
  foreign key (tenant_id, pass_id) references wallet_passes (tenant_id, id)
);

create table wallet_update_logs (
  id uuid primary key, tenant_id uuid not null, pass_id uuid not null,
  provider text not null, trigger text not null, content_version bigint not null,
  outcome text not null check (outcome in ('success','retry','failed','dead_letter')),
  http_status int, error text,
  foreign key (tenant_id, pass_id) references wallet_passes (tenant_id, id)
);
```

**Billing**

```sql
create table plans (
  id uuid primary key, code text not null unique, name text not null,
  status text not null default 'active' check (status in ('active','retired')),
  currency char(3) not null default 'TND',
  price_monthly_minor bigint check (price_monthly_minor >= 0),   -- TND millimes
  price_annual_minor  bigint check (price_annual_minor  >= 0),
  trial_days int not null default 14, is_public boolean not null default true
);
create table plan_entitlements (
  plan_id uuid not null references plans(id), key text not null, value jsonb not null,
  primary key (plan_id, key)
);

create table subscriptions (
  id uuid primary key, tenant_id uuid not null references tenants(id), plan_id uuid not null references plans(id),
  status text not null check (status in ('trialing','active','past_due','suspended','cancelled','expired')),
  billing_interval text not null check (billing_interval in ('month','year')),
  price_minor bigint not null, currency char(3) not null,                     -- snapshot
  current_period_start timestamptz not null, current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false, cancelled_at timestamptz,
  grace_ends_at timestamptz,
  entitlement_overrides jsonb not null default '{}',
  unique (tenant_id, id)
);
create unique index subscriptions_one_live on subscriptions (tenant_id)
  where status in ('trialing','active','past_due','suspended');

create table invoices (
  id uuid primary key, tenant_id uuid not null, subscription_id uuid not null,
  number text not null unique,                       -- 'BC-2027-000123', global gapless sequence
  status text not null check (status in ('draft','open','paid','void','uncollectible')),
  currency char(3) not null,
  subtotal_minor bigint not null, tax_minor bigint not null,
  stamp_duty_minor bigint not null default 0, total_minor bigint not null,
  check (total_minor = subtotal_minor + tax_minor + stamp_duty_minor),
  period_start timestamptz, period_end timestamptz,
  issued_at timestamptz, due_at timestamptz, paid_at timestamptz,
  billing_snapshot jsonb not null,                   -- legal name, tax id, address at issue time
  pdf_object_key text,
  unique (tenant_id, id),
  foreign key (tenant_id, subscription_id) references subscriptions (tenant_id, id)
);

create table payments (
  id uuid primary key, tenant_id uuid not null, invoice_id uuid not null,
  method text not null check (method in ('manual_transfer','manual_cash','manual_cheque','gateway')),
  provider text, provider_payment_ref text,
  amount_minor bigint not null check (amount_minor > 0), currency char(3) not null,
  status text not null check (status in ('pending','succeeded','failed','refunded','partially_refunded')),
  refunded_minor bigint not null default 0,
  recorded_by_user_id uuid references users(id), failure_reason text, succeeded_at timestamptz,
  unique (provider, provider_payment_ref),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id)
);

create table payment_events (                      -- global: tenant unknown until verified
  id uuid primary key, provider text not null, provider_event_id text not null,
  received_at timestamptz not null default now(), payload jsonb not null,
  verification text not null check (verification in ('pending','verified','rejected')),
  payment_id uuid references payments(id), processed_at timestamptz, error text,
  unique (provider, provider_event_id)
);

create table usage_records (
  tenant_id uuid not null references tenants(id), metric text not null, value int not null,
  recorded_on date not null,
  primary key (tenant_id, metric, recorded_on)
);
```

**Audit**

```sql
create table audit_logs (
  id uuid not null, tenant_id uuid,                  -- null only for platform-wide events
  actor_type text not null check (actor_type in ('user','platform','system','customer')),
  actor_user_id uuid, actor_membership_id uuid,
  action text not null,                              -- 'visit.voided', 'reward.redeemed', ...
  target_type text, target_id uuid, reason text, metadata jsonb,
  ip inet, user_agent text, request_id text,
  created_at timestamptz not null default now(),
  primary key (created_at, id)
) partition by range (created_at);                  -- monthly partitions created by cron job
revoke update, delete, truncate on audit_logs from bc_app, bc_platform;
```

**RLS template (applied in the same migration that creates each tenant table)**

```sql
create function enable_tenant_rls(t regclass) returns void language plpgsql as $$
begin
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format($p$create policy tenant_isolation on %s
      using      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
end $$;

select enable_tenant_rls('visits');
grant select, insert, update on visits to bc_app;  -- no DELETE on business tables
```

`nullif(…, '')` matters: after a transaction-local setting ends, a pooled connection reports `''` rather than NULL, and `''::uuid` would raise an error instead of returning zero rows. `tenants` uses the same policy on `id`.

**Narrow resolver for public endpoints**

```sql
create function resolve_card_link(p_hash bytea)
returns table (tenant_id uuid, customer_id uuid, credential_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.tenant_id, c.customer_id, c.id
  from customer_credentials c
  join customers cu on cu.tenant_id = c.tenant_id and cu.id = c.customer_id
  join tenants t    on t.id = c.tenant_id
  where c.token_hash = p_hash and c.kind = 'card_link' and c.status = 'active'
    and cu.status = 'active' and t.status not in ('pending','archived');
$$;
alter function resolve_card_link(bytea) owner to bc_resolver;
revoke all on function resolve_card_link(bytea) from public;
grant execute on function resolve_card_link(bytea) to bc_app;
```

The function must be owned by `bc_resolver` (BYPASSRLS), because `FORCE ROW LEVEL SECURITY` would otherwise hide every row from it. Siblings: `resolve_memberships_for_user(user_id)`, `resolve_wallet_pass(serial, provider)`, `resolve_payment_reference(provider, ref)`, `list_tenant_ids_for_job(job_kind)`. QR scan tokens are **not** resolved this way: staff already have tenant context, so a QR from another tenant is simply not found under RLS.

**Migration sequence** (forward-only, run as `bc_owner` in Railway's pre-deploy step, never at app start):

| # | Migration | Phase |
| --- | --- | --- |
| 0001 | Extensions, `updated_at` trigger, `enable_tenant_rls()`, grants | 2 |
| 0002 | Identity: `users`, `sessions`, `auth_tokens`, `platform_role_assignments` | 2 |
| 0003 | Tenancy: `tenants`, `tenant_memberships`, `branches`, `membership_branches`, `invitations` + resolvers | 2–3 |
| 0004 | `audit_logs` (partitioned) + first 3 partitions | 2 |
| 0005 | `services`, `customers`, `customer_credentials` + `resolve_card_link` | 4 |
| 0006 | Loyalty: programs, versions, version services, immutability trigger | 5 |
| 0007 | `loyalty_cycles`, `visits`, `visit_services`, `rewards`, `idempotency_keys` | 5 |
| 0008 | pg-boss schema (created by pg-boss on first start as `bc_owner`) | 5 |
| 0009 | Wallet tables + `resolve_wallet_pass` | 7–8 |
| 0010 | Billing tables, invoice number sequence, plan seed | 9 |
| 0011 | `usage_records`, `notifications` | 10 |

Rules: expand-then-contract for any breaking change; every migration has a tested down path in staging only; the CI catalog test (§5) fails any migration that creates a `tenant_id` table without forced RLS.

## 10. Backend module structure

`apps/api` is organized by domain module, each with the same five files; shared infrastructure lives in `src/core`. A module's `index.ts` exports only its router and service functions — repositories stay private.

```text
apps/api/src/
  server.ts                 HTTP entry (Express app, graceful shutdown)
  worker.ts                 pg-boss entry (job handlers + cron schedules)
  config/env.ts             Zod-validated env; process exits on invalid config
  core/
    db/                     pools (bc_app, bc_platform), withTenantTx, withPlatformTx, Kysely types
    http/                   error handler, problem+json responses, request id, async context
    auth/                   session middleware, CSRF check, password + TOTP helpers
    tenancy/                resolveTenant, requirePermission, requireTenantStatus, requireEntitlement
    idempotency/            Idempotency-Key middleware backed by idempotency_keys
    jobs/                   pg-boss client, typed job registry, tenant-aware job runner
    audit/                  audit.record(tx, event) — writes in the caller's transaction
    crypto/                 token generation, HMAC hashing, AES-GCM secret encryption
    rate-limit/             Postgres-backed fixed-window limiter (no Redis)
    storage/                S3-compatible client for logos and pass images
    logging/                pino logger with PII redaction
  modules/
    auth/            routes · controller · service · repository · schemas
    onboarding/
    tenants/
    memberships/            staff, invitations, roles
    branches/
    services/               barbershop services catalog
    customers/
    credentials/            card-link + QR token issue/rotate/resolve
    loyalty/                programs, versions, engine (pure), cycles
    visits/
    rewards/
    wallet/
      wallet.routes.ts  wallet.controller.ts  wallet.service.ts  wallet.repository.ts
      wallet-update.service.ts            builds PassContent, enqueues provider jobs
      pass-content.ts                     provider-neutral pass view model
      providers/apple-wallet.provider.ts  providers/google-wallet.provider.ts
      apple/passkit-webservice.routes.ts  Apple's fixed URL contract
    billing/                plans, entitlements, subscriptions, invoices, payments
      providers/manual.provider.ts  providers/<gateway>.provider.ts
    notifications/          templates, channels (email first), consent checks
    analytics/              tenant + platform read models (SQL)
    platform/               super-admin routes on the bc_platform pool
    public/                 customer card + self-signup (no session)
  test/                     factories, tenant fixtures, isolation suite
```

**Layer responsibilities**

| Layer | Does | Never does |
| --- | --- | --- |
| `*.routes.ts` | Path, middleware chain (auth → tenant → permission → status → validation → idempotency) | Business logic |
| `*.controller.ts` | Map validated input to a service call; map result to HTTP | Touch the database |
| `*.service.ts` | Business rules, transactions via `withTenantTx`, audit writes, job enqueue | Read `req`/`res` |
| `*.repository.ts` | Kysely queries; always filters by `tenant_id` | Decide business rules |
| `*.schemas.ts` | Zod request/response schemas (re-exported from `packages/contracts`) | — |

**Conventions to commit in Phase 1:**

- **Errors:** `application/problem+json` with a stable `code` (`LOYALTY_COOLDOWN_ACTIVE`, `REWARD_NOT_AVAILABLE`), `status`, `title`, `requestId`; domain errors are typed classes, unknown errors become `500` with no internals leaked.
- **Validation:** every route has a Zod schema for params, query and body; unknown keys rejected (`.strict()`); phone numbers normalized to E.164 with `libphonenumber-js` (default region from tenant).
- **Pagination:** cursor-based (`?cursor=&limit=`, max 100) on lists; no offset pagination on large tables.
- **N+1 avoidance:** list endpoints use one query with joins or `in (…)` batch loads; a test helper counts queries per request and fails above a per-route budget.
- **Logging:** request id on every log line and response header; phone numbers, tokens, cookies and `Authorization` headers redacted by pino `redact` paths.
- **Time:** all business time in UTC; "today" and "this month" computed in the tenant's `timezone` at the SQL level (`at time zone`).

## 11. Frontend application structure

Three Vite + React 19 apps share one component package and one typed API client. Splitting them keeps staff and admin code out of the customer bundle, gives the admin console its own origin and cookie, and lets each app have its own PWA manifest.

| App | Users | Routing | Bundle budget (gzip, initial) | PWA |
| --- | --- | --- | --- | --- |
| `apps/web` | Owner, manager, barber | React Router 7, lazy routes per section | ≤ 250 KB | Installable for the counter tablet; no offline writes |
| `apps/admin` | Platform staff | React Router 7 | ≤ 300 KB | No |
| `apps/card` | Customers | 3 routes, no router library needed beyond React Router's minimal mode | ≤ 90 KB | Yes: manifest, service worker, offline cached card |

```text
apps/web/src/
  main.tsx  app.tsx  routes.tsx
  lib/            api client instance, query client, i18n, formatters (TND, dates in tenant tz)
  auth/           login, register, verify email, accept invite, session guard
  onboarding/     create shop → details → plan → loyalty rules → invite staff → activate
  features/
    dashboard/  scanner/  customers/  visits/  rewards/
    loyalty-settings/  services/  branches/  staff/  subscription/  audit/
  components/     app shell, sidebar (desktop) / bottom nav (mobile), tenant switcher
apps/card/src/
  routes: /c/:token (card), /c/:token/history, /j/:tenantSlug (self sign-up)
apps/admin/src/
  features: overview, tenants, subscriptions, plans, payments, invoices, users, audit, config
packages/ui/       Button, Input, Dialog, Sheet, DataTable, StatCard, EmptyState, QRCode, Toast
packages/api-client/  fetch wrapper: credentials 'include', CSRF header, problem+json → typed errors
```

**Cross-cutting choices**

- **State:** server state in TanStack Query (keys always include the tenant slug, so switching tenants cannot show stale data from another shop); local UI state in components; no global store.
- **Forms:** React Hook Form + the same Zod schemas from `packages/contracts`.
- **Styling:** Tailwind CSS 4 with design tokens as CSS variables; tenant branding on the card app is applied by setting two or three CSS variables from the API response (no tenant-supplied CSS or HTML).
- **Auth:** the dashboard never stores tokens; it relies on the HttpOnly session cookie and calls `GET /api/v1/auth/me` at boot. Route guards hide what the user cannot do, but the API enforces it.
- **i18n:** French and Arabic (RTL via `dir="rtl"` and logical CSS properties) from day one, English optional; library: `i18next` or Lingui (decide in Phase 1).
- **QR:** render with `qrcode` to SVG; scan with the browser `BarcodeDetector` API where present (Chrome/Android) and `@zxing/browser` as fallback (iOS Safari).
- **Errors:** Sentry in all three apps with PII scrubbing; card tokens stripped from URLs in breadcrumbs.

## 12. API specification (`/api/v1`)

All routes are JSON over HTTPS under `https://api.DOMAIN/api/v1`. Tenant-scoped routes are prefixed `/t/{slug}`: the slug only selects which of the caller's memberships to use; tenant identity always comes from the session's membership (§5).

**Conventions for every endpoint**

| Aspect | Rule |
| --- | --- |
| Auth types | **Session** = staff cookie (`bc_sid`, HttpOnly, Secure, SameSite=Lax, Domain `.DOMAIN`); **Platform session** = same, `scope=platform`, MFA-verified; **Card token** = path token for customers; **Apple pass token** = `Authorization: ApplePass <token>`; **Provider** = webhook verified per provider |
| CSRF | All non-GET session routes require `X-CSRF-Token` matching the session's CSRF secret, and an `Origin` in the allow-list |
| Validation | Zod `.strict()` on params, query, body; `400 VALIDATION_FAILED` with field paths |
| Idempotency | `Idempotency-Key` (16–64 chars) **required** on `POST /visits`, `POST /rewards/:id/redeem`, `POST /customers`, billing checkout; same key + same body → stored response replayed; same key + different body → `422 IDEMPOTENCY_KEY_REUSED` |
| Tenant errors | No membership for slug → `404`; resource of another tenant → `404` (RLS makes it invisible); tenant status blocks action → `403 TENANT_STATUS_BLOCKED` |
| Permission errors | `403 FORBIDDEN` with the missing permission key |
| Entitlement errors | `402 PLAN_LIMIT_REACHED` with `{limit, current, key}` |
| Rate limits | `429` with `Retry-After` |
| Lists | `?cursor&limit` (≤ 100) → `{ items, nextCursor }` |
| Errors | `application/problem+json`: `{ type, title, status, code, detail, requestId, errors? }` |

### auth

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `POST /auth/register` | Create owner/staff identity | Public, rate-limited 5/h/IP | `email`, `password` (≥ 10 chars, breached-password check), `fullName` | `202` always (no enumeration); verification email sent |
| `POST /auth/verify-email` | Confirm email | Public | `token` | `204` · `400 TOKEN_INVALID_OR_EXPIRED` |
| `POST /auth/login` | Start session | Public, 10/15 min per email+IP | `email`, `password`, `totp?`, `scope` | `200 {user, memberships, platformRoles}` + cookie · `401 INVALID_CREDENTIALS`, `401 MFA_REQUIRED`, `423 ACCOUNT_LOCKED`, `403 EMAIL_NOT_VERIFIED` |
| `POST /auth/logout` | End session | Session | — | `204` |
| `GET /auth/me` | Boot data | Session | — | `200 {user, memberships[{tenantSlug, tenantName, role, tenantStatus}], csrfToken}` |
| `POST /auth/password/forgot` | Reset email | Public, rate-limited | `email` | `202` always |
| `POST /auth/password/reset` | Set new password | Reset token | `token`, `password` | `204`; all sessions revoked |
| `POST /auth/mfa/setup` · `/enable` · `/disable` | TOTP lifecycle | Session (+ re-auth for disable) | `code`, `password` | `200 {otpauthUri}` / `204` · `400 INVALID_CODE` |
| `GET /auth/sessions` · `DELETE /auth/sessions/:id` | Manage own sessions | Session | — | list / `204` |

### onboarding

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `POST /onboarding/tenants` | Create barbershop + owner membership + default branch + draft program | Session, verified email; ≤ 3 tenants per user | `name`, `slug`, `phone`, `city`, `timezone`, `locale` | `201 {tenant}` status `pending` · `409 SLUG_TAKEN` |
| `GET /t/{slug}/onboarding` | Checklist state | Owner | — | `200 {steps[{key, done}]}` |
| `POST /t/{slug}/onboarding/start-trial` | Pick plan + start trial | Owner, tenant `pending` | `planCode` | `200` tenant `trial`, subscription `trialing` · `409 TRIAL_ALREADY_USED` |
| `POST /t/{slug}/onboarding/activate-program` | Final step: program goes live | Owner | — | `200` · `422 PROGRAM_INCOMPLETE` |

### tenants, memberships, branches, services

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}` | Tenant profile, status, entitlements | Any member | — | `200 {tenant, entitlements, usage}` |
| `PATCH /t/{slug}` | Business info, branding | `tenant:update` | `name?`, `phone?`, `address?`, `branding? {primaryColor (#RRGGBB), logoUploadId?}` | `200` · `402` if `custom_branding` not entitled |
| `POST /t/{slug}/uploads/logo` | Presigned upload URL | `tenant:update` | `contentType` (png/jpeg/webp), `size` ≤ 1 MB | `200 {uploadId, url, fields}`; server re-encodes and validates image |
| `GET /t/{slug}/members` | Staff list | `staff:manage` or owner/manager | — | `200 {items}` |
| `POST /t/{slug}/invitations` | Invite staff | `staff:manage`; manager may invite barbers only | `email`, `role`, `branchIds[]` | `201` · `402 PLAN_LIMIT_REACHED (staff_limit)`, `409 ALREADY_MEMBER` |
| `DELETE /t/{slug}/invitations/:id` | Revoke invite | `staff:manage` | — | `204` |
| `POST /invitations/accept` | Join tenant | Invitation token (+ session or new account fields) | `token`, `fullName?`, `password?` | `200 {tenantSlug}` · `400 TOKEN_INVALID_OR_EXPIRED`, `409 EMAIL_MISMATCH` |
| `PATCH /t/{slug}/members/:id` | Role, branches, suspend | `staff:roles` (role) / `staff:manage` | `role?`, `status?`, `branchIds?` | `200` · `409 LAST_OWNER` |
| `DELETE /t/{slug}/members/:id` | Remove staff; revokes their sessions for this tenant | `staff:manage` | — | `204` · `409 LAST_OWNER` |
| `GET/POST /t/{slug}/branches`, `PATCH /branches/:id` | Branch CRUD | read: member; write `branches:manage` | `name`, `address` | `201/200` · `402 (branches_limit)`, `409 NAME_TAKEN` |
| `GET/POST /t/{slug}/services`, `PATCH /services/:id` | Service catalog | read: member; write `services:manage` | `name`, `priceMinor?`, `status?` | `201/200` · `409 NAME_TAKEN` |

### customers and credentials (qr)

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}/customers` | Search/list | `customers:read` | `q?` (name trigram or phone digits), `status?`, `inactiveDays?`, `cursor`, `limit` | `200 {items[{id, fullName, phoneMasked, progress, availableRewards, lastVisitAt}]}` |
| `POST /t/{slug}/customers` | Register customer, issue credentials | `customers:create`, Idempotency-Key | `fullName`, `phone`, `email?`, `homeBranchId?`, `marketingConsent {granted, channels}` | `201 {customer, cardLinkUrl (shown once), handoffQr}` · `409 PHONE_EXISTS {customerId}`, `402 (customers_limit)` |
| `GET /t/{slug}/customers/:id` | Profile with progress, rewards, credentials status | `customers:read` | — | `200` · `404` |
| `PATCH /t/{slug}/customers/:id` | Edit details | `customers:update` | `fullName?`, `phone?`, `email?`, `homeBranchId?` | `200` (audited diff) · `409 PHONE_EXISTS` |
| `POST /t/{slug}/customers/:id/deactivate` · `/reactivate` | Status change; deactivation revokes credentials and wallet passes | `customers:deactivate` | `reason` | `200` |
| `POST /t/{slug}/customers/:id/anonymize` | Erasure request | Owner, re-auth | `confirm: true` | `200`; irreversible |
| `GET /t/{slug}/customers/:id/visits` · `/rewards` · `/cycles` | Histories | `customers:read` | cursor | `200 {items}` |
| `POST /t/{slug}/customers/:id/credentials/rotate` | Regenerate QR and/or card link; old ones revoked | `customers:rotate_credentials` | `kinds: ['qr','card_link']`, `reason` | `200 {cardLinkUrl?, handoffQr?}`; wallet update enqueued |
| `POST /t/{slug}/customers/exports` | Async CSV export | `customers:export` | `filters?` | `202 {exportId}` → `GET /t/{slug}/exports/:id` returns 10-min signed URL |
| `POST /t/{slug}/qr/resolve` | Identify customer from scanned QR | `qr:resolve`; 60/min per member | `payload` (string as scanned) | `200 {customer, progress, availableRewards, cooldownUntil}` · `404 QR_NOT_FOUND` (unknown, revoked or other tenant — indistinguishable), `422 QR_MALFORMED` |

### loyalty and cycles

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}/loyalty/program` | Current program and version | Any member | — | `200 {status, version}` |
| `PUT /t/{slug}/loyalty/program` | New rules = new immutable version (applies to cycles started afterwards) | `loyalty:manage` | `requiredVisits` 1–100, `rewardName`, `rewardDescription?`, `rewardValidityDays?` 1–730, `minMinutesBetweenVisits` 0–10080, `allServicesEligible` or `eligibleServiceIds[]` (≥ 1) | `200 {version, activeCyclesUnaffected: n}` · `422 NO_ELIGIBLE_SERVICES` |
| `POST /t/{slug}/loyalty/program/activate` · `/pause` | Start/stop earning | `loyalty:manage` | — | `200` |
| `GET /t/{slug}/loyalty/program/versions` | Version history | `loyalty:manage` | — | `200 {items}` |
| `GET /t/{slug}/cycles/:id` | Cycle with its visits and reward | `customers:read` | — | `200` |

### visits and rewards

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `POST /t/{slug}/visits` | Confirm a completed visit | `visits:create` (branch-scoped for barbers), Idempotency-Key, tenant status allows writes | `customerId`, `branchId`, `serviceIds[]` (≥ 1), `source` (`qr_scan`/`manual_search`), `cooldownOverride? {reason}` (owner/manager only) | `201 {visit, cycle {earned, required}, rewardIssued?}` · `409 LOYALTY_COOLDOWN_ACTIVE {until}`, `409 CUSTOMER_INACTIVE`, `422 SERVICE_INVALID` |
| `GET /t/{slug}/visits` | Visit log | `visits:read` | `from`, `to`, `branchId?`, `memberId?`, `customerId?`, `status?` | `200 {items}` |
| `GET /t/{slug}/visits/:id` | Detail | `visits:read` | — | `200` |
| `POST /t/{slug}/visits/:id/void` | Void + deterministic recalculation | `visits:void` (barber: own visit ≤ 15 min) | `reason` (≥ 3 chars) | `200 {visit, recalculation {cyclesSuperseded, rewardsCancelled, newProgress}}` · `409 ALREADY_VOIDED`, `409 REWARD_ALREADY_REDEEMED_IN_CYCLE` (requires `acknowledgeRedeemed: true`) |
| `GET /t/{slug}/rewards` | Rewards list | `customers:read` | `status?`, `expiringWithinDays?` | `200 {items}` |
| `POST /t/{slug}/rewards/:id/redeem` | Redeem once | `rewards:redeem`, Idempotency-Key | `branchId` | `200 {reward}` · `409 REWARD_NOT_AVAILABLE {status}`, `410 REWARD_EXPIRED` |
| `POST /t/{slug}/rewards/:id/cancel` | Cancel an available reward | `rewards:cancel` | `reason` | `200` · `409 REWARD_NOT_AVAILABLE` |

### wallet

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /public/card/{token}/wallet/apple` | Download signed `.pkpass` | Card token; tenant entitled `apple_wallet` | — | `200 application/vnd.apple.pkpass` · `404`, `403 FEATURE_NOT_IN_PLAN` |
| `POST /public/card/{token}/wallet/google` | Get Save-to-Google-Wallet link | Card token; entitled `google_wallet` | — | `200 {saveUrl}` |
| `POST /wallet/apple/v1/devices/{deviceLibraryIdentifier}/registrations/{passTypeIdentifier}/{serialNumber}` | Apple: register device | Apple pass token | `{pushToken}` | `201` new, `200` existing · `401` |
| `GET /wallet/apple/v1/devices/{deviceLibraryIdentifier}/registrations/{passTypeIdentifier}?passesUpdatedSince=` | Apple: serials changed since tag | none (device id) | — | `200 {serialNumbers, lastUpdated}` · `204` |
| `GET /wallet/apple/v1/passes/{passTypeIdentifier}/{serialNumber}` | Apple: latest pass | Apple pass token; `If-Modified-Since` | — | `200 .pkpass` + `Last-Modified` · `304` · `401` |
| `DELETE /wallet/apple/v1/devices/{deviceLibraryIdentifier}/registrations/{passTypeIdentifier}/{serialNumber}` | Apple: unregister | Apple pass token | — | `200` · `401` |
| `POST /wallet/apple/v1/log` | Apple: device error logs | none; 1 KB cap, rate-limited | `{logs[]}` | `200` |
| `GET /t/{slug}/customers/:id/wallet` | Pass status per provider | `customers:read` | — | `200 {apple?, google?}` |
| `POST /t/{slug}/customers/:id/wallet/resync` | Force a pass update | `customers:update` | — | `202` |

### public customer card

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /public/card/{token}` | Card data | Card token; 60/min per token, 300/min per IP | — | `200 {shop {name, logoUrl, colors, address, phone}, customer {firstName}, qrValue, progress {earned, required}, rewards[], wallet {apple, google}}` · `404` (unknown, revoked or deactivated — identical) |
| `GET /public/card/{token}/visits` | History (date, branch, service; no staff names) | Card token | cursor | `200 {items}` |
| `PUT /public/card/{token}/consent` | Marketing consent | Card token | `granted`, `channels[]` | `204` |
| `GET /public/join/{tenantSlug}` | Self sign-up page data | Public | — | `200 {shop}` · `404` if self sign-up disabled |
| `POST /public/join/{tenantSlug}` | Self sign-up | Public, Turnstile captcha, 5/h/IP | `fullName`, `phone`, `consent` | `201 {cardLinkUrl}` new phone · `202 {message: "ask staff"}` if phone exists (no enumeration) |

### subscriptions, billing, webhooks

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /plans` | Public price list | Public | — | `200 {items[{code, name, prices, entitlements}]}` |
| `GET /t/{slug}/billing/subscription` | Current plan, period, usage vs limits | `billing:read` | — | `200` |
| `POST /t/{slug}/billing/checkout` | Create invoice + payment session (gateway) or manual instructions | `billing:manage`, Idempotency-Key | `planCode`, `interval`, `method` (`gateway`/`manual_transfer`) | `201 {invoiceId, paymentUrl?}` or `{bankDetails, reference}` · `409 DOWNGRADE_EXCEEDS_USAGE` |
| `POST /t/{slug}/billing/cancel` · `/resume` | Cancel at period end / undo | `billing:manage`, re-auth | `reason?` | `200` |
| `GET /t/{slug}/billing/invoices` · `/invoices/:id/pdf` · `/payments` | History | `billing:read` | cursor | `200` / signed URL |
| `POST /webhooks/payments/{provider}` (GET too if provider requires) | Provider notification | Provider verification (signature and/or server-side status fetch) | provider payload | `200` after durable insert into `payment_events`; processing async; duplicates `200` |

### notifications and analytics

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET/PUT /t/{slug}/notifications/settings` | Which automatic messages the shop sends | `tenant:update` | `{rewardUnlocked: {email, sms, whatsapp}, ...}` | `200` · `402 (notifications)` |
| `GET /t/{slug}/analytics/overview` | KPI tiles | `analytics:read` | `period` (`today`,`7d`,`30d`,`month`) | `200 {customers, newCustomers, visits, rewardsAvailable, rewardsRedeemed, retention90d}` |
| `GET /t/{slug}/analytics/visits` | Trend series | `analytics:read` | `from`, `to`, `granularity` (`day`/`week`/`month`), `branchId?` | `200 {series}` |
| `GET /t/{slug}/analytics/customers` | Acquisition, active, returning, inactive buckets | `analytics:read` | `from`, `to` | `200` |
| `GET /t/{slug}/analytics/rewards` | Generated vs redeemed, redemption rate, cycle completion | `analytics:read` | `from`, `to` | `200` |
| `GET /t/{slug}/analytics/staff` | Visits per staff member | owner/manager | `from`, `to` | `200` |
| `GET /t/{slug}/audit` | Tenant audit log | `audit:read` | `action?`, `actorId?`, `from`, `to` | `200 {items}` |

### platform administration (`/platform`, admin origin only)

| Endpoint | Purpose | Auth · permission | Input | Success · errors |
| --- | --- | --- | --- | --- |
| `GET /platform/overview` | Tenant counts by status, MRR, churn, failed payments | `platform:analytics` | `period` | `200` |
| `GET /platform/tenants` · `/tenants/:id` | Search and detail (profile, owner, plan, usage, wallet health) | `platform:tenants:read` | `q`, `status`, `planCode` | `200` |
| `POST /platform/tenants/:id/status` | Suspend, reactivate, cancel, archive | `platform:tenants:status` | `status`, `reason` | `200` · `409 INVALID_TRANSITION` |
| `GET /platform/tenants/:id/customers` (and `/visits`) | Support read of tenant data | `platform:tenant_data:read` + `X-Access-Reason` | cursor | `200`; audited per call |
| `POST /platform/tenants/:id/purge` | Hard delete after retention | `platform:tenants:purge`; needs second super admin's approval id | `approvalId` | `202` |
| `GET/POST/PATCH /platform/plans`, `PUT /platform/plans/:id/entitlements` | Plan catalog | `platform:plans` | plan fields; entitlement map validated against known keys | `200/201` |
| `PATCH /platform/subscriptions/:id` | Extend trial, change plan, overrides | `platform:billing` | `trialEndsAt?`, `planId?`, `entitlementOverrides?`, `reason` | `200` |
| `POST /platform/payments/manual` | Record bank transfer/cash | `platform:billing` | `invoiceId`, `amountMinor`, `method`, `reference`, `receivedAt` | `201`; invoice paid if fully covered |
| `POST /platform/payments/:id/refund` | Refund (manual or via provider) | `platform:billing` | `amountMinor`, `reason` | `200` |
| `GET /platform/invoices` · `/payments` · `/payment-events` | Finance views incl. failed | `platform:billing` | filters | `200` |
| `GET/POST/PATCH /platform/users` | Platform staff and roles | `platform:users` | `email`, `roles[]` | `200/201` |
| `GET /platform/audit` | Platform-wide audit | `platform:audit` | filters | `200` |
| `GET/PUT /platform/config` | Feature flags, trial length default, wallet certificate expiry dates | `platform:config` | key/value | `200` |

**Critical flow example — `POST /t/{slug}/visits`**

```http
POST /api/v1/t/salon-hedi/visits
Idempotency-Key: 01JDX3V9W5H7K2...
X-CSRF-Token: …

{ "customerId": "0193…", "branchId": "0193…", "serviceIds": ["0193…"], "source": "qr_scan" }

201 Created
{ "visit":  { "id": "0193…", "credits": 1, "occurredAt": "2027-01-14T10:02:11Z" },
  "cycle":  { "id": "0193…", "earned": 10, "required": 10, "status": "completed" },
  "rewardIssued": { "id": "0193…", "name": "Free haircut", "expiresAt": "2027-04-14T10:02:11Z" },
  "nextCycle": { "earned": 0, "required": 10 } }
```

## 13. Loyalty engine design

The engine is a pure TypeScript module (`modules/loyalty/engine.ts`) that turns rules plus facts into a plan of writes; the service layer applies that plan inside one transaction that holds a lock on the customer row. It has no knowledge of QR codes, HTTP, wallets or React, and the frontend never sends counts or reward states.

**Rules (binding)**

1. A program has immutable **versions**; editing rules creates version *n+1*. Active cycles keep the version they started with.
2. A customer has **at most one active cycle** (partial unique index). The next cycle opens immediately when one completes, using the program's *current* version at that moment.
3. Each confirmed visit is assigned to exactly one cycle and earns `credits` = 1 if at least one of its services is eligible under the **cycle's** version, else 0 (visit still recorded, `cycle_id` null).
4. A cycle completes when `earned_credits = required_credits` and issues **exactly one** reward (`rewards.cycle_id` unique) with name, description and expiry snapshotted from the cycle's version.
5. Rewards live independently of cycles: a customer can hold several available rewards while progressing in a new cycle.
6. Visits and rewards are never deleted. Corrections are voids and cancellations with a reason, an actor and an audit entry.
7. A **cooldown** (`min_minutes_between_visits`, default 240) blocks a second credited visit for the same customer; owners/managers can override with a reason.

**Engine API (pure, unit-tested)**

```ts
creditsFor(version: VersionRules, serviceIds: string[]): 0 | 1
applyVisit(cycle: CycleState, credits: 0 | 1): { cycle: CycleState; completed: boolean }
rewardFor(cycle: CycleState, version: VersionRules, completedAt: Date): RewardDraft
replayTail(visits: VisitFact[], versions: VersionRules[], fallback: VersionRules): ReplayPlan
checker invariant: sum(credits of non-superseded cycles) == count(confirmed credited visits)
```

### Transaction: record visit

```text
recordVisit(ctx, input, idemKey):                       -- READ COMMITTED + explicit locks
  withTenantTx(ctx):
    inserted = INSERT idempotency_keys(tenant_id, key, membership_id, request_hash)
               ON CONFLICT DO NOTHING RETURNING 1
    if not inserted:                                    -- blocks until a concurrent twin commits
      row = SELECT idempotency_keys WHERE key
      if row.request_hash != hash(input): raise IDEMPOTENCY_KEY_REUSED
      return row.response                               -- exact replay, no new visit

    cust = SELECT customers WHERE id = input.customerId FOR UPDATE   -- serializes this customer
    if cust is null or cust.status != 'active': raise CUSTOMER_INACTIVE (404 if null)
    assert branch active; if role = barber assert branch in membership_branches
    services = SELECT services WHERE id IN input.serviceIds AND status = 'active'
    if count(services) != count(input.serviceIds): raise SERVICE_INVALID

    program = SELECT loyalty_programs + current version
    last = SELECT max(occurred_at) FROM visits WHERE customer AND status='confirmed' AND credits > 0
    if last and now() - last < version.min_minutes and not input.cooldownOverride:
      raise LOYALTY_COOLDOWN_ACTIVE(until = last + min_minutes)

    cycle = SELECT loyalty_cycles WHERE customer AND status='active' FOR UPDATE
    if program.status = 'active' and cycle is null:
      cycle = INSERT loyalty_cycles(version = program.current_version, required = version.required,
                                    sequence_no = max+1)
    credits = (program.status = 'active') ? engine.creditsFor(cycle.version, input.serviceIds) : 0

    visit = INSERT visits(cycle_id = credits > 0 ? cycle.id : null, credits, ...)
    INSERT visit_services(...)
    reward = null
    if credits > 0:
      {cycle, completed} = engine.applyVisit(cycle, credits); UPDATE loyalty_cycles
      if completed:
        UPDATE loyalty_cycles SET status='completed', completed_at=now()
        reward = INSERT rewards(engine.rewardFor(cycle, cycle.version, now()))
        INSERT loyalty_cycles(next, version = program.current_version)   -- eager next cycle
    UPDATE customers SET last_visit_at = now()
    audit.record(tx, 'visit.created' [+ 'visit.cooldown_overridden'] [+ 'reward.issued'])
    jobs.send(tx, 'wallet.customer_changed', {tenantId, customerId}, singletonKey = customerId)
    if reward: jobs.send(tx, 'notify.reward_unlocked', {tenantId, rewardId})
    response = {visit, cycle progress, rewardIssued}
    UPDATE idempotency_keys SET response_status = 201, response_body = response
    return response                                     -- COMMIT; any error rolls back all of it
```

### Transaction: redeem reward

```text
redeemReward(ctx, rewardId, branchId, idemKey):
  withTenantTx(ctx):
    idempotency handling (as above)
    r0 = SELECT rewards WHERE id = rewardId            -- 404 if not visible (other tenant)
    SELECT customers WHERE id = r0.customer_id FOR UPDATE   -- same lock order as visits/voids
    r = UPDATE rewards SET status='redeemed', redeemed_at=now(),
                           redeemed_by_membership_id=ctx.membershipId, redeemed_branch_id=branchId
        WHERE id = rewardId AND status = 'available'
          AND (expires_at IS NULL OR expires_at > now())
        RETURNING *
    if r is null:
      cur = SELECT status, expires_at FROM rewards WHERE id = rewardId
      if cur.status = 'available' (expired by time): UPDATE status='expired'; raise REWARD_EXPIRED (410)
      raise REWARD_NOT_AVAILABLE(cur.status) (409)
    audit.record('reward.redeemed'); jobs.send(tx, 'wallet.customer_changed', ...)
    store idempotent response; return r
```

The conditional `UPDATE … WHERE status = 'available'` is the guarantee: two concurrent redemptions cannot both match, so a reward is redeemed at most once even without the customer lock.

### Transaction: void visit and deterministic recalculation

A cycle is **settled** when its reward is redeemed, expired or cancelled by staff. Settled history is never rewritten.

| Case | Condition | Effect |
| --- | --- | --- |
| A | Visit is in the active cycle | `earned_credits -= credits`; done |
| B | Visit is in a completed cycle, and that cycle and every later cycle are unsettled | Replay the tail (below): customer loses exactly the voided credit; at most one reward disappears |
| C | Visit's cycle or any later cycle is settled | Visit voided, cycle counters frozen, no reward clawed back; needs owner/manager and `acknowledgeSettled: true`; audit flags it for review |
| — | Visit had `credits = 0` | Mark voided only |

```text
voidVisit(ctx, visitId, reason, acknowledgeSettled):
  withTenantTx(ctx):
    v = SELECT visits WHERE id FOR UPDATE; if v.status = 'voided': raise ALREADY_VOIDED
    SELECT customers WHERE id = v.customer_id FOR UPDATE
    if role = barber and (v.recorded_by != me or now() - v.created_at > 15 min): raise FORBIDDEN
    UPDATE visits SET status='voided', voided_at=now(), voided_by=me, void_reason=reason
    if v.cycle_id is null: goto finish
    tail = SELECT loyalty_cycles WHERE customer AND sequence_no >= cycle(v).sequence_no
           AND status != 'superseded' ORDER BY sequence_no FOR UPDATE
    case A: UPDATE loyalty_cycles SET earned_credits = earned_credits - v.credits
    case C: if not acknowledgeSettled: raise REWARD_ALREADY_REDEEMED_IN_CYCLE (rolls back)
    case B:
      UPDATE rewards SET status='cancelled', cancel_reason='recalculated' WHERE cycle_id IN tail
      UPDATE loyalty_cycles SET status='superseded', superseded_at=now() WHERE id IN tail
      facts = SELECT visits WHERE cycle_id IN tail AND status='confirmed' ORDER BY occurred_at, id
      plan  = engine.replayTail(facts, versions of tail in order, fallback = current version)
      apply plan: INSERT new cycles (same sequence numbers), UPDATE visits.cycle_id,
                  INSERT rewards for completed cycles (expires_at = completing visit time + validity;
                  already past → inserted as 'expired')
  finish:
    audit.record('visit.voided', {case, cyclesSuperseded, rewardsCancelled})
    jobs.send(tx, 'wallet.customer_changed', ...)
```

Replay uses each superseded cycle's version in sequence, so a rule change between cycles is honoured; if the replay needs more cycles than were superseded, extra ones use the current version. Because inputs are ordered by `(occurred_at, id)` and rules are versioned, the same facts always produce the same cycles.

### Program changes and expirations

- **Change rules:** `SELECT loyalty_programs FOR UPDATE` → insert version *n+1* and its eligible services → set `current_version_id` → audit with old/new diff. Response reports how many active cycles keep the old rules. A later, explicit "apply to active cycles" action can be added; it is not silent.
- **Expire rewards:** hourly cron enqueues one job per tenant; each runs `UPDATE rewards SET status='expired' WHERE status='available' AND expires_at <= now() RETURNING customer_id`, then enqueues wallet updates. Redemption also checks `expires_at` itself, so an unprocessed expiry never allows a late redemption.
- **Expiring soon:** daily job selects rewards expiring in 7 days for `notify.reward_expiring` (only where the tenant enabled it and the customer consented).

### Concurrency analysis

| Scenario | Protection | Outcome |
| --- | --- | --- |
| Double tap / network retry of the same visit | Same `Idempotency-Key` (generated once per confirm screen) | Stored response replayed; one visit |
| Two staff confirm the same customer at once (different keys) | `customers … FOR UPDATE` serializes; second sees cooldown | Second gets `409 LOYALTY_COOLDOWN_ACTIVE` (if cooldown 0, both count by design) |
| Two active cycles created concurrently | Customer lock + `cycles_one_active` unique index | Impossible; constraint violation would roll back |
| Two rewards for one cycle | `rewards.cycle_id` unique | Impossible |
| Simultaneous redemption of one reward | Conditional `UPDATE … WHERE status='available'` | Exactly one `200`, the other `409` |
| Visit and void/redeem at the same moment | All take the customer lock first | Serialized; no lost update |
| Rules changed mid-visit | Visit reads the cycle's immutable version | Deterministic |
| Deadlocks | Fixed lock order: idempotency key → customer → cycles → rewards | No cycles in wait graph; deadlock retry (1×) as safety net |
| Crash after commit, before wallet update | pg-boss job inserted in the same transaction | Job runs after restart; never lost, never sent for a rolled-back visit |

READ COMMITTED with explicit row locks is sufficient; SERIALIZABLE is not needed and would add retry complexity. Property-based tests (`fast-check`) generate random sequences of visits, voids, redemptions and rule changes and assert the invariants after each step.

## 14. QR security architecture

Each customer has two independent credentials with different jobs, so a photographed QR code never exposes the customer's card, and a leaked card link never lets anyone record visits.

|  | Card link token | QR scan token |
| --- | --- | --- |
| Purpose | Opens the customer's own card page (`card.DOMAIN/c/{token}`) | Identifies the customer to staff at the counter |
| Who can resolve it | Anyone holding it (bearer), via `resolve_card_link` | Only an authenticated staff member **of the same tenant**, under RLS |
| Encoded where | URL sent to customer (SMS/WhatsApp/handoff QR), PWA home screen | QR on card page, Apple pass barcode, Google pass barcode |
| Content | `base64url(32 random bytes)` from `crypto.randomBytes` | `BC1.` + `base64url(HMAC-SHA256(QR_DERIVATION_KEY_v, credential_id))` — 256 bits, no PII, not a URL |
| Stored | `HMAC-SHA256(TOKEN_PEPPER, token)` only | `HMAC-SHA256(TOKEN_PEPPER, token)` only |
| Re-displayable by server | **No** — shown once at issue/rotation | **Yes** — re-derived from `credential_id` + key in env, needed to render the card and rebuild wallet passes |
| Expiry | None; rotated on loss or request | None (static, so it works in wallet passes); rotated on regeneration |

Why derive the QR token instead of storing it: the card page and every wallet pass rebuild need the QR value, but the brief requires only hashes in the database. Deriving it from a key held outside the database (Railway secret, versioned by `key_version`) satisfies both: a database dump alone reveals no usable token.

**Flows**

- **Generation:** on customer creation, insert two `customer_credentials` rows (`card_link`, `qr`). Return the card link URL once, plus a *handoff QR* the staff tablet displays so the customer scans it with their own phone and lands on their card — no SMS cost required.
- **Resolution (scan):** dashboard scanner reads `BC1.…`, posts it to `POST /qr/resolve`; the API recomputes the hash and selects the credential **inside the tenant transaction**. Unknown, revoked, or other-tenant codes return the same `404 QR_NOT_FOUND`. A URL or anything not matching `^BC1\.[A-Za-z0-9_-]{43}$` returns `422` without a database lookup.
- **Visit confirmation:** resolution returns customer, progress and rewards only. A visit needs a separate `POST /visits` after staff pick services and press confirm (§13). Scanning twice does nothing.
- **Revocation and regeneration:** `credentials/rotate` sets old rows `revoked` and inserts new ones in one transaction (the partial unique index guarantees one active per kind), then enqueues wallet updates so passes show the new QR. Deactivating a customer revokes both.
- **Lost card / new phone (v1, staff-assisted):** the customer asks at the counter; staff find them by phone, rotate the card link and show the handoff QR. **v2 option:** self-service recovery by phone OTP over SMS/WhatsApp (cost and provider decision in §30).

**Abuse controls**

| Threat | Control |
| --- | --- |
| QR photographed and reused by someone else | Possession only identifies; a staff member confirms in person; cooldown blocks rapid repeat credits; staff UI shows the customer's name to check |
| Guessing tokens | 256-bit entropy; `qr/resolve` 60/min per member and 600/min per tenant; card endpoint 60/min per token, 300/min per IP; repeated 404s raise a security event |
| Staff fraud (fake visits for friends) | Every visit carries the staff member and branch; analytics flag members with abnormal visit rates; owner can void; audit log |
| Card link forwarded or leaked | Link shows first name, progress and QR only (no phone, no full name, no staff names); owner/customer can rotate |
| Token leaks via logs, referrers, analytics | Tokens redacted in pino; card pages send `Referrer-Policy: no-referrer`; no third-party scripts on the card app; Sentry URL scrubbing |
| Key compromise (`QR_DERIVATION_KEY`, `TOKEN_PEPPER`) | Keys versioned; rotation job re-issues QR credentials per tenant in batches and pushes wallet updates; card links stay valid only if the pepper is unchanged, so pepper rotation uses dual-hash lookup during a migration window |

**Optional hardening (not v1):** a rotating time-based QR on the card page (TOTP-style, 60 s) would defeat screenshots, but it cannot work in Apple/Google wallet passes, which need a stable barcode. Keep the static design unless fraud data justifies a separate "high-security" mode.

**Libraries:** `qrcode` to render SVG (server for passes, client for the card); `BarcodeDetector` + `@zxing/browser` to scan. No custom QR encoding.

## 15. Apple Wallet integration plan

BARBER CLUB issues all shops' passes under **one platform Pass Type ID** with per-pass branding, implements Apple's PassKit web service so devices can register, and pushes empty APNs notifications so devices fetch fresh passes. Passes are generated on demand from database state; no `.pkpass` files are stored.

**Prerequisites (external, start in Phase 1 — they gate production)**

| Item | Detail | Owner |
| --- | --- | --- |
| Apple Developer Program, **organization** enrollment | Annual fee; needs the legal entity and a D-U-N-S number; approval can take days to weeks | Business |
| Pass Type ID | e.g. `pass.<reverse-domain>.loyalty` | Engineering |
| Pass Type ID certificate | Generated from a CSR in the developer portal; has an expiry date that must be tracked and renewed before it lapses | Engineering |
| Apple WWDR intermediate certificate (G4) | Bundled in the signature chain | Engineering |
| Public HTTPS API domain | `webServiceURL` must be HTTPS with a valid certificate | Engineering |
| Real iPhone(s) for testing | The simulator does not exercise push updates reliably | QA |

**Pass design (`storeCard` style)**

| Pass part | Content | Source |
| --- | --- | --- |
| `organizationName`, `logoText`, `logo.png` | Shop name and logo | `tenants.name`, branding asset (falls back to BARBER CLUB logo) |
| `backgroundColor`, `foregroundColor`, `labelColor` | Shop colours | `tenants.branding` (only if `custom_branding` entitled; else platform palette) |
| `headerFields` | Progress "7 / 10" with `changeMessage` "Progress: %@" | Active cycle |
| `primaryFields` | Reward headline ("Free haircut available" or "3 visits to a free haircut") | Rewards + cycle |
| `secondaryFields` | Customer first name, member since | `customers` |
| `auxiliaryFields` | Available rewards count, nearest expiry | `rewards` |
| `backFields` | Shop address, phone, program terms, "Powered by BARBER CLUB" | `tenants`, program version |
| `barcodes[0]` | `PKBarcodeFormatQR`, message = QR scan token `BC1.…` | Derived (§14) |
| `locations` | Up to 10 branch coordinates for lock-screen relevance | `branches` (needs lat/lng columns, added in Phase 7) |
| `serialNumber` | Random UUID from `wallet_passes.serial_number` | Never the customer id |
| `authenticationToken` | `base64url(HMAC-SHA256(APPLE_PASS_AUTH_KEY, pass.id))`, 43 chars; only its hash is stored | Derived so every rebuilt pass carries the same token |
| `webServiceURL` | `https://api.DOMAIN/api/v1/wallet/apple` | Config |
| `voided` | `true` when the customer is deactivated | `wallet_passes.status` |

A progress strip image (filled/empty circles) is a v1.1 enhancement; it needs a server-side SVG-to-PNG renderer (`@resvg/resvg-js`).

**Generation and distribution**

1. Customer taps the official "Add to Apple Wallet" badge on the card page (shown only on iOS/macOS Safari and if the tenant is entitled).
2. `GET /public/card/{token}/wallet/apple` resolves the card, creates the `wallet_passes` row if missing, builds `PassContent` (provider-neutral, §17), and the Apple adapter signs it with `passkit-generator`.
3. Response `200`, `Content-Type: application/vnd.apple.pkpass`, `Cache-Control: no-store`; Safari shows the Add sheet.

**PassKit web service (Apple's fixed contract)**

| Call from device | Server behaviour |
| --- | --- |
| `POST /v1/devices/{device}/registrations/{passType}/{serial}` with `{pushToken}` | Verify `ApplePass` token (hash compare, constant time) against the pass found via `resolve_wallet_pass(serial)`; upsert `wallet_devices` (update push token); insert `wallet_registrations`; `201` new / `200` existing / `401` |
| `GET /v1/devices/{device}/registrations/{passType}?passesUpdatedSince={tag}` | Return serials registered to this device whose `last_updated_at` > tag, and `lastUpdated` = new tag (epoch ms string); `204` if none |
| `GET /v1/passes/{passType}/{serial}` | Verify token; if `If-Modified-Since` ≥ last update → `304`; else rebuild and return the signed pass with `Last-Modified` |
| `DELETE /v1/devices/{device}/registrations/{passType}/{serial}` | Verify token; delete registration; delete device row if it has no registrations left |
| `POST /v1/log` | Store truncated messages in logs (rate-limited) |

**Update protocol**

1. Loyalty engine commits a visit/redemption/expiry/rotation and enqueues `wallet.customer_changed` (§17).
2. Worker computes `PassContent`; if its hash differs from the stored one, it bumps `content_version` and `last_updated_at`.
3. For each registration, the Apple adapter sends an APNs request over HTTP/2: `POST https://api.push.apple.com/3/device/{pushToken}`, `apns-topic: {passTypeIdentifier}`, body `{}`, authenticated with the Pass Type ID certificate (TLS client certificate; Node's built-in `http2`). Pass updates use certificate-based APNs auth, not the token (`.p8`) method used for apps.
4. APNs `200` → log success. `410 Unregistered` → delete that registration. `429`/`5xx` → retry with backoff.
5. The device calls the "serials changed" endpoint, then fetches the new pass; iOS shows the `changeMessage` on the lock screen (e.g. "Free haircut unlocked").

**Removal and invalidation:** deactivation → pass rebuilt with `voided: true` + push; credential rotation → pass rebuilt with the new barcode + push; tenant archived → all passes voided in a batch job.

**Security**

- Signing certificate and key live only in Railway secrets (`APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM`, `APPLE_PASS_KEY_PASSPHRASE`, `APPLE_WWDR_PEM`) for the `api` and `worker` services; never in the repo, never sent to a browser, never logged.
- Pass endpoints resolve the tenant from the serial through the resolver, then work inside `withTenantTx`; a token for one pass can never read or update another pass or tenant.
- Device and push tokens are treated as secrets in logs.

**Certificate rotation:** a daily job reads the certificate's `notAfter` and alerts at 60, 30 and 7 days. Renewal: create a new certificate for the same Pass Type ID, deploy it as a new secret version, verify a test pass and a test push, then remove the old one. Existing passes keep working because the Pass Type ID is unchanged.

**Readiness statement:** the integration is not production-ready until organization enrollment, the Pass Type ID certificate and the production HTTPS domain exist, and an end-to-end push update has been verified on a physical iPhone.

## 16. Google Wallet integration plan

Use one BARBER CLUB issuer account, one **Loyalty Class per tenant** (branding and program name) and one **Loyalty Object per customer** (progress, rewards, QR). Objects are created server-side before the customer clicks "Save", so the save link only references an id, and later updates are plain REST `PATCH` calls that Google syncs to the device.

**Prerequisites (external, start in Phase 1)**

| Item | Detail |
| --- | --- |
| Google Pay & Wallet Console issuer account | Yields the `issuerId`; business profile must be completed |
| Publishing access | New issuers start in **demo mode**: only listed test accounts can save passes. Request publishing access with business details and screenshots; approval is a manual review |
| Google Cloud project | Enable the Google Wallet API; create a service account; add its email as a user in the Wallet Console |
| Service account key | JSON key stored as a Railway secret; rotate every 90 days or use keyless auth if the hosting allows it later |
| **Country availability (blocking question)** | Google Wallet app availability for Tunisian users must be tested on real Android devices with Tunisian Google accounts before Google Wallet is marketed as a launch feature. If unsupported, the PWA card remains the Android experience and the integration stays dormant behind the entitlement flag |
| Public image hosting | `programLogo` and hero images must be public HTTPS URLs (`assets.DOMAIN`) |

**Object model**

| Google resource | Id scheme | Key fields | Stored in |
| --- | --- | --- | --- |
| LoyaltyClass (per tenant) | `{issuerId}.tenant_{tenantUuidHex}` | `programName` = shop name, `issuerName`, `programLogo`, `hexBackgroundColor`, `locations`, `homepageUri`, `reviewStatus` | `wallet_provider_objects` |
| LoyaltyObject (per customer) | `{issuerId}.pass_{serialHex}` (random serial, never customer id or phone) | `classId`, `state` (`ACTIVE`/`INACTIVE`), `accountName` = first name, `accountId` = short member number, `loyaltyPoints` = visits "7 / 10", `secondaryLoyaltyPoints` = available rewards, `barcode` = `{type: QR_CODE, value: "BC1.…"}`, `textModulesData` = reward details and expiry | `wallet_passes.external_object_id` |

**Save flow**

1. Customer taps the official "Add to Google Wallet" button on the card page (Android/Chrome, tenant entitled).
2. `POST /public/card/{token}/wallet/google` ensures the class exists (insert or patch), inserts the object (`409 ALREADY_EXISTS` → patch instead), and records the `wallet_passes` row.
3. Server signs a JWT (RS256, service account key) with `iss` = service account email, `aud: "google"`, `typ: "savetowallet"`, `origins: ["https://card.DOMAIN"]`, `payload.loyaltyObjects: [{id}]`, and returns `https://pay.google.com/gp/v/save/{jwt}`. Signing uses Node `crypto` or `google-auth-library`; no extra JWT dependency needed.

**Update flow**

1. Worker receives `wallet.customer_changed`, builds `PassContent`, skips if the hash is unchanged.
2. Google adapter calls `PATCH https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/{objectId}` with changed fields, using an OAuth access token for scope `https://www.googleapis.com/auth/wallet_object.issuer` (cached until expiry).
3. Google propagates the change to the saved pass. To surface a visible alert on reward unlock, add an entry to the object's `messages` (Google decides notification delivery and limits frequency; do not rely on it as the only channel).
4. Branding changes patch the tenant's class; verify in Phase 8 whether class edits on an approved class re-enter review.

**Status management:** deactivated customer → object `state: INACTIVE`; credential rotation → new barcode value patched; tenant archived → all objects `INACTIVE` in a batch job.

**Errors and quotas**

| Response | Handling |
| --- | --- |
| `401/403` | Alert (credential or permission problem); job fails to dead-letter after 3 tries |
| `404` on patch | Object missing → re-insert from current content |
| `409` on insert | Already exists → patch |
| `429` / `5xx` | Exponential backoff (30 s, 2 m, 10 m, 1 h, 6 h) then dead-letter |
| `400` | Bug or invalid content; dead-letter immediately with payload for inspection |

Per-customer jobs use a singleton key so bursts collapse into one patch. Worker concurrency for the Google queue is capped (start at 5) to stay under API rate limits; confirm the project's quota in the Cloud console.

**Security:** the service account key exists only in `api` and `worker` secrets; it can only manage this issuer's wallet objects (no other GCP roles). Objects are addressed only through ids stored in tenant-scoped rows, so a request for tenant A can never patch tenant B's object.

**Readiness statement:** not production-ready until the issuer has publishing access, the Tunisia availability check passes, and an object update has been observed on a physical Android device.

## 17. Unified wallet architecture

The loyalty engine knows only one fact — "customer X of tenant T changed" — and enqueues it in its own transaction; the wallet module turns that into a provider-neutral `PassContent` and fans out to provider adapters asynchronously. A background job system is required: APNs and Google calls take 100 ms to seconds, fail transiently, and must never delay or roll back a visit.

```mermaid
flowchart TD
  A["Visit confirmed<br/>staff taps Confirm"] --> B["One DB transaction<br/>visit, cycle, reward, job"]
  B --> C["Job queued<br/>wallet.customer_changed"]
  C --> D["Build PassContent<br/>compare with last hash"]
  D -->|same hash| E["Stop<br/>nothing to send"]
  D -->|changed| F["Apple adapter<br/>APNs push to devices"]
  D -->|changed| G["Google adapter<br/>PATCH LoyaltyObject"]
  F --> H["iPhone fetches pass<br/>via PassKit web service"]
  G --> I["Google syncs pass<br/>to the saved card"]
  F -.->|error| R["Retry with backoff,<br/>then dead letter + alert"]
  G -.->|error| R
```

*A visit commits first; wallet updates follow asynchronously and never block it.*

The visit response returns as soon as the transaction commits; provider failures only delay the pass update and land in the dead-letter queue after retries, never touching loyalty data.

**Provider interface**

```ts
// modules/wallet/pass-content.ts — provider-neutral view model
interface PassContent {
  tenant:   { name: string; logoUrl?: string; colors: { bg: string; fg: string; label: string }; address?: string; phone?: string };
  customer: { firstName: string; memberNumber: string; memberSince: string };
  progress: { earned: number; required: number };
  rewards:  { available: number; nextExpiry?: string; headline: string };
  qrValue:  string;               // BC1.… (derived, never stored)
  status:   'active' | 'voided';
  locations: { lat: number; lng: number }[];
}

// modules/wallet/providers/wallet-provider.ts
interface WalletProvider {
  readonly id: 'apple' | 'google';
  ensureTenantResources(ctx: TenantCtx): Promise<void>;          // Google class; no-op for Apple
  createPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<PassArtifact>; // .pkpass bytes | save URL
  pushUpdate(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<UpdateResult>; // APNs push | PATCH object
  invalidate(ctx: TenantCtx, pass: WalletPassRow): Promise<void>;
}
```

**Jobs (pg-boss queues)**

| Queue | Enqueued by | Singleton key | Handler | Retry → dead letter |
| --- | --- | --- | --- | --- |
| `wallet.customer_changed` | Loyalty, customers, credentials (inside their transaction) | `tenantId:customerId` (collapses bursts) | Build `PassContent`; compare hash; for each active pass enqueue provider job | 3 × then `wallet.dead` |
| `wallet.apple.push` | `customer_changed` handler | `passId:contentVersion` | Bump `last_updated_at`; APNs push to every registration; prune `410` devices | 6 × exponential, then dead |
| `wallet.google.patch` | `customer_changed` handler | `passId:contentVersion` | `PATCH` LoyaltyObject (insert on `404`) | 6 × exponential, then dead |
| `wallet.tenant_changed` | Branding/name/address edits | `tenantId` | Patch Google class; enqueue `customer_changed` for all passes of tenant in batches of 500 | 3 × |
| `wallet.cert_check` | Cron daily | — | Apple certificate expiry alerts | — |

**Idempotency and ordering:** a provider job carries only ids; the handler re-reads current state and sends the latest content, so a late retry can never push stale data. `delivered_version` is updated only after success, and a job whose `contentVersion` is below `delivered_version` exits immediately. Every attempt writes `wallet_update_logs`.

**Dead-letter handling:** dead jobs appear in the super-admin "Wallet health" view (per tenant: failing passes, last error) with a "retry" action; an alert fires if more than 1% of wallet jobs in an hour are dead.

**Tenant isolation:** each job payload includes `tenantId`; the runner opens `withTenantTx` before touching any wallet row (§5). `wallet_devices` is the only global wallet table and is reachable only through registrations of a pass the caller already authenticated.

### Notifications (same job pipeline, separate event types)

Wallet updates are **service state** and always sent; customer messages are **communications** and are sent only with consent. They use different queues so marketing settings can never suppress a wallet update.

| Event | Recipient | Channel v1 | Channel later | Consent rule |
| --- | --- | --- | --- | --- |
| Customer registered (card link) | Customer | Handoff QR on screen | SMS / WhatsApp link | Transactional: allowed once, at the customer's request |
| Visit recorded | Customer | Wallet update only | — | No message |
| Reward unlocked | Customer | Wallet update (+ lock-screen change message) | WhatsApp/SMS | Message only if `marketing_consent_at` set for that channel and tenant enabled it |
| Reward expiring in 7 days | Customer | — | WhatsApp/SMS/email | Consent + tenant setting + entitlement `notifications` |
| Reward redeemed | Customer | Wallet update | — | — |
| Staff invitation, password reset, email verification | Staff | Email | — | Transactional |
| Trial ending, invoice issued, payment failed, renewal succeeded, status change | Owner | Email | WhatsApp | Transactional |

Design: `notifications.service.enqueue(event)` → checks tenant setting, entitlement, consent and quiet hours (21:00–09:00 tenant time) → inserts `notifications` row → job per channel adapter (`EmailChannel` first; `SmsChannel`, `WhatsAppChannel` behind the same interface). Templates are per locale (fr/ar/en), stored in code, rendered with tenant name. Every customer message includes an opt-out route (`PUT /public/card/{token}/consent`). WhatsApp requires Meta Business verification and pre-approved templates; SMS needs a local or international provider — both are decisions in §30. Tunisia's personal-data law (Organic Law 2004-63, supervised by INPDP) applies to customer messaging and data processing; legal review is required before launch.

## 18. SaaS onboarding workflow and tenant statuses

Onboarding is a resumable checklist stored on the tenant (`onboarding_step`); the owner can stop after any step and return to the same place. A tenant becomes operational only after a plan or trial is chosen and the loyalty program is activated.

1. **Register** — `POST /auth/register`; account exists but cannot create a shop yet.
2. **Verify email** — link valid 24 h, single use; resend limited to 3/h.
3. **Create barbershop** — name, slug (suggested from name), phone, city, timezone (default `Africa/Tunis`), language.
4. **Tenant record created** (status `pending`) in one transaction with: owner membership, a default branch ("Main"), a default service ("Haircut"), a draft loyalty program (10 visits → "Free haircut", no expiry), and an audit entry.
5. **Owner membership** — role `owner`, active.
6. **Business details** — address, logo, colours (colours only if entitled), services list.
7. **Plan or trial** — choose a plan; first tenant per owner email gets a trial (`trial_days` from plan, default 14). Status → `trial`.
8. **Loyalty rules** — threshold, reward, validity, eligible services, cooldown. Preview of the customer card.
9. **Invite staff** (optional) — emails + roles; can be skipped.
10. **Activate program** — validates rules; program `active`; dashboard opens on the scanner screen with a "register your first customer" prompt.

Abuse guards: one trial per owner email and per phone number; at most 3 `pending` tenants per user; pending tenants with no activity are archived after 30 days.

**Tenant status matrix**

```mermaid
stateDiagram-v2
  [*] --> pending: shop created
  pending --> trial: plan + trial chosen
  pending --> active: paid without trial
  pending --> archived: idle 30 d
  trial --> active: payment verified
  trial --> past_due: trial ended unpaid
  active --> past_due: renewal invoice unpaid
  active --> cancelled: cancel at period end
  past_due --> active: paid
  past_due --> suspended: grace over (7 d)
  suspended --> active: paid
  suspended --> cancelled: 30 d
  cancelled --> active: resubscribe
  cancelled --> archived: 30 d
  archived --> [*]: purged after 90 d
```

*Only a verified payment moves a shop back to active.*

The only ways back to `active` are `paid` and `resubscribe`, and each requires a verified payment; a `pending` shop that pays without a trial goes straight to `active`. The table gives what each status allows.

| Status | Entered when | Staff dashboard | Register customers / record visits / redeem | Customer card + wallet passes | Billing actions | Leaves to |
| --- | --- | --- | --- | --- | --- | --- |
| `pending` | Shop created | Onboarding only | No | Not issued | Choose plan/trial | `trial`, `active`, `archived` (30 d idle) |
| `trial` | Trial started | Full | Yes, within trial plan limits | Yes | Upgrade, pay | `active` (paid), `past_due` (trial ended unpaid) |
| `active` | Payment confirmed | Full | Yes | Yes | All | `past_due`, `cancelled` |
| `past_due` | Renewal invoice unpaid at period end, or trial ended | Full, with banner | Yes (grace period, default 7 days) | Yes | Pay | `active` (paid), `suspended` (grace over) |
| `suspended` | Grace expired, or platform action (abuse) | Read-only + billing page | **No** new customers/visits; existing rewards can still be redeemed (customers already earned them) | Card readable; passes stay valid but stop updating | Pay to reactivate | `active`, `cancelled` (after 30 d) |
| `cancelled` | Owner cancels (effective at period end) or 30 d suspended | Read-only + export, 30 days | No | Card shows "program ended"; passes voided | Reactivate (resubscribe) | `active`, `archived` |
| `archived` | 30 d after cancellation | No access (owner can request export via support) | No | Card link 404 | — | Purged 90 d later (two-person approval) |

Status changes happen only through `tenants.service.transition(from, to, reason, actor)`, which validates the transition table above, writes `status_changed_at`, audits, and enqueues side effects (wallet voiding, emails). Billing events drive automatic transitions (§19); platform staff can force `suspended` with a reason.

**Grace and retention defaults** (configurable in `platform/config`): grace 7 days; suspended-to-cancelled 30 days; cancelled read-only 30 days; archived-to-purge 90 days. The owner receives emails at each transition and 3 days before each deadline.

## 19. Subscription and billing architecture

Billing is built around **invoices**, not card-on-file auto-charges, because Tunisian merchants generally cannot use Stripe and local gateways are oriented to one-off payments. Each renewal issues an invoice with a payment link and accepts manual payment; activation happens only when the server verifies the payment, never from a browser redirect.

**Market constraints (Tunisia)**

| Constraint | Design consequence |
| --- | --- |
| TND is non-convertible; Stripe does not onboard Tunisian businesses | Provider-independent `PaymentProvider` interface; local gateway adapter; manual methods first-class |
| TND has 3 decimals (1 TND = 1000 millimes) | All amounts `bigint` minor units with currency exponent 3; formatting via `Intl.NumberFormat('fr-TN', {currency: 'TND'})` |
| Many small shops pay by bank transfer, cash or D17/postal transfer | `manual_transfer`, `manual_cash`, `manual_cheque` recorded by billing admins with a reference |
| Recurring card charges are not broadly available from local gateways | Renewal = new invoice + payment link emailed 7 days before period end; annual plans encouraged with a discount |
| Invoicing rules (VAT, stamp duty, sequential numbering) | Gapless invoice numbers, `tax_minor`, `stamp_duty_minor`, immutable `billing_snapshot`; **rates and obligations to confirm with a Tunisian accountant** (§30) |

**Gateway candidates** (choose one in Phase 9 after a sandbox spike; none is assumed):

| Provider | Why consider | Verify in spike |
| --- | --- | --- |
| Konnect | Tunisian gateway with a developer API, cards + wallet | Webhook authenticity model (expect: notification + server-side status fetch), fees, payout timing |
| Flouci | Tunisian fintech with merchant payment API | Same checks; sandbox quality |
| ClicToPay (SMT) | Bank card gateway used by Tunisian banks | Integration effort, bank contract requirements |
| Paymee | Local gateway | Same checks |

**Provider interface**

```ts
interface PaymentProvider {
  id: string;
  createPayment(inv: Invoice, returnUrl: string): Promise<{ providerRef: string; redirectUrl: string }>;
  verifyNotification(req: RawWebhook): Promise<{ eventId: string; providerRef: string } | null>; // signature check if offered
  fetchStatus(providerRef: string): Promise<{ status: 'pending'|'succeeded'|'failed'; amountMinor: number; currency: string }>;
  refund?(providerRef: string, amountMinor: number): Promise<void>;
}
```

**Payment confirmation (webhook) flow**

1. `POST /webhooks/payments/{provider}` stores the raw request in `payment_events` (unique `(provider, provider_event_id)` deduplicates) and returns `200` within 1 s.
2. Worker job verifies authenticity: provider signature if available, **and** always `fetchStatus(providerRef)` from the provider's API over TLS with our secret key. Amount and currency must match the invoice exactly.
3. In one transaction (platform pool, audited as `system`): lock the invoice, mark payment `succeeded`, invoice `paid`, extend `current_period_end`, set subscription `active`, transition tenant to `active` if it was `trial`/`past_due`/`suspended`.
4. The browser return URL only shows "payment processing" and polls `GET /billing/subscription`; it never changes state.
5. A reconciliation cron every 15 min calls `fetchStatus` for payments `pending` > 10 min, covering lost webhooks.

**Lifecycle**

| Event | Effect |
| --- | --- |
| Trial start | Subscription `trialing`, `current_period_end = trial_ends_at`, invoice drafted 3 days before end |
| Checkout | Invoice `open`; payment `pending`; redirect URL or bank details with invoice number as reference |
| Manual payment recorded | Billing admin enters amount, method, reference, date; same activation transaction as step 3 |
| Renewal | Cron issues next-period invoice 7 days before `current_period_end`; reminder emails at 7, 3, 0 days |
| Payment failure / unpaid at period end | Subscription and tenant `past_due`; `grace_ends_at = now + 7 d` |
| Grace expired | `suspended` (§18) |
| Upgrade | Takes effect immediately; prorated invoice for the remaining period (simple day-based proration) |
| Downgrade | At period end; blocked with `409 DOWNGRADE_EXCEEDS_USAGE` if usage exceeds new limits |
| Cancellation | `cancel_at_period_end = true`; at period end subscription `cancelled`, tenant `cancelled` |
| Refund | Billing admin only; provider refund if supported else manual; payment `refunded`/`partially_refunded`; credit note invoice with negative total (legal form to confirm) |

**Entitlements**

Effective entitlements = `plan_entitlements` of the live subscription's plan, overlaid with `subscriptions.entitlement_overrides`. Resolved once per request (cached in `req.ctx`) and enforced by `requireEntitlement(key)` and limit checks inside the creating transaction.

| Key | Type | Enforced at |
| --- | --- | --- |
| `customers_limit` | int | `POST /customers`, self sign-up, import (count of non-anonymized customers) |
| `staff_limit` | int | Invitations + membership activation |
| `branches_limit` | int | `POST /branches` |
| `custom_branding` | bool | Branding colours/logo on card and passes |
| `apple_wallet`, `google_wallet` | bool | Wallet endpoints and card buttons |
| `analytics_advanced` | bool | Retention, cohort, staff analytics endpoints |
| `notifications` | bool | Automatic customer messages |
| `export` | bool | Customer CSV export |

Plan names, prices and limits are data, seeded in migration 0010 and editable by super admins. Example only (pricing is a business decision): *Starter* (500 customers, 2 staff, 1 branch, no wallets), *Pro* (2,000 customers, 6 staff, 2 branches, Apple + Google wallets, custom branding), *Business* (unlimited customers, 15 staff, 5 branches, everything). A plan price change applies to new subscriptions; existing ones keep their snapshot price until renewal notice rules are decided.

## 20. Barbershop dashboard specification

The dashboard (`app.DOMAIN`) is designed tablet-first for the counter and fully usable on a phone; the scanner is the default landing screen for barbers, the KPI dashboard for owners and managers.

| Section | Contents | Roles | Main APIs |
| --- | --- | --- | --- |
| Dashboard | KPI tiles: total customers, new customers (period), visits today, visits this month, available rewards, redeemed rewards (period), 90-day retention; visits trend (30 days); recent activity feed (visits, redemptions, new customers, voids) | Owner, manager; barber sees own visits today | `analytics/overview`, `analytics/visits`, `audit` (filtered) |
| QR Scanner | Camera scanning, manual search fallback, customer card with progress and rewards, service picker, confirm visit, redeem reward | All | `qr/resolve`, `customers?q=`, `visits`, `rewards/:id/redeem` |
| Customers | Searchable list (name, phone digits), filters (status, inactive > N days, has available reward), add customer, profile (details, progress, cycles, visits, rewards, wallet status), edit, rotate QR/card link, deactivate, export | All read; actions per §6 | `customers*`, `credentials/rotate`, `exports` |
| Visits | Log with date range, branch, staff and status filters; service and staff columns; void with reason (shows recalculation preview before confirming) | All read; void per §6 | `visits`, `visits/:id/void` |
| Rewards | Tabs: available, redeemed, expired, cancelled; expiring-soon filter; redeem and cancel actions; redemption history with staff and branch | All read; cancel owner/manager | `rewards` |
| Loyalty settings | Threshold, reward name/description, validity, eligible services, cooldown, version history, card preview; program pause/resume | Owner (manager if granted) | `loyalty/program*` |
| Services and branches | Service catalog; branches with address and map pin | Owner/manager; branches owner | `services`, `branches` |
| Branding | Logo upload, colours, live preview of card and passes | Owner | `PATCH /t/{slug}`, uploads |
| Staff | Members list with role, branches, last active; invite; change role; suspend/remove; per-member activity (visits, redemptions, voids) | Owner; manager for barbers | `members`, `invitations`, `analytics/staff` |
| Subscription | Current plan, status, period end, usage bars vs limits, change plan, pay invoice, cancel/resume, invoices (PDF), payment history | Owner | `billing/*` |
| Audit log | Filterable list of security-relevant actions | Owner, manager | `audit` |

**Scanner flow (the most-used screen)**

1. Camera opens immediately (permission prompt on first use); a large "Search customer" button sits under the viewfinder for customers without a phone.
2. Scan → `qr/resolve` → customer panel: first and last name (to confirm identity verbally), progress "7 / 10", available rewards, cooldown warning if within the window.
3. Staff tick services performed (defaults to the last-used service) → **Confirm visit**. The button generates an `Idempotency-Key` when the panel opens and disables itself while the request runs.
4. Success screen: new progress with a short animation; if a reward was unlocked, a prominent "Reward unlocked" state with a "Redeem now" option.
5. If the customer has an available reward, "Redeem" is shown separately with a confirm step; redemption and visit are independent actions.
6. Errors use plain language: "Already counted a visit 12 minutes ago" (cooldown), "This code is no longer valid — search by phone" (revoked/unknown).

### Tenant analytics and reporting

All metrics are computed with SQL over the operational tables, filtered by `tenant_id` and a time range in the tenant's timezone. Expected volume (hundreds of tenants × tens of visits per day) does not justify a warehouse; add a nightly `tenant_daily_stats` rollup only if p95 for analytics endpoints exceeds 500 ms.

| Metric | Definition |
| --- | --- |
| Customer acquisition | Customers created per day/week/month, by source |
| Active customers | Customers with ≥ 1 confirmed visit in the last 60 days |
| Returning customers | Customers with ≥ 2 confirmed visits in the period |
| Visit frequency | Median days between consecutive visits per customer (last 180 days) |
| Visit trend | Confirmed visits per bucket, by branch and service |
| Rewards generated / redeemed / redemption rate | Rewards issued in period; redeemed in period; redeemed ÷ (redeemed + expired) for rewards whose outcome is known |
| Cycle completion | Completed cycles ÷ cycles started, for cycles started ≥ 90 days ago |
| Inactive customers | No visit in N days (default 45), list exportable for win-back |
| Retention (90-day) | Of customers with a visit in days 91–180 ago, share with a visit in the last 90 days |

Supporting indexes are already defined in §9 (`visits_timeline`, `visits_customer`, `customers_inactive`, `rewards_customer`). Advanced metrics (retention, frequency, staff) require `analytics_advanced`.

## 21. Super Admin specification

The admin console (`admin.DOMAIN`) is a separate app with its own `scope=platform` sessions, mandatory TOTP, 8-hour absolute session lifetime and 30-minute idle timeout. It reads tenant data through the `bc_platform` pool, and every request that touches a specific tenant writes an audit row before returning.

| Module | Contents | Permission |
| --- | --- | --- |
| Platform overview | Tenant counts by status, MRR, new subscriptions, cancellations, churn, failed payments, wallet health, error rate | `platform:analytics` |
| Tenants | Search by name/slug/owner email/phone; filters by status, plan, created date, trial ending | `platform:tenants:read` |
| Tenant detail | Profile, owner(s), staff count, usage vs limits, subscription, invoices, status history, wallet health, recent audit; support data view (customers, visits) behind a reason prompt | read / `tenant_data:read` |
| Activation and suspension | Transition buttons following §18 table, reason required, owner notified | `platform:tenants:status` |
| Subscriptions | Change plan, extend trial, entitlement overrides (with expiry date), cancel | `platform:billing` |
| Plans and entitlements | Create/retire plans, set prices per interval, edit entitlement map (validated against the known key registry) | `platform:plans` |
| Payments and invoices | All invoices; record manual payment; failed and pending payments queue; refunds; raw `payment_events` viewer | `platform:billing` |
| Revenue analytics | MRR trend, revenue by plan, ARPA, collections vs invoiced | `platform:analytics` (revenue hidden from support) |
| Customer support | Resend owner invitation/verification, reset owner MFA (with identity check checklist), view tenant audit log | `platform:support_actions` |
| Platform users | Invite platform staff, assign roles, force MFA reset, deactivate | `platform:users` |
| Audit logs | Platform-wide, filter by actor, tenant, action | `platform:audit` |
| Platform configuration | Grace/retention durations, default trial days, feature flags, Apple certificate expiry, Google issuer status, maintenance banner | `platform:config` |

**Safeguards:** support data views mask phone numbers by default (reveal per record, audited); purge requires a second super admin to approve within 24 h; no platform role can create visits, rewards or customers; the platform pool is never used by tenant routes (enforced by module import lint rule).

### Platform analytics definitions

| Metric | Definition |
| --- | --- |
| Total / active / trial / paid tenants | Count by `tenants.status`; paid = `active` or `past_due` with at least one paid invoice |
| MRR | Sum over live paid subscriptions of monthly-normalized price (annual ÷ 12), in TND, excluding trials and 100%-discount overrides |
| New subscriptions | First paid invoice in period |
| Cancellations | Subscriptions moved to `cancelled` in period |
| Logo churn | Paid tenants lost in period ÷ paid tenants at period start |
| Revenue churn | MRR lost from cancellations and downgrades ÷ MRR at start |
| Failed payments | Payments `failed` + invoices past due in period |

Computed by SQL on the platform pool; a nightly `platform_daily_metrics` snapshot table is added in Phase 10 so historical MRR is preserved even when subscriptions change later.

## 22. Customer PWA specification

The card app (`card.DOMAIN`) is one fast page per customer, opened from a secret link, with no login and no install required; installing it to the home screen and adding wallet passes are optional extras.

| Page / element | Content | Notes |
| --- | --- | --- |
| Card (`/c/{token}`) | Shop logo and name in tenant colours; customer first name; large QR (`BC1.…`) with "Show this at the counter"; progress ring or dots "7 of 10 visits"; next reward name | QR rendered client-side as SVG; brightness hint for scanning |
| Rewards | Available rewards with expiry date; redeemed history (last 10) | Redemption happens only at the counter |
| Visit history (`/c/{token}/history`) | Date, branch, services | No staff names, no prices |
| Shop info | Address with map link, phone (tap to call), opening hours (v1.1) | From tenant profile |
| Wallet buttons | Official "Add to Apple Wallet" (iOS/macOS) and "Add to Google Wallet" (Android) badges | Shown only if tenant entitled and platform detected |
| Consent | Toggle for offers by WhatsApp/SMS/email | Writes consent with timestamp |
| Self sign-up (`/j/{tenantSlug}`) | Name, phone, consent checkbox, Turnstile captcha | Only if shop enabled self sign-up |

**Performance targets:** initial JS ≤ 90 KB gzip, LCP < 1.5 s on a mid-range Android over 4G, one API call to render the card. Fonts: system stack (Arabic + Latin) to avoid font downloads.

**PWA behaviour:** per-tenant dynamic manifest (`/c/{token}/manifest.webmanifest`) so the home-screen icon and name are the shop's; `start_url` is the card URL. The service worker caches the shell and the **last successful card response**, so the QR still shows offline (useful in shops with weak signal). Cached data is cleared when the API returns `404` for the token.

**Token handling:** the token is in the URL path (needed for bookmarks and home-screen launch). Mitigations: `Referrer-Policy: no-referrer`, no third-party scripts or analytics, `Cache-Control: private, no-store` on API responses, `X-Robots-Tag: noindex`, and Sentry URL scrubbing. When the owner or customer rotates the link, the old URL shows "This card link was replaced — ask the shop for your new link".

**Lost-card recovery:** v1 is staff-assisted (rotate + handoff QR, §14). v2 adds "Find my card": phone number → OTP via WhatsApp/SMS → new card link; rate-limited 3/hour per phone, and the same phone in another shop is never revealed.

**Multi-shop customers:** a person with cards at three shops has three independent links and home-screen icons. No cross-shop view in v1 (product decision; keeps tenant data isolated).

## 23. UI/UX design plan

The interface is designed around two moments that must be fast: a barber confirming a visit in under 10 seconds with one hand, and a customer opening their QR in under 2 seconds. Everything else is secondary.

**Principles**

- **Counter-first:** scanner reachable in one tap from anywhere; touch targets ≥ 48 px; confirm buttons at thumb height on phones; no hover-only actions.
- **Bilingual from day one:** French and Arabic with full RTL mirroring (logical CSS properties, mirrored icons where directional); numerals in Western Arabic digits by default; English optional.
- **Plain status language:** progress always shown as "7 of 10" plus a visual; errors say what to do next.
- **Tenant branding only where customers look:** card app and wallet passes take tenant colours/logo; staff dashboard keeps BARBER CLUB styling for consistency and support.
- **Accessibility:** WCAG 2.2 AA — colour contrast checked against tenant colours (the branding editor rejects colour pairs below 4.5:1), focus rings, screen-reader labels on QR ("Your member QR code"), reduced-motion support.
- **Safe destructive actions:** void, cancel reward, deactivate, rotate credentials require a reason and a confirm dialog that states the consequence ("This removes 1 visit; the customer will have 6 of 10").

**Design system (`packages/ui`)**

| Layer | Content |
| --- | --- |
| Tokens | Colour (neutral, brand, success/warning/danger), spacing scale (4 px base), radius, type scale, shadows; CSS variables with light/dark |
| Primitives | Radix-based Dialog, Sheet, Dropdown, Tabs, Toast, Tooltip |
| Components | Button, Input, PhoneInput (+216 default), Select, DataTable (virtualized), StatCard, ProgressDots, QRCode, EmptyState, Banner (tenant status), Badge |
| Patterns | Search-as-you-type list, master/detail profile, confirm-with-reason dialog, upgrade prompt for `402` responses |

**Key screens to prototype before Phase 6** (low-fidelity first, then tested with 2–3 real barbershops): scanner + confirm visit; customer profile; loyalty settings with live card preview; onboarding wizard; customer card on a small Android phone in Arabic; subscription page with usage bars.

**Navigation:** desktop/tablet — left sidebar (Dashboard, Scanner, Customers, Visits, Rewards, Settings group, Staff, Subscription); phone — bottom bar (Scanner, Customers, Rewards, More) with the scanner centred.

## 24. Security assessment

The highest risks are cross-tenant leakage, staff-side loyalty fraud and loss of signing or payment secrets; each has at least two independent controls and an automated test. Ratings: L = likelihood, I = impact (H/M/L) before mitigation.

| Threat | L / I | Mitigations | Automated test |
| --- | --- | --- | --- |
| Cross-tenant data leakage | M / H | Membership-derived tenant context; explicit `tenant_id` filters; forced RLS with fail-closed setting; composite FKs; separate platform pool | Isolation suite over every route and table; catalog check for forced RLS; "no context = zero rows" test |
| Broken object-level authorization (IDOR) | H / H | All ids are looked up inside the tenant transaction; `404` for invisible objects; UUIDs (not sequential) | For each `/:id` route, request another tenant's id → `404` |
| QR token theft | M / M | QR identifies only; staff confirm in person; cooldown; separate card-link secret; rotation | Resolve revoked/other-tenant QR → `404`; no visit without confirm call |
| QR replay | M / M | Idempotency keys; cooldown window; audit per visit | Replay same request → same response, one row |
| Duplicate visits | H / M | Customer row lock + cooldown + idempotency | 20 parallel requests → exactly 1 credited visit (cooldown > 0) |
| Duplicate reward redemption | M / H | Conditional update on `status='available'`; unique reward per cycle | 20 parallel redemptions → 1 success, 19 `409` |
| Credential compromise (staff) | M / H | Argon2id; breached-password check (k-anonymity range API or local list); optional TOTP for owners, mandatory for platform; session revocation on password reset and role change | Login with breached password rejected; revoked session `401` |
| Password attacks | H / M | Per-account and per-IP rate limits; progressive lockout (5 fails → 15 min); uniform error messages; Turnstile after 3 failures | Lockout and rate-limit tests |
| Session hijacking | L / H | Opaque random session id (256-bit), stored hashed; HttpOnly, Secure, SameSite=Lax; rotation on login and privilege change; idle and absolute expiry; HSTS | Cookie flag assertions; session id changes after login |
| SQL injection | L / H | Kysely parameterized queries; raw `sql` template tags only (no string concatenation); lint rule bans `sql.raw` outside migrations | Static lint; fuzz search/filter params |
| XSS | M / H | React escaping; no `dangerouslySetInnerHTML`; tenant branding limited to validated colours and re-encoded images; strict CSP (`default-src 'self'`, no inline scripts) on all apps | CSP header test; branding validator tests with script payloads |
| CSRF | M / M | SameSite=Lax + `X-CSRF-Token` + `Origin` allow-list on non-GET; CORS restricted to own origins with credentials | Request without token or foreign Origin → `403` |
| Payment webhook spoofing | M / H | Raw event stored, then verified by signature (if offered) **and** server-side status fetch; amount/currency match; idempotent processing | Forged webhook does not activate; replayed event processed once |
| Apple signing key compromise | L / H | Secrets only in Railway env for api/worker; restricted dashboard access; no logs; documented revocation and re-issue runbook | Secret scanning in CI (gitleaks) |
| Google service account compromise | L / M | Key has only Wallet issuer permission; 90-day rotation; alert on unusual API volume | Secret scanning |
| Unauthorized staff access | M / M | Removal revokes sessions; branch scoping; audit of sensitive actions; owner sees staff activity | Removed member's session `401` within one request |
| Privileged platform misuse | L / H | MFA, reason header, per-call audit, purge two-person rule, no tenant write powers | Platform route without MFA/reason → `403`; audit row exists |
| Data loss | L / H | Managed backups + PITR; daily logical dump to separate storage; no hard deletes of business data | Monthly restore drill (§26) |
| Backup restoration failure | M / H | Scheduled restore into a scratch database with row-count and checksum checks | Automated monthly restore job reports pass/fail |
| Dependency supply chain | M / H | Lockfile, `npm audit` + Dependabot/Renovate, minimal dependencies, pinned GitHub Actions | CI fails on high-severity advisories |
| Abuse of public endpoints (sign-up spam, enumeration) | H / L | Turnstile, rate limits, uniform responses for existing phones/emails | Enumeration tests |

**Baseline controls:** `helmet` security headers; TLS everywhere (Vercel/Railway managed); secrets only in environment variables validated at boot; PII-redacting logs; encrypted TOTP secrets (AES-256-GCM, key in env); request size limits (100 KB JSON, 1 MB uploads); image uploads re-encoded server-side; dependency and secret scanning in CI; an annual external penetration test before scaling beyond the first cohort of tenants.

**Privacy:** collect the minimum (name, phone; email optional); purpose limitation per tenant; customer anonymization path; data processing agreement template for tenants (BARBER CLUB is processor, the shop is controller); INPDP declaration and legal review in Tunisia before launch (§30).

## 25. Testing strategy

Tests run against a **real PostgreSQL** (Testcontainers locally, a service container in GitHub Actions) connected as `bc_app`, because RLS, constraints and locking cannot be faked with mocks. Tooling: Vitest (unit + integration), Supertest (HTTP), fast-check (property tests), Playwright (E2E), k6 (load, Phase 11).

| Level | Scope | Examples | Gate |
| --- | --- | --- | --- |
| Unit | Pure functions | Loyalty engine: `creditsFor`, `applyVisit`, `rewardFor`, `replayTail` (incl. rule change between cycles); reward expiry dates in tenant timezone; QR token format/derivation; entitlement merge; proration; TND formatting | Every PR; engine coverage ≥ 95% lines |
| Property | Engine invariants | Random sequences of visits/voids/redemptions/rule changes → credits conserved, ≤ 1 active cycle, 1 reward per completed cycle, settled cycles unchanged | Every PR (200 runs), nightly (10,000 runs) |
| Integration | Service + DB + HTTP | Tenant registration + onboarding transaction; customer creation with duplicate phone (same tenant `409`, other tenant OK); visit registration; reward redemption; void cases A/B/C; Apple `.pkpass` creation (signature verifies with test cert, manifest hashes match); Google object insert/patch against a recorded HTTP fake; payment webhook processing with fake provider | Every PR |
| Security | Authorization boundaries | Cross-tenant matrix over all routes; RLS raw-SQL suite; RBAC matrix generated from §6 (every role × permission); QR abuse (malformed, revoked, other tenant, rate limit); webhook forgery and replay; platform routes without MFA/reason; CSRF and CORS | Every PR, merge-blocking |
| Concurrency | Locks and constraints | 20 parallel visit requests (same/different keys); 20 parallel redemptions; visit vs void race; two wallet jobs for one customer (singleton collapse, no stale push); deadlock-free lock order under load | Every PR (fast), nightly (high iteration) |
| Contract | Apple PassKit web service | Request/response shapes and status codes per Apple's spec; `If-Modified-Since` / `304`; `passesUpdatedSince` tags | Every PR |
| E2E (Playwright) | Full user journeys | Owner signs up → verifies email → creates shop → configures loyalty → invites barber; barber registers customer → customer opens card → staff scans QR (camera mocked with an image) → 10 visits → reward unlocked → redeemed; wallet pass download returns `.pkpass`; Google save link generated; subscription renewal via fake provider → tenant `active`; suspended tenant cannot record visits | On merge to main + nightly |
| Manual device tests | What automation cannot cover | Adding and updating passes on a physical iPhone and Android phone; camera scanning on iOS Safari and Android Chrome; Arabic RTL on small screens | Before each release touching card/wallet/scanner |
| Load (Phase 11) | Capacity | 50 visits/s sustained across 200 tenants; p95 visit API < 300 ms; wallet queue drains within 2 min | Before launch |

**Test data:** factories create a full tenant (owner, barber, branch, services, program) in one call; every integration test runs in its own tenant (or a transaction rolled back at the end) so tests can run in parallel. External providers (APNs, Google, payment gateway, email) are behind adapters with in-memory fakes in tests and sandbox credentials in staging.

## 26. Infrastructure and deployment plan

Three environments (local, staging, production) with identical topology: three static Vercel projects and a Railway project in the EU West region (closest to Tunisia) containing `api`, `worker` and PostgreSQL. No deployment configuration exists today, so all of it is created in Phase 1.

| Concern | Plan |
| --- | --- |
| Frontend | 3 Vercel projects from the monorepo (root dirs `apps/web`, `apps/admin`, `apps/card`); preview deploy per PR; only `VITE_API_URL`, `VITE_SENTRY_DSN`, `VITE_TURNSTILE_SITE_KEY` exposed to bundles |
| Backend | One Docker image (multi-stage, Node 22 slim, non-root user); Railway services `api` (`node dist/server.js`, health check `/healthz`) and `worker` (`node dist/worker.js`, no public domain) |
| PostgreSQL | Railway Postgres 17+ with scheduled backups for v1; **decision point:** move to a managed provider with point-in-time recovery (e.g. Neon, Supabase, Crunchy Bridge, AWS RDS) before paid launch if Railway's backup guarantees are insufficient |
| Migrations | Railway pre-deploy command `node dist/migrate.js` as `bc_owner`; app services connect as `bc_app`/`bc_platform`; deploy aborts if migration fails |
| Domains and TLS | `app.`, `admin.`, `card.` on Vercel; `api.` on Railway; `assets.` on object storage CDN; managed certificates; HSTS preload after stabilization |
| Wallet certificates | Apple cert/key/WWDR as Railway secrets for `api` and `worker` only; expiry monitored daily |
| Google service account | JSON key as a Railway secret (`api`, `worker`); 90-day rotation |
| Payment secrets | Gateway keys as Railway secrets; webhook URL per environment; sandbox keys in staging only |
| Background workers | `worker` service, concurrency per queue configured in code; scale to 2 replicas for availability (pg-boss handles concurrent consumers safely) |
| Scheduled jobs | pg-boss cron in the worker: reward expiry (hourly), expiring-soon (daily 10:00 Africa/Tunis), renewal invoices (daily), payment reconciliation (15 min), usage snapshots (daily), audit partition creation (monthly), retention purges (nightly), cert check (daily), backup dump (daily) |
| Backups | Provider backups + daily `pg_dump` (custom format, encrypted with age/GPG) to separate object storage, 7 daily / 4 weekly / 12 monthly; monthly automated restore test |
| Logging | pino JSON to stdout → Railway logs; optional log drain (Better Stack or Axiom) for 30-day retention and search |
| Monitoring | Uptime checks on `/healthz` (process) and `/readyz` (DB + queue lag); alerts on 5xx rate > 1%, p95 > 1 s, queue lag > 5 min, dead-letter growth, cert expiry |
| Error tracking | Sentry for api, worker and three frontends; release tagging with commit SHA; PII scrubbing |
| CI/CD | GitHub Actions: install → lint → typecheck → unit → integration + security + concurrency (Postgres service) → build → gitleaks + `npm audit`. Merge to `main` deploys staging automatically; production deploy on a version tag with manual approval |
| Rollback | Frontend: Vercel instant rollback. Backend: redeploy previous Railway deployment. Database: migrations are expand/contract so the previous app version runs on the new schema; data incidents restore to a new database from backup/PITR and are reconciled, never restored over production blindly |

**Environment variables (backend)**

| Variable | Purpose | Services |
| --- | --- | --- |
| `DATABASE_URL_APP`, `DATABASE_URL_PLATFORM`, `DATABASE_URL_OWNER` | Role-specific connections (owner only for migrate) | api, worker / api / pre-deploy |
| `SESSION_SECRET`, `CSRF_SECRET` | Cookie signing, CSRF tokens | api |
| `TOKEN_PEPPER_V1`, `QR_DERIVATION_KEY_V1`, `APPLE_PASS_AUTH_KEY_V1`, `MFA_ENCRYPTION_KEY` | Token hashing, QR derivation, pass auth derivation, TOTP secret encryption | api, worker |
| `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID`, `APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM`, `APPLE_PASS_KEY_PASSPHRASE`, `APPLE_WWDR_PEM` | Pass signing and APNs | api, worker |
| `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SA_JSON` | Google Wallet | api, worker |
| `PAYMENT_PROVIDER`, `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET` | Gateway | api, worker |
| `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM` | Transactional email | worker |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `ASSETS_BASE_URL` | Logos, pass images, exports, backups | api, worker |
| `TURNSTILE_SECRET` | Captcha verification | api |
| `SENTRY_DSN`, `LOG_LEVEL`, `APP_ORIGINS`, `PUBLIC_API_URL`, `CARD_BASE_URL` | Observability, CORS, URLs | api, worker |

All variables are parsed by a Zod schema at boot; the process exits on a missing or malformed value. `.env.example` lists names only; real values never enter the repository.

## 27. Development roadmap

Eleven phases, roughly 28 person-weeks for one experienced full-stack developer or about 16–18 calendar weeks for two working in parallel after Phase 5. Estimates are rough and exclude external approval waiting time (Apple, Google, payment gateway contract), which is why those applications start in Phase 1.

**Critical path:** P1 → P2 → P3 → P4 → P5 → P6 → P11. **Parallel after P5** (once the `wallet.customer_changed` event contract is frozen): P7 Apple and P8 Google wallets; P9 admin/subscriptions; P10 payments/notifications/analytics (P10 payments depends on P9 billing models).

```mermaid
flowchart LR
  P1["P1 Foundation<br/>1.5 wk"] --> P2["P2 Tenancy: RLS, auth<br/>2.5 wk"] --> P3["P3 Onboarding, RBAC<br/>2 wk"] --> P4["P4 Customers, QR<br/>2 wk"] --> P5["P5 Loyalty engine<br/>3 wk"]
  P5 --> P6["P6 Dashboard + card PWA<br/>4 wk"] --> P11["P11 Hardening + launch<br/>2.5 wk"]
  P5 --> P7["P7 Apple Wallet<br/>2.5 wk"] --> P8["P8 Google Wallet<br/>2 wk"] --> P11
  P5 --> P9["P9 SaaS admin + billing<br/>3 wk"] --> P10["P10 Payments, notifications, analytics<br/>3 wk"] --> P11
  X(["External approvals started in P1:<br/>Apple enrollment, Google publishing, gateway contract"]) -.->|gates| P7 & P8 & P10
```

*After the loyalty engine (P5), three lanes run in parallel to launch. Dotted links mark phases gated by an external approval.*

P8 reuses the wallet module built in P7, and P10 needs P9's billing tables; everything converges on P11. Effort figures are for one developer per lane.

### Phase 1 — Architecture foundation (S, ~1.5 weeks)

- **Objectives:** a deployable empty skeleton with every convention fixed.
- **Backend:** monorepo (npm workspaces), TypeScript strict, Express 5 app with error handler, request id, pino, Zod env, `/healthz` `/readyz`; Dockerfile; worker entry with pg-boss.
- **Frontend:** three Vite + React 19 apps with Tailwind, `packages/ui` tokens, `packages/api-client`, i18n scaffold (fr/ar, RTL).
- **Database:** Postgres locally (Docker Compose) with the four roles; Kysely + migrator wired; migration 0001.
- **Integration:** start Apple Developer organization enrollment, Google Wallet issuer account, payment gateway merchant applications, domain purchase.
- **Infra:** GitHub repo, Actions CI (lint, typecheck, test, build, gitleaks), Vercel projects, Railway staging.
- **Dependencies:** answers to §30 items 1–4.
- **Risks:** decision churn on tooling → mitigate with ADRs in `docs/adr`.
- **Acceptance:** PR to `main` deploys staging api/worker/web/admin/card; `/readyz` green; CI enforces lint and tests.
- **Testing:** CI pipeline with a Postgres service container runs a smoke test.

### Phase 2 — Multi-tenant database, isolation and authentication (M, ~2.5 weeks)

- **Objectives:** secure identity and tenant isolation before any business data exists.
- **Backend:** register, verify email, login/logout, sessions, CSRF, password reset, TOTP; `withTenantTx`, `resolveTenant`, `requirePermission`; audit service; rate limiter; email adapter (transactional provider).
- **Frontend:** auth screens in web and admin; session bootstrap via `/auth/me`.
- **Database:** migrations 0002–0004 (identity, tenancy core, audit), `enable_tenant_rls`, resolver functions.
- **Dependencies:** P1.
- **Risks:** RLS misconfiguration → catalog test + isolation suite from day one.
- **Acceptance:** isolation suite passes for all tenant tables; queries without context return zero rows; sessions revoke instantly; lockout works.
- **Testing:** unit (password, tokens), integration (auth flows), security (RLS, CSRF, rate limits).

### Phase 3 — Tenant onboarding and RBAC (M, ~2 weeks)

- **Objectives:** an owner can create and configure a shop and invite staff.
- **Backend:** onboarding endpoints, tenant profile, branches, services, invitations, memberships, permission bundles, tenant status machine (statuses only; billing later), logo upload.
- **Frontend:** onboarding wizard, settings pages (business, branches, services), staff management.
- **Database:** invitations, membership branches, services; status transition audit.
- **Dependencies:** P2.
- **Risks:** permission sprawl → single source in `packages/contracts/permissions.ts`.
- **Acceptance:** end-to-end onboarding to `trial` (trial granted without payment for now); RBAC matrix test generated from §6 passes; last-owner protection works.
- **Testing:** RBAC matrix, invitation token expiry, onboarding transaction atomicity.

### Phase 4 — Customer management and QR infrastructure (M, ~2 weeks)

- **Objectives:** shops can register, find and manage customers; every customer has working credentials.
- **Backend:** customers CRUD, search (trigram + phone digits), duplicate phone handling, deactivate/anonymize, credentials issue/rotate, `qr/resolve`, card-link resolver, export job.
- **Frontend:** customer list, profile, add customer with handoff QR; minimal card page in `apps/card` showing QR.
- **Database:** migration 0005.
- **Dependencies:** P3.
- **Risks:** search performance → GIN index with `tenant_id` included; test on 50,000 customers per tenant.
- **Acceptance:** same phone allowed across tenants, rejected within a tenant; rotated QR stops resolving; card link shows correct shop; QR payload contains no PII.
- **Testing:** token unit tests, cross-tenant QR resolution `404`, rate-limit tests, search query plan check.

### Phase 5 — Loyalty engine, cycles, visits and rewards (L, ~3 weeks)

- **Objectives:** correct, concurrent-safe loyalty accounting.
- **Backend:** pure engine; program versions; record visit, redeem, cancel, void with recalculation; idempotency middleware; reward expiry cron; job enqueue of `wallet.customer_changed` (handler is a no-op logger until P7).
- **Frontend:** loyalty settings with preview; visit and reward actions wired into the profile (scanner UI comes in P6).
- **Database:** migrations 0006–0008.
- **Dependencies:** P4.
- **Risks:** edge cases in voids → property tests and explicit case A/B/C table; rule changes → immutable versions.
- **Acceptance:** all §13 invariants hold under property tests; 20-way concurrency tests pass; no frontend-supplied counts accepted anywhere.
- **Testing:** unit + property + concurrency + integration for every transaction.

### Phase 6 — Barbershop dashboard and customer PWA (L, ~4 weeks)

- **Objectives:** a shop can run its loyalty program daily on real devices.
- **Frontend:** scanner (BarcodeDetector + zxing fallback), dashboard KPIs, customers/visits/rewards sections, audit view, responsive navigation; card PWA (manifest, service worker, offline last card, history, rewards, consent, self sign-up).
- **Backend:** analytics overview/visits endpoints, public card endpoints, self sign-up with Turnstile.
- **Dependencies:** P5; UX prototypes tested with 2–3 shops.
- **Risks:** camera quirks on iOS Safari → manual search fallback, early device testing.
- **Acceptance:** confirm-visit flow under 10 s on a mid-range Android; card LCP < 1.5 s on 4G; Arabic RTL screens reviewed by a native speaker.
- **Testing:** Playwright journeys, visual checks in fr/ar, device matrix (iPhone Safari, Android Chrome).

### Phase 7 — Apple Wallet (M, ~2.5 weeks)

- **Objectives:** customers add and receive live updates on Apple Wallet passes.
- **Backend:** wallet module skeleton (`PassContent`, provider interface, jobs), Apple adapter (passkit-generator), PassKit web service, APNs over HTTP/2, cert expiry job; branch coordinates.
- **Frontend:** "Add to Apple Wallet" button; wallet status on customer profile.
- **Database:** migration 0009 (wallet tables).
- **Integration:** Pass Type ID + certificate (requires enrollment from P1).
- **Dependencies:** P5 event contract; P6 card page.
- **Risks:** enrollment delays → develop against a personal/dev team certificate in staging; push not arriving → test on physical devices early.
- **Acceptance:** pass installs; a visit updates the pass on device within 1 minute; reward unlock shows change message; rotation updates barcode; deactivation voids the pass.
- **Testing:** contract tests for web service, signature verification, job retry/dead-letter tests, manual device test.

### Phase 8 — Google Wallet (M, ~2 weeks)

- **Objectives:** Android customers add and receive updated Google Wallet passes (where available).
- **Backend:** Google adapter (class per tenant, object per customer, save JWT, patch updates), quota-aware worker concurrency.
- **Frontend:** "Add to Google Wallet" button.
- **Integration:** issuer publishing access; Tunisia availability verification.
- **Dependencies:** P7 wallet module (shared parts).
- **Risks:** feature unavailable in Tunisia → keep behind entitlement, PWA remains default.
- **Acceptance:** object saved from demo account; visit updates object within 1 minute; deactivation sets `INACTIVE`.
- **Testing:** recorded-fake integration tests, error-path tests (404/409/429), manual Android device test.

### Phase 9 — Super Admin and SaaS subscriptions (L, ~3 weeks)

- **Objectives:** BARBER CLUB can sell, manage and enforce plans.
- **Backend:** platform pool and routes, plans/entitlements, subscriptions, invoices with gapless numbering and PDF, manual payments, entitlement enforcement across modules, status automation (trial end, grace, suspension), platform audit.
- **Frontend:** admin console modules (§21); tenant subscription page.
- **Database:** migration 0010 + plan seed.
- **Dependencies:** P3 (tenants), P5 (limits apply to customers).
- **Risks:** invoice legal requirements unknown → accountant review before first real invoice.
- **Acceptance:** trial → past_due → suspended → manual payment → active works end to end; limits return `402`; every platform tenant-data read is audited.
- **Testing:** lifecycle integration tests with a controllable clock; platform permission matrix; MFA enforcement.

### Phase 10 — Online payments, notifications and analytics (L, ~3 weeks)

- **Objectives:** self-serve online payment, customer messaging foundation, full analytics.
- **Backend:** chosen gateway adapter, webhook ingestion + verification + reconciliation; notifications service with email channel (SMS/WhatsApp adapters if decided); tenant advanced analytics; platform metrics snapshots.
- **Frontend:** checkout and payment status pages; notification settings; analytics charts; admin revenue analytics.
- **Dependencies:** P9; gateway merchant account approved.
- **Risks:** weak webhook authenticity from provider → always fetch status server-side; messaging consent → legal review.
- **Acceptance:** sandbox payment activates subscription only via verified server confirmation; forged webhook ignored; analytics endpoints p95 < 500 ms on seeded large tenant.
- **Testing:** webhook forgery/replay, reconciliation job, consent enforcement, analytics query correctness against fixtures.

### Phase 11 — Hardening, testing and production launch (M, ~2.5 weeks)

- **Objectives:** production readiness.
- **Tasks:** load tests, security review and external pen test, backup restore drill, runbooks (incident, cert renewal, key rotation, tenant purge), monitoring and alerts, production environment and domains, legal pages (terms, privacy, DPA), INPDP steps, pilot with 3–5 shops.
- **Dependencies:** all prior phases; external approvals complete.
- **Acceptance:** §28 launch criteria met; restore drill passes; no open high-severity findings.
- **Testing:** full regression, k6 load, manual device matrix, chaos checks (worker restart mid-queue, DB failover if available).

## 28. Acceptance criteria

Production launch requires every item below; phase-level criteria are in §27.

**Isolation and security**

- [ ] Cross-tenant suite: 0 of N tenant routes return another tenant's data; every RLS table forced; no-context queries return 0 rows
- [ ] RBAC matrix test passes for all roles × permissions in §6
- [ ] Platform tenant-data reads require MFA + reason and each produces an audit row
- [ ] No secrets in repository history (gitleaks clean); frontend bundles contain no server secrets (bundle scan)
- [ ] External penetration test completed with no open high/critical findings

**Loyalty correctness**

- [ ] 10 confirmed eligible visits produce exactly 1 reward and open a new cycle at 0/10
- [ ] Concurrent tests: 20 parallel identical visits → 1 credited; 20 parallel redemptions → 1 success
- [ ] Changing the threshold leaves active cycles' requirement unchanged and is visible in version history
- [ ] Void cases A, B and C behave as specified, with audit entries
- [ ] Expired rewards cannot be redeemed, even before the expiry job runs

**Product flows**

- [ ] Owner completes onboarding to an active program in under 10 minutes without help (tested with pilot shops)
- [ ] Barber confirms a scanned visit in under 10 seconds on a mid-range Android tablet/phone
- [ ] Customer card loads (LCP) in under 1.5 s on 4G and shows the QR offline after the first visit
- [ ] French and Arabic (RTL) complete for dashboard and card

**Wallets** (each may launch independently)

- [ ] Apple: pass installs from the card; visit updates pass on a physical iPhone within 1 minute; deactivation voids it
- [ ] Google: availability for Tunisian users verified; publishing access granted; object updates within 1 minute on a physical Android device

**Billing**

- [ ] Trial → renewal invoice → payment (manual and online sandbox) → active works; unpaid → past_due → suspended after grace
- [ ] Forged or replayed payment notification never activates a subscription
- [ ] Invoice format and tax lines approved by a Tunisian accountant

**Operations**

- [ ] Backup restore drill completed within the last 30 days; RPO ≤ 24 h (≤ 5 min if PITR adopted), RTO ≤ 4 h
- [ ] Alerts configured and tested: 5xx rate, latency, queue lag, dead letters, certificate expiry
- [ ] Runbooks written: incident response, Apple cert renewal, key rotation, tenant purge, restore
- [ ] Terms, privacy policy, tenant DPA published; INPDP obligations handled

## 29. Technical risks and mitigation

The two risks most likely to move the launch date are external: wallet and payment approvals, and Google Wallet availability in Tunisia. Both are mitigated by starting applications in Phase 1 and by keeping the PWA card as a complete experience on its own.

| Risk | Likelihood | Impact | Mitigation | Owner phase |
| --- | --- | --- | --- | --- |
| Apple Developer organization enrollment or D-U-N-S delayed | M | H (no Apple passes) | Apply in week 1; develop with a staging certificate; launch without wallets if needed | P1/P7 |
| Google Wallet not usable by Tunisian users, or publishing access delayed | M | M | Verify early on real devices; entitlement flag; PWA fallback | P1/P8 |
| No local gateway with reliable webhook authenticity | M | M | Server-side status fetch + reconciliation; manual payments at launch | P10 |
| Recurring card billing unavailable | H | M | Invoice + payment-link renewals; annual plans | P9 |
| RLS misconfiguration or bypass via owner role | L | H | App never connects as owner; forced RLS; catalog and isolation tests in CI | P2 |
| Connection pool leaks tenant context | L | H | Transaction-local `set_config` only; lint ban on session `SET`; test that reuses one connection across tenants | P2 |
| Loyalty void/recalculation bugs | M | H | Pure engine, property tests, settled-history rule, audit of every recalculation | P5 |
| Staff fraud (fake visits) | M | M | Attribution, cooldown, anomaly flags, owner voids | P5/P10 |
| Camera scanning unreliable on iOS Safari | M | M | zxing fallback; manual search; early device testing | P6 |
| Pg-boss load on the primary database | L | M | Separate schema, archive/retention settings, monitor; move to Redis queue only if measured | P5/P11 |
| Railway Postgres backup/PITR insufficient | M | H | Restore drills; decision to move to managed Postgres with PITR before paid launch | P11 |
| Legal/tax requirements for invoices and data protection unknown | M | M | Accountant and lawyer review gates in P9/P11 | P9/P11 |
| Scope creep (marketing campaigns, appointments, POS) | H | M | Out of scope for v1; roadmap backlog after pilot | All |
| Single developer bus factor | M | H | ADRs, runbooks, this plan, high test coverage | All |

## 30. Open questions and decisions requiring approval

Items 1–5 block Phase 1; the rest can be decided by the phase shown. Each has a recommended default so work is not blocked if no answer arrives.

| # | Decision | Options | Recommendation | Needed by |
| --- | --- | --- | --- | --- |
| 1 | Does any BARBER CLUB code exist elsewhere? | Yes (where) / No | Confirm "No"; otherwise re-run §2 | P1 |
| 2 | Production domain | e.g. a `.tn` or `.com` domain | Buy early; `.tn` registration has extra requirements | P1 |
| 3 | Legal entity for Apple/Google/gateway contracts | Existing company / new company / individual | Company (needed for organization enrollment and invoices) | P1 |
| 4 | TypeScript + Kysely + pg-boss stack | As §3 / alternatives | Approve as §3 | P1 |
| 5 | Separate admin app vs admin routes in dashboard | 3 apps / 2 apps | 3 apps (security boundary) | P1 |
| 6 | Who registers customers | Staff only / staff + self sign-up | Both; self sign-up toggle per shop, off by default | P4 |
| 7 | Cooldown default between credited visits | 0 / 4 h / 24 h | 4 h, configurable per shop | P5 |
| 8 | Void of a visit in a settled cycle (case C) | Allow with acknowledgement / forbid | Allow, owner/manager only, flagged | P5 |
| 9 | Weighted services (e.g. beard = 0.5 visit) | v1 / later | Later; schema reserves `credits` | P5 |
| 10 | Barbers' self-void window | 0 / 15 min / none | 15 min, own visits only | P5 |
| 11 | Customer self-service lost-card recovery via OTP | v1 / v2 | v2 (SMS/WhatsApp cost) | P6 |
| 12 | Languages at launch | fr + ar / + en | fr + ar | P6 |
| 13 | Apple and Google wallet in all plans or paid tiers only | All / Pro+ | Pro and above (drives upgrades) | P9 |
| 14 | Plans, prices, trial length | Business decision | Trial 14 days; monthly + annual (annual ≈ 2 months free) | P9 |
| 15 | Payment gateway | Konnect / Flouci / ClicToPay / Paymee | Sandbox spike of two, choose on webhook security, fees and payout time | P10 |
| 16 | VAT, stamp duty, invoice numbering and retention period | Accountant input | Engage accountant before first paid invoice | P9 |
| 17 | Email provider | Resend / Postmark / Amazon SES / Brevo | Any with EU region and good deliverability to Gmail/Outlook | P2 |
| 18 | SMS and WhatsApp provider | Local SMS aggregator / Twilio / Meta WhatsApp Cloud API | Defer; email + wallet updates only at launch | P10 |
| 19 | Database hosting for production | Railway Postgres / managed with PITR | Managed with PITR before paid launch | P11 |
| 20 | Data protection compliance | INPDP declaration, DPA, privacy policy | Lawyer review in P11; GDPR alignment if EU customers expected | P11 |
| 21 | Customer data shared across shops | Never / opt-in later | Never in v1 | — |
| 22 | Platform support impersonation | None / read-only / full | None in v1; read-only reason-gated views only | P9 |
