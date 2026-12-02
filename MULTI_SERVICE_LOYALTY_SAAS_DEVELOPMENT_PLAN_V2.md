# Multi-Service Loyalty SaaS — Technical and Product Development Plan

**Version:** 2.0 (multi-service edition)
**Revision date:** 2026-12-02
**Supersedes:** `BARBER_CLUB_DEVELOPMENT_PLAN_V2.md` (barbershop-only) and `plan.md` (V1). Both are kept unchanged for reference. This document is complete on its own and is the single blueprint for implementation.
**Status:** Implementation-ready for Phases 1–8 once the four blocking decisions in §0.6 are answered. **Not production-ready:** product naming, external approvals (Apple, Google, payment gateway), Tunisian tax/legal confirmations and several product decisions are still open (§32–§33).

---

## 0. Document overview

### 0.1 Purpose

This document is the implementation blueprint for a **multi-tenant loyalty management SaaS for service-based businesses**. Examples include barbershops, hair and beauty salons, nail studios, spas and wellness centers, massage centers, car washes and detailing businesses, fitness studios, and other service businesses.

Businesses register and configure their profile, locations, services and staff. They enroll customers, record visits or purchases, and run configurable loyalty programs with configurable rewards. Customers use a browser/PWA loyalty card (optionally Apple Wallet and Google Wallet). The platform team manages tenants, business categories, plans and subscriptions.

This edition converts the barbershop-only V2 plan into a **business-agnostic core**. It keeps every architecture, security, tenant-isolation, ledger and transaction-safety decision from V2, and generalizes the domain model, the loyalty engine, the user experience and the roadmap. Every change is listed in §31.

### 0.2 Product name placeholder

The previous working name "BARBER CLUB" is barbershop-specific and no longer fits the product. Until a new name is chosen **[DEC-24, blocking]**:

- `{PRODUCT}` stands for the product name in text, UI strings and email templates.
- `DOMAIN` stands for the production domain [DEC-02].
- Technical identifiers use the neutral prefix `lp` ("loyalty platform"):
  - database roles `lp_*`;
  - cookies `__Host-lp_*`;
  - QR token prefix `LC1.` ("loyalty card");
  - invoice series `INV-`/`CN-`.

These identifiers do not depend on the final brand.

### 0.3 Requirement labels

| Label | Meaning |
| --- | --- |
| **[REQ]** | Confirmed requirement from the product owner. Not negotiable without a product decision |
| **[REC]** | Engineering recommendation adopted by this plan; can be changed by a recorded ADR |
| **[DEC-nn]** | Unresolved decision. A default is given so work is not blocked (§32) |
| **[EXT-nn]** | External prerequisite outside engineering control (§33) |
| **[MVP]** / **[FUTURE]** | In the first release / explicitly deferred (§1.5) |
| **[MS]** | New or changed in this multi-service edition (§31) |

### 0.4 Repository status

The workspace contains only planning documents. No application code, configuration, schema or deployment exists, so every component is **proposed**. [DEC-01] still requires confirming that no code exists elsewhere.

### 0.5 Architecture summary

- **Shape:** a TypeScript modular monolith (Node.js 22 LTS, Express 5) in one Docker image, deployed as three Railway services, plus three Vite + React 19 static front-ends on Vercel:
  - `api`: tenant and public HTTP
  - `admin-api`: platform HTTP
  - `worker`: background jobs
  - front-ends: business dashboard, platform admin console, customer card PWA
- **Data:** one PostgreSQL 17+ database, shared tables, mandatory `tenant_id`, composite tenant foreign keys, and `ENABLE` + `FORCE ROW LEVEL SECURITY` that fails closed. Five database roles separate migrations, tenant access, platform access, narrow resolvers and maintenance.
- **Business-agnostic core [MS]:** every tenant belongs to a platform-managed **business category**. Categories supply **defaults and templates** (suggested services, loyalty program templates, progress labels, optional typed service attributes). They are not code branches. Category-specific features live in optional **extension modules** with their own tables, switched on by **capability flags** (§3.6).
- **Configurable loyalty engine [MS]:**
  - Programs accumulate integer **points** toward a threshold. The earning model is configurable: **per visit** (stamp card), **per service**, or **per amount spent**.
  - Typed rewards: free service, percentage discount, fixed-amount discount, custom.
  - The immutable ledger is the source of truth, with versioned rules, commit-time invariant checks and one lock hierarchy (all kept from V2).
- **Customer access:** the card link token (private, opens the card) and the QR token (staff-scannable, tenant-scoped) are separate, domain-separated credentials stored only as keyed hashes.
- **Wallets:** Apple and Google adapters behind one provider interface, asynchronous and optional. The PWA card is complete without them.
- **Billing:** provider-independent, invoice-based, in TND millimes, with gapless numbering. Payments activate only after server-side verification. Manual payments come first; a local gateway sits behind an adapter.

### 0.6 Blocking decisions before Phase 1

1. **[DEC-01]** Confirm that no other codebase exists.
2. **[DEC-02]** The production domain.
3. **[DEC-03]** The legal entity for contracts and invoices.
4. **[DEC-24]** The product name. It affects the domain, the Apple Pass Type ID, app names, emails and store-facing text.

### 0.7 Key decisions

| ID | Decision | Label |
| --- | --- | --- |
| D-01 | Modular monolith; no microservices | [REC] |
| D-02 | Shared database, shared tables, `tenant_id` + composite FKs + forced RLS | [REC] |
| D-03 | Tenant identity comes from the authenticated membership, never from client input | [REQ] |
| D-04 | Host-only `__Host-` cookies per surface; customer card uses a header bearer token, never cookies | [REC] |
| D-05 | Platform endpoints run in a separate `admin-api` service, the only holder of `lp_platform` credentials | [REC] |
| D-06 | Loyalty ledger is the source of truth; cycle counters are projections checked at commit | [REC] |
| D-07 | One lock hierarchy; the customer row lock (`FOR NO KEY UPDATE`) is the per-customer mutex | [REC] |
| D-08 | Commit-then-reject for final business rejections that change state | [REC] |
| D-09 | Settled history is never rewritten; voids that affect it are explicit write-offs | [REC] |
| D-10 | Two non-interchangeable customer credentials stored only as keyed hashes | [REQ] + [REC] |
| D-11 | Scanning never records a transaction; staff confirm every visit | [REQ] |
| D-12 | pg-boss on PostgreSQL for jobs; no Redis | [REC] |
| D-13 | Wallet updates never block or roll back loyalty writes; the PWA card never depends on wallets | [REQ] |
| D-14 | Invoice-based billing in TND millimes; activation only from server-verified payment status | [REQ] + [REC] |
| D-15 | Plans, prices, entitlements **and business categories** are database data managed by platform admins | [REQ] |
| D-16 | **[MS]** One business-agnostic core. Categories provide templates and defaults, never separate code paths. Category-specific behaviour ships only as capability-gated extension modules with their own tables | [REQ] + [REC] |
| D-17 | **[MS]** Loyalty progress is measured in integer points earned per visit, per service or per amount. Rewards are issued at a threshold (cycle model). A points-balance reward catalog is [FUTURE] | [REC] |
| D-18 | **[MS]** Staff roster (people who perform services) is separate from app logins (memberships). Businesses may have no staff besides the owner | [REQ] + [REC] |
| D-19 | **[MS]** Structured relational columns for core data; `jsonb` only for localized display strings, validated blobs (branding, settings, snapshots) and nothing queried relationally. Category attributes use **typed** attribute tables, not free JSON | [REQ] + [REC] |
| D-20 | French and Arabic (full RTL) from day one; English optional | [REC] |

### 0.8 Remaining external dependencies (full list in §33)

| ID | Dependency | Blocks |
| --- | --- | --- |
| EXT-01 | Apple Developer Program organization enrollment, Pass Type ID, certificate | Apple Wallet in production |
| EXT-02 | Google Wallet issuer account and publishing access | Google Wallet for non-test users |
| EXT-03 | Google Wallet availability for users in Tunisia | Marketing Google Wallet |
| EXT-04 | Payment gateway merchant account and verified capabilities | Online payments (manual payments still work) |
| EXT-05 | Tunisian accountant confirmations (VAT, stamp duty, invoice mentions, numbering, rounding, retention) | First real invoice |
| EXT-06 | Legal review (INPDP, privacy, DPA, messaging consent) | Production launch |
| EXT-07 | Domain registration (after DEC-24) | Staging subdomains, production |
| EXT-08 | Transactional email provider | Staff email verification |
| EXT-09 | Production PostgreSQL with PITR | Paid launch |
| EXT-12 | Pilot businesses **from at least three different categories** | UX validation, pilots |
| EXT-13 | Native Arabic reviewer | Phase 7 |

## 1. Scope, requirements and business categories

### 1.1 Confirmed requirements [REQ]

1. A multi-tenant SaaS for **service-based businesses of many categories**. Barbershops are one category among several. The core works across categories without a separate application or database design per category.
2. Each tenant (business) has:
   - a business category;
   - name and branding;
   - contact information;
   - locations;
   - services (or products);
   - staff;
   - customers;
   - a loyalty program and reward configuration;
   - business-specific settings.
3. New categories can be added without redesigning the platform. Shared core functionality is used, and optional category modules exist only when genuinely needed.
4. Services are generic: name, description, price, optional duration, optional assigned staff, status, and category-specific attributes where necessary. **Not every business uses appointments, durations or employees.** Walk-in and appointment-based businesses are both supported (appointment *booking* itself is [FUTURE]).
5. The loyalty engine is configurable, not hard-coded to "10 visits = 1 free haircut". It supports visit-based, points-based and spending-based earning, configurable thresholds and rewards, multiple reward types, reward expiration, program versions, customer-specific history, and manual adjustments with authorization and audit. Loyalty history is immutable, and progress cannot be manipulated without authorization.
6. Strict tenant isolation enforced by the backend (RLS, composite FKs, authorization), with transaction safety kept from V2.
7. The customer card (PWA) and wallet passes are generic: business identity and branding, progress, available rewards, redemption information, transaction history and business information. There are no industry-specific terms or visuals in the shared experience.
8. The tenant dashboard works for all categories. The platform admin manages categories, tenants, loyalty-program monitoring, subscriptions, platform settings and category capabilities.
9. Customers have no password. Access is by a secure link and a staff-scannable QR code. Scanning never records a transaction on its own.
10. Billing is provider-independent and supports trials, monthly and annual plans, manual and online payments, grace periods, suspension, cancellation, refunds and database-driven entitlements. It targets Tunisia first.
11. Tenant statuses are `pending`, `trial`, `active`, `past_due`, `suspended`, `cancelled` and `archived`.
12. The stack is Node.js + Express, React 19 + Vite and PostgreSQL, deployed to Vercel + Railway.

### 1.2 Terminology (domain language) [MS]

The same words are used in the database, API, code and UI. "Barbershop" appears only as **one category code** and in its seed data.

| Barbershop-era term | Generic term | Identifier |
| --- | --- | --- |
| Barbershop, shop | **Business** (a tenant) | `tenants` |
| Barbershop type | **Business category** | `business_categories.code` |
| Barber (app role) | **Staff** role (`owner`, `manager`, `staff`) | `tenant_memberships.role` |
| Barber who performed the work | **Staff member** (roster entry, may have no login) | `staff_members` |
| Haircut | **Service** | `services` |
| Free haircut | **Reward** with a **reward type** | `rewards.reward_type` |
| Barber visit | **Visit**: a completed customer interaction confirmed by staff (a service, a wash, a session, a purchase) | `visits` |
| Credit | **Point**: the integer unit of loyalty progress. Its display label is configurable ("visits", "stamps", "washes", "points") | `points`, `unit_label_*` |
| Stamp card rule | **Loyalty program version** with an **earning model** | `loyalty_program_versions.earning_model` |

### 1.3 Business categories (initial seed, editable by platform admins)

All values below are **seed data and examples**, not fixed product rules. Platform admins can edit, hide or add categories without code changes (§24, A-15).

| Code | Example service templates | Default loyalty template | Default unit label | Default cooldown |
| --- | --- | --- | --- | --- |
| `barbershop` | Haircut; Beard trim; Haircut + beard; Kids' haircut | Per visit: 10 → free service (Haircut) | visits | 4 h |
| `hair_beauty_salon` | Cut & blow-dry; Colour; Hair treatment | Per visit: 5 → 20% discount | visits | 4 h |
| `nail_studio` | Manicure; Pedicure; Gel polish | Per visit: 8 → free service (Manicure) | visits | 4 h |
| `spa_wellness` | Hammam; Facial; Body treatment | Per amount: 1 point per 1 TND, 200 → 20 TND discount | points | none |
| `massage_center` | 30-min massage; 60-min massage | Per visit: 6 → free service (30-min massage) | sessions | 4 h |
| `car_wash_detailing` | Exterior wash; Full wash; Detailing | Per visit: 8 → free service (Exterior wash) | washes | 2 h |
| `fitness_studio` | Drop-in class; Personal training session | Per visit: 10 → free service (Drop-in class) | check-ins | 12 h |
| `other` | — | Per visit: 10 → custom reward | visits | none |

**Each category provides:**

- a localized name and icon;
- service templates (suggestions the business can accept, edit or ignore);
- one or more loyalty program templates;
- a default progress unit label;
- optional typed service attribute definitions (§13.9);
- capability flags (§3.6).

A business can change its category later [DEC-26]. This changes only defaults and the attribute fields shown, never existing data.

### 1.4 Earning models and reward types

| Earning model | How points are earned | Typical use | Release |
| --- | --- | --- | --- |
| `per_visit` | Fixed points per confirmed visit with ≥ 1 eligible service | Stamp cards (barbershops, nail studios, car washes, fitness studios) | **[MVP]** |
| `per_service` | Sum of configured points per eligible service × quantity | Salons and spas with services of very different value | **[MVP]** |
| `per_amount` | `floor(eligible amount ÷ amount unit) × points per unit`, capped per visit | Spend-based programs (spas, detailing) | **[MVP]** [DEC-25] |

| Reward type | Meaning | Required fields | Release |
| --- | --- | --- | --- |
| `free_service` | One free unit of a specific service | `reward_service_id` | **[MVP]** |
| `discount_percent` | Percentage off a future visit (applied by staff at their till) | `reward_discount_bp` (1–10000) | **[MVP]** |
| `discount_amount` | Fixed amount off a future visit | `reward_amount_minor` | **[MVP]** |
| `custom` | Free-text reward (e.g. "free product sample") | name, description | **[MVP]** |

The platform **records** rewards and redemptions. It does not process the business's customer payments or apply discounts at a till. Staff apply the reward in their own checkout and confirm the redemption in the app, optionally recording the value given.

### 1.5 MVP versus future capabilities

| Capability | MVP | Future |
| --- | --- | --- |
| Business categories with templates, icons, unit labels | ✓ | Category-specific onboarding steps |
| Services: name, description, price type, optional duration, optional staff assignment, status | ✓ | Service groups, variants, packages |
| Typed category service attributes (e.g. vehicle class for car wash) | ✓ (mechanism + small seed) | Attributes on customers and visits |
| Staff roster separate from app logins | ✓ | Commissions, schedules |
| Loyalty: per-visit, per-service, per-amount earning; threshold rewards; 4 reward types; versions; expiry; manual adjustments | ✓ | Points balance with reward catalog (choose and burn points); multiple tiers/thresholds per program; several programs per business; point expiry; bonus rules (birthday, referral, multipliers, happy hours); membership tiers |
| Customer card PWA, QR, wallet passes (optional) | ✓ | Per-business Android icons, pass strip images |
| Billing, entitlements, platform admin, category admin | ✓ | Usage-based pricing |
| Appointments / booking | — | Extension `appointments` |
| Vehicles (identify customers and services by vehicle/plate) | — | Extension `vehicles` (car wash) |
| Class packs / prepaid sessions | — | Extension `prepaid_packages` (fitness, massage) |
| Product sales / inventory | — | Extension `product_sales` |
| SMS/WhatsApp messaging, OTP card recovery, bulk import | — | v1.1+ |

### 1.6 Out of scope for MVP

- Everything marked [FUTURE] above.
- Point-of-sale and payment processing for the business's own customers.
- A cross-business customer identity.
- Tenant-defined roles.
- Support impersonation.

### 1.7 Assumptions

- Scale for the first 12–18 months: up to 1,000 tenants across categories, up to 5,000 customers per tenant, and about 100 visits per tenant per day for the busiest categories (car washes, fitness).
- One active loyalty program per business in MVP. The schema already keys cycles by program, so several programs can be added later without migrating history.
- All business time is stored in UTC and shown in the tenant timezone (default `Africa/Tunis`).

## 2. Technology stack

Every listed technology is required by a specific part of this plan. Anything not listed should not be added without an ADR.

| Concern | Choice | Required by | Rejected alternative |
| --- | --- | --- | --- |
| Language | TypeScript (strict) everywhere | Shared contracts between API and three apps | Plain JavaScript |
| Runtime | Node.js 22 LTS | — | — |
| HTTP | Express 5 | Brief; native async error handling | Fastify, NestJS |
| DB driver / query builder | `pg` + Kysely | Explicit SQL; transaction-local `set_config`; no hidden ORM queries | Prisma, TypeORM |
| Migrations | Kysely migrator with raw SQL files | §9 | Separate migration tool |
| Validation | Zod, in `packages/contracts` | Request and response schemas, env validation, typed client | Joi |
| Jobs | pg-boss | Wallet, notifications, expiry, billing jobs (§18, §15) | BullMQ + Redis |
| Password hashing | Argon2id via `@node-rs/argon2` | §5 | bcrypt |
| TOTP | `otpauth` (RFC 6238) | Platform MFA (mandatory), owner MFA (optional) | — |
| Phone numbers | `libphonenumber-js` | E.164 normalization (§13) | Regex |
| Logging | `pino` with redaction | §27 | — |
| Security headers | `helmet` | §5 | — |
| QR render | `qrcode` (SVG) | Card, admin previews | Custom encoder |
| QR scan | `BarcodeDetector` API with `@zxing/browser` fallback | Scanner (§22) | — |
| Apple passes | `passkit-generator` | `.pkpass` signing (§18) | Hand-rolled PKCS#7 |
| APNs | Node built-in `http2` | Pass update pushes | Third-party APNs library |
| Google Wallet | `google-auth-library` + REST | OAuth token, JWT signing | Full `googleapis` |
| Frontend data | TanStack Query | Server-state caching | Redux |
| Routing | React Router 7 (library mode) | Three SPAs | — |
| Forms | React Hook Form + Zod resolver | All forms | — |
| UI | Tailwind CSS 4 + Radix primitives in `packages/ui` | Accessible components, RTL | MUI |
| i18n | `i18next` + `react-i18next` **[DEC-18 default]** | French and Arabic, RTL | Lingui |
| Captcha | Cloudflare Turnstile | Public self sign-up and repeated login failures | reCAPTCHA |
| Error tracking | Sentry | API, worker, three apps | — |
| Testing | Vitest, Supertest, fast-check, Testcontainers, Playwright, k6 | §26 | Jest |

**Removed or deferred from V1 [V2]:**

- `@resvg/resvg-js` is deferred to v1.1. It is only needed for a pass strip image.
- Per-card dynamic web manifests are replaced by a static manifest (§23.3).

---

## 3. System architecture

### 3.1 Runtime topology

```mermaid
flowchart TB
  subgraph CLIENTS["Browsers and devices"]
    WEB["Tenant dashboard<br/>app.DOMAIN · Vercel"]
    ADM["Admin console<br/>admin.DOMAIN · Vercel"]
    CARD["Customer card PWA<br/>card.DOMAIN · Vercel"]
    WAL["Wallet apps<br/>Apple + Google passes"]
  end
  API["api service · Railway<br/>api.DOMAIN<br/>tenant + public + PassKit + webhooks<br/>DB role: lp_app"]
  AAPI["admin-api service · Railway<br/>admin-api.DOMAIN<br/>platform endpoints only<br/>DB role: lp_platform"]
  WRK["worker service · Railway<br/>no public port<br/>pg-boss jobs + cron<br/>DB role: lp_app"]
  DB[("PostgreSQL 17+<br/>forced RLS, composite tenant FKs<br/>ledger, pg-boss schema")]
  OBJ[("Object storage<br/>assets.DOMAIN<br/>logos, pass images, exports")]
  subgraph EXT["External services"]
    APNS["APNs"]
    GW["Google Wallet API"]
    PAY["Payment gateway"]
    MAIL["Email provider"]
  end
  WEB -->|"cookie __Host-lp_staff"| API
  CARD -->|"Authorization: Card token, no cookies"| API
  WAL -->|"PassKit web service"| API
  ADM -->|"cookie __Host-lp_admin"| AAPI
  API --> DB
  AAPI --> DB
  WRK --> DB
  API --> OBJ
  WRK --> OBJ
  WRK --> APNS & GW & MAIL & PAY
  API -->|"checkout, save links"| PAY & GW
  PAY -->|webhooks| API
```

| Component | Host | Domain | Database role | Notes |
| --- | --- | --- | --- | --- |
| Tenant dashboard (`apps/web`) | Vercel | `app.DOMAIN` | — | Static SPA |
| Admin console (`apps/admin`) | Vercel | `admin.DOMAIN` | — | Static SPA; optional IP allow-list at the edge |
| Customer card (`apps/card`) | Vercel | `card.DOMAIN` | — | Static PWA; no staff or admin code in the bundle |
| `api` | Railway | `api.DOMAIN` | `lp_app` | Tenant, public card, PassKit web service, payment webhooks |
| `admin-api` **[V2]** | Railway | `admin-api.DOMAIN` | `lp_platform` only (it holds grants on the identity tables, §5.5) | Platform endpoints only; same image, started with `SURFACE=platform` |
| `worker` | Railway | none | `lp_app` | pg-boss consumers and cron. Never holds `lp_platform` credentials |
| PostgreSQL 17+ | Railway (v1) / managed with PITR before paid launch [DEC-14] | private network | — | §9 |
| Object storage | S3-compatible (Cloudflare R2 recommended) | `assets.DOMAIN` (public, logos only); exports in a private bucket | — | Signed URLs for private objects |

**Why a separate `admin-api` [V2]:**

- In V1 the platform pool lived inside the same process that serves public and tenant traffic.
- A request-routing bug could therefore reach `BYPASSRLS` credentials.
- Separating the service means the internet-facing `api` and `worker` **cannot** connect as `lp_platform`, because they do not hold the credentials.
- The cost is one extra Railway service from the same image [DEC-15].

### 3.2 Monorepo layout

```text
staff member-club/
  apps/
    api/          Express 5 entry points: server.ts (SURFACE=tenant|platform), worker.ts, migrate.ts
    web/          Tenant dashboard
    admin/        Super-admin console
    card/         Customer card PWA
  packages/
    contracts/    Zod schemas, DTO types, permission registry, error-code registry, job registry
    ui/           Shared React components, tokens, Tailwind preset
    api-client/   Typed fetch wrapper (credentials mode per app)
  db/
    migrations/   0001_… .sql (forward-only)
    roles.sql     Role bootstrap (run by infrastructure, not by the migrator)
  docs/
    adr/          Architecture decision records
    runbooks/     Incident, key rotation, certificate renewal, restore, purge
  .github/workflows/
```

npm workspaces only; no additional monorepo build tool.

### 3.3 Backend module structure

```text
apps/api/src/
  server.ts                 Builds the app for SURFACE=tenant or SURFACE=platform
  worker.ts                 pg-boss consumers, cron schedules, outbox-free (transactional enqueue)
  migrate.ts                Runs migrations as lp_owner
  config/env.ts             Zod-validated env; exits on invalid config; surface-specific schemas
  core/
    db/                     pools, withTenantTx, withIdentityTx, withPlatformTx (platform surface only), retry policy, Clock
    http/                   problem+json errors, request id, async context, outcome→HTTP mapping
    auth/                   sessions, cookies, CSRF, password, TOTP, rate limits
    tenancy/                resolveTenant, requirePermission, requireTenantStatus, requireEntitlement
    idempotency/            claim/replay/save in the caller's transaction
    jobs/                   pg-boss client, typed job registry, tenant-aware runner
    audit/                  audit.record(tx, event)
    crypto/                 token generation, keyed hashing with domain separation, key versions, AES-GCM
    storage/                S3-compatible client, image re-encoding
    logging/                pino with redaction
  modules/                  each: routes · controller · service · repository · schemas
    auth/  onboarding/  categories/  tenants/  memberships/  branches/  catalog/ (services, attributes)
    staff/ (roster)  customers/
    credentials/  loyalty/  visits/  rewards/  wallet/  billing/  notifications/
    analytics/  audit/  public/  platform/   (platform/ is mounted only when SURFACE=platform)
```

**Dependency rules (enforced by lint, `eslint-plugin-boundaries`):**

1. A module imports another module only through its `index.ts` service exports, never through its repository.
2. `modules/loyalty` imports nothing from `wallet`, `notifications` or `billing`. Side effects leave through jobs.
3. Only `modules/platform` may import `withPlatformTx`. Only `core/auth` and `modules/auth` may import the identity repository.
4. Raw `sql.raw()` is banned outside `db/migrations`. Session-level `SET` (without `LOCAL`) is banned everywhere.

**Layer responsibilities:**

| Layer | Does | Never does |
| --- | --- | --- |
| `*.routes.ts` | Path and middleware chain: auth → tenant → permission → status → validation | Business logic |
| `*.controller.ts` | Maps validated input to a service call, and the service's `Outcome` to HTTP | Database access |
| `*.service.ts` | Business rules, transactions, locks, audit, job enqueue | Reads `req`/`res` |
| `*.repository.ts` | Kysely queries, always with an explicit `tenant_id` filter | Business decisions |
| `*.schemas.ts` | Re-exports Zod schemas from `packages/contracts` | — |

### 3.4 Service outcome convention [V2]

Services return a typed `Outcome` instead of throwing for **final business results**. This lets a transaction commit state changes and still produce a non-2xx response (D-08).

```ts
type Outcome<T> =
  | { kind: 'ok'; status: 200 | 201 | 202 | 204; body: T }
  | { kind: 'rejected'; status: 404 | 409 | 410 | 422 | 402 | 403; code: ErrorCode; detail?: object };
```

- `rejected` outcomes are final. They are stored in the idempotency record and the transaction **commits** (for example, a reward marked `expired` stays expired and the API returns `410`).
- Exceptions are reserved for unexpected failures. They roll back the transaction and become `500`, or `503 TRANSIENT_CONFLICT` after retries are exhausted (§10).
- Input validation runs before the transaction opens and returns `400 VALIDATION_FAILED` without touching the database.

### 3.5 Clock

All business-time comparisons use a `Clock`.

- In production it reads `now()` from PostgreSQL once at the start of each transaction, so application server clock skew never matters.
- In tests it is a controllable fixed clock passed to services, used for expiry, trials, grace periods and renewals.
- SQL in this plan writes `:now` for that value.
- `now()` appears only in column defaults such as `created_at`.

### 3.6 Business-agnostic core and category extensions [MS]

**Rule:** there is exactly **one** implementation of every core feature. Business categories change **data** (defaults, templates, labels, attribute definitions, capability flags), never **code paths**. A category never gets its own tables, services or screens in the core.

```mermaid
flowchart TB
  subgraph CORE["Universal core (all categories)"]
    T["Tenancy, auth, RBAC, RLS"]
    C["Business profile, branding, locations"]
    S["Services, staff roster, typed service attributes"]
    CU["Customers, credentials, QR, card PWA"]
    L["Loyalty engine: points, earning models, rewards, ledger"]
    B["Billing, entitlements, platform admin"]
    W["Wallet passes (optional)"]
  end
  subgraph CAT["Category configuration (data, platform-managed)"]
    BC["business_categories: names, icon, unit labels, defaults, capabilities"]
    TPL["Service templates + loyalty templates"]
    ATT["Service attribute definitions"]
  end
  subgraph EXT["Extension modules (FUTURE, capability-gated, own tables)"]
    E1["appointments"]
    E2["vehicles"]
    E3["prepaid_packages"]
    E4["product_sales"]
  end
  CAT -->|"seeds and defaults"| CORE
  EXT -->|"use core services via module APIs"| CORE
```

| Layer | What varies by category | Mechanism | Example |
| --- | --- | --- | --- |
| Display | Category name, icon, progress unit label, example copy | Category row + localized `jsonb` labels; tenant may override the unit label | "7 of 8 washes" vs "7 of 10 visits" |
| Onboarding defaults | Suggested services, suggested loyalty template, default cooldown | `category_service_templates`, `category_loyalty_templates` | Spa suggests a spend-based program |
| Service data | Extra typed fields on services | `service_attribute_definitions` (per category) + `service_attribute_values` (per tenant) | Car wash: `vehicle_class` (compact/sedan/SUV) |
| Behaviour | New workflows (booking, vehicles, packages) | **Extension modules** behind capability flags | `vehicles` (future) |

**Capability flags:**

- Registry `packages/contracts/capabilities.ts`.
- MVP capability: `service_attributes`. Reserved future capabilities: `appointments`, `vehicles`, `prepaid_packages`, `product_sales`.
- `business_categories.capabilities` holds the defaults. `tenant_capability_overrides` lets platform admins enable or disable a capability per tenant (pilots).
- Effective capabilities = category defaults ± overrides, **and** the plan entitlement when a capability is sold (§15.8).

**Extension module contract [FUTURE]** — every extension must:

1. Live in `modules/ext-<name>/` with its own migrations, tables (tenant-owned, RLS, composite FKs) and routes under `/t/{slug}/ext/<name>/…`.
2. Depend on the core only through exported service functions and IDs. It never alters core tables, except through additive nullable foreign-key columns approved by ADR.
3. Hook into loyalty only through the documented engine inputs: a visit with services, an amount and an optional `source_ref`. The extension never writes ledger entries directly.
4. Be invisible to tenants whose capability is off: routes return `404`, and UI routes are not registered.
5. Ship with its own RLS, RBAC and test suites (§26).

**Not allowed:**

- Category conditionals in core code (`if (category === 'car_wash')`). Lint forbids string-literal comparisons against category codes outside `modules/categories`.
- Category-specific columns on core tables.
- Untyped JSON blobs for business data.

---

## 4. Domains, authentication and sessions [V2]

V1 used one cookie scoped to `.DOMAIN` that every subdomain received, including `card.DOMAIN`. It also served platform and tenant endpoints from the same host. V2 isolates each surface with host-only cookies, per-surface origin checks and a separate platform service.

### 4.1 Surfaces and trust boundaries

| Surface | Origin (browser) | API host | Credential | Can reach |
| --- | --- | --- | --- | --- |
| Tenant staff | `https://app.DOMAIN` | `api.DOMAIN` | Cookie `__Host-lp_staff` + CSRF token | `/api/v1/auth/*`, `/api/v1/t/{slug}/*`, `/api/v1/me/*` |
| Platform staff | `https://admin.DOMAIN` | `admin-api.DOMAIN` | Cookie `__Host-lp_admin` + CSRF token + TOTP | `/api/v1/platform/*` only |
| Customer | `https://card.DOMAIN` | `api.DOMAIN` | `Authorization: Card <token>` header; **no cookies** | `/api/v1/public/card/*`, `/api/v1/public/join/*` |
| Apple devices | — | `api.DOMAIN` | `Authorization: ApplePass <token>` | `/api/v1/wallet/apple/v1/*` (Apple's contract) |
| Payment provider | — | `api.DOMAIN` | Provider verification (§15.6) | `/api/v1/webhooks/payments/{provider}` |

### 4.2 Cookies

| Property | `__Host-lp_staff` (set by `api.DOMAIN`) | `__Host-lp_admin` (set by `admin-api.DOMAIN`) |
| --- | --- | --- |
| Value | 32 random bytes, base64url; stored as SHA-256 in `sessions.token_hash` | Same |
| `Domain` | **Absent** (host-only; required by the `__Host-` prefix) | Absent |
| `Path` | `/` | `/` |
| `Secure`, `HttpOnly` | Yes | Yes |
| `SameSite` | `Strict` | `Strict` |
| Idle / absolute lifetime | 7 days / 30 days (counter tablets stay signed in) | 30 minutes / 8 hours |
| Re-authentication | Password re-entry within the last 10 minutes for sensitive actions (§6.4) | Every login requires TOTP; sensitive actions need TOTP within 10 minutes |

**Why this works across subdomains:**

- `app.DOMAIN` → `api.DOMAIN` is a *same-site* request (same registrable domain). A host-only `SameSite=Strict` cookie on `api.DOMAIN` is therefore sent with `fetch(…, {credentials: 'include'})`.
- The cookie is **never** sent to `card.DOMAIN`, `admin.DOMAIN` or `admin-api.DOMAIN`.

**Constraint:** every environment must use subdomains of one registrable domain that is **not** on the Public Suffix List.

- Vercel preview hosts (`*.vercel.app`) are on that list. On them the API request becomes cross-site and the Strict cookie is not sent.
- Staging therefore uses `staging-app.DOMAIN`, `staging-api.DOMAIN` and so on.
- PR preview deployments of `apps/web` run against a mocked API, or against staging through a Vercel rewrite that makes the API same-origin.

### 4.3 CSRF and CORS

- **CSRF token:** created per session (random 32 bytes), stored as `sessions.csrf_token_hash`, and returned in the body of `POST /auth/login` and `GET /auth/me`. The client sends it in `X-CSRF-Token` on every non-GET request. The server compares hashes in constant time.
- **Origin check:**
  - Every session-authenticated non-GET request must carry an `Origin` header exactly equal to the surface's origin (`https://app.DOMAIN` for `api`, `https://admin.DOMAIN` for `admin-api`).
  - A missing or foreign `Origin` returns `403 CSRF_REJECTED`.
  - This is required in addition to `SameSite`, because a compromised sibling subdomain is *same-site* and would bypass `SameSite`.
- **CORS on `api.DOMAIN`:**
  - Credentialed CORS (`Access-Control-Allow-Credentials: true`) only for origin `https://app.DOMAIN` on `/api/v1/auth/*`, `/api/v1/me/*` and `/api/v1/t/*`.
  - Non-credentialed CORS only for `https://card.DOMAIN` on `/api/v1/public/*`.
  - No CORS on the PassKit and webhook paths.
- **CORS on `admin-api.DOMAIN`:** credentialed, only for `https://admin.DOMAIN`.

### 4.4 Customer bearer-token handling

- The card page URL is `https://card.DOMAIN/c/{cardToken}`. A path token is required for bookmarks, home-screen launch and sharing by the business.
- The card app sends the token to the API **only** in `Authorization: Card {cardToken}`, never in an API URL. API access logs therefore never contain it.
- The `api` public router is mounted **without** session middleware.
  - Cookies on public requests are ignored.
  - `packages/api-client` in the card app uses `credentials: 'omit'`.
  - A staff member who opens a customer card in the same browser therefore never authorizes anything with their staff session.
- Card responses carry these headers:
  - `Cache-Control: no-store` (HTTP caches)
  - `Referrer-Policy: no-referrer`
  - `X-Robots-Tag: noindex`
  - Strict CSP with no third-party origins
- The card app loads no analytics or third-party scripts. Sentry in the card app strips the path token from URLs.
- **Residual risk (accepted):** Vercel edge request logs may record the card page path. The token grants read-only access to first name, progress, rewards and the QR value. Mitigations: rotation, low privilege, and log retention set to the minimum.
- **Apple `.pkpass` download needs a URL (Safari must navigate to it):**
  - The card app calls `POST /public/card/wallet/apple/ticket` with the header token.
  - It receives a single-purpose signed ticket valid for 60 seconds: `base64url(credentialId.expiresAt.HMAC(WALLET_TICKET_KEY, credentialId|expiresAt))`.
  - It then navigates to `GET /public/wallet/apple/download/{ticket}`. No card token ever appears in a URL sent to the API.

### 4.5 Login, accounts and MFA

| Item | Rule |
| --- | --- |
| Staff login | `POST api.DOMAIN/api/v1/auth/login`; creates a `tenant_app` session |
| Platform login | `POST admin-api.DOMAIN/api/v1/platform/auth/login`; requires an active platform role **and** a valid TOTP; creates a `platform` session |
| Account separation [REC] | A user with an active platform role cannot hold tenant memberships, and the reverse. Platform staff use separate accounts. Enforced in the grant/accept transactions |
| Passwords | 10–128 characters; checked against an offline breached-password list bundled at build time (no external call); Argon2id (memory 19 MiB, iterations 2, parallelism 1, per OWASP) |
| Lockout | 5 failures per account in 15 minutes → locked 15 minutes, then doubling up to 24 hours; Turnstile challenge after 3 failures per IP |
| MFA | TOTP (RFC 6238, 30 s, 6 digits, ±1 step); secret encrypted with AES-256-GCM (`MFA_ENCRYPTION_KEY_v{n}`); 10 single-use recovery codes stored as Argon2id hashes |
| Session rotation | New session id on login and on MFA verification; all sessions revoked on password reset and MFA reset |
| Membership changes | Membership is checked on every request (§5.2), so removing or suspending a member blocks them at their next request without revoking the session. V1's "revokes their sessions for this tenant" is replaced by this, because sessions are per user, not per tenant |
| Enumeration | Register, forgot-password and self sign-up always return the same response whether or not the email or phone exists |

### 4.6 Rate limits

Rate limits are stored in `rate_limit_counters` (UNLOGGED, fixed window, §9.2).

| Key | Limit | Response |
| --- | --- | --- |
| Login per email | 10 / 15 min | `429` |
| Login per IP | 30 / 15 min | `429` + Turnstile required |
| Register / forgot password per IP | 5 / hour | `429` |
| `qr/resolve` per member | 60 / min | `429` |
| `qr/resolve` per tenant | 600 / min | `429` + security event |
| Card endpoints per card token | 60 / min | `429` |
| Card endpoints per IP | 300 / min | `429` |
| Self sign-up per IP | 5 / hour | `429` |
| PassKit `log` endpoint per IP | 10 / min, body ≤ 1 KB | `429` |

### 4.7 Security headers

| Surface | Headers |
| --- | --- |
| All API responses | `helmet` defaults, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff` |
| All SPAs (Vercel config) | CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://assets.DOMAIN data:; connect-src` = own API host + Sentry; `frame-ancestors 'none'`; Turnstile hosts added only on pages that use it |
| Card app | Above + `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=()` |
| Dashboard | Above + `Permissions-Policy: camera=(self)` (scanner) |

---

## 5. Tenant isolation and PostgreSQL RLS

Isolation has three independent layers, and a bug in any single layer must not leak data:

1. Authorization derived from membership.
2. Repositories that always filter by `tenant_id`.
3. Forced PostgreSQL RLS that fails closed.

Composite foreign keys separately prevent cross-tenant *references*, because PostgreSQL foreign-key checks bypass RLS.

### 5.1 Database roles

```sql
-- db/roles.sql — run once per environment by infrastructure (not by the migrator)
create role lp_owner       login;               -- owns all objects; runs migrations
create role lp_app         login;               -- api + worker; subject to RLS; never owner
create role lp_platform    login bypassrls;     -- admin-api only
create role lp_resolver    nologin bypassrls;   -- owns narrow SECURITY DEFINER lookups
create role lp_maintenance nologin bypassrls;   -- owns retention/purge functions; data backfills
grant lp_resolver, lp_maintenance to lp_owner;  -- lets migrations ALTER OWNER / SET ROLE
revoke all on schema public from public;
grant usage on schema public to lp_app, lp_platform, lp_resolver, lp_maintenance;
alter default privileges for role lp_owner revoke execute on functions from public;
```

**Rules:**

- No application process connects as `lp_owner`.
- Because tables are owned by `lp_owner` and RLS is **forced**, even the owner sees zero rows of tenant tables. Data backfills in migrations therefore run under `SET LOCAL ROLE lp_maintenance` inside the migration transaction.

### 5.2 Tenant context resolution (API)

1. `authenticate` loads the session by `sha256(cookie)`. It rejects sessions that are revoked, past `expires_at`, or past `idle_expires_at`, and slides `idle_expires_at`.
2. `resolveTenant` runs for routes under `/api/v1/t/{slug}/…`:
   - It calls `resolve_membership(userId, slug)`, a resolver function (§5.6).
   - No active membership → `404 TENANT_NOT_FOUND` (it does not reveal that the tenant exists).
3. `req.ctx` is set to `{tenantId, membershipId, role, permissions, branchIds, tenantStatus, userId}`.
   - Request bodies are never read for tenant identity.
   - Tenant-route Zod schemas are `.strict()`, so a `tenantId` field is rejected.
4. `requirePermission(key)` (§6), `requireTenantStatus(policy)` (§14.3) and `requireEntitlement(key)` (§15.8) run before the controller.

### 5.3 Transaction-local tenant context

```ts
// core/db/tenant-tx.ts
export async function withTenantTx<T>(
  ctx: { tenantId: string; userId: string | null; actorType: 'user' | 'system' | 'customer' },
  fn: (tx: Tx, now: Date) => Promise<Outcome<T>>,
): Promise<Outcome<T>> {
  return retryTransient(() =>                                 // §10.4
    appDb.transaction().execute(async (tx) => {
      const { rows: [r] } = await sql<{ now: Date }>`
        select set_config('app.tenant_id',  ${ctx.tenantId},     true),
               set_config('app.user_id',    ${ctx.userId ?? ''}, true),
               set_config('app.actor_type', ${ctx.actorType},    true),
               set_config('lock_timeout',      '3s',  true),
               set_config('statement_timeout', '10s', true),
               now() as now`.execute(tx);
      return fn(tx, clock.override ?? r.now);
    }));
}
```

- Every `set_config(…, true)` is **transaction-local**. It disappears at `COMMIT` or `ROLLBACK`, so a pooled connection never carries a tenant into the next transaction.
- Session-level `SET` is banned by a lint rule.
- **[V2] fix:** V1 set `app.user_id = 'system:worker'` for jobs, which is not a UUID and would fail any cast. Workers now set `app.user_id = ''` and `app.actor_type = 'system'`.
- Repositories always add an explicit `where tenant_id = :tenantId`. RLS is the backstop, and the explicit filter keeps query plans index-friendly.
- Worker transactions use `statement_timeout = '60s'`.
- Identity tables (`users`, `sessions`, `auth_tokens`, …) are accessed through `withIdentityTx`. It sets no tenant context, applies the same timeouts and retry policy, and only `core/auth` and `modules/auth` may import it (lint rule).
- `withPlatformTx` (admin-api only) uses the `lp_platform` pool. It writes the access audit row as the first statement when a target tenant is involved (§5.9).

### 5.4 RLS helpers and policies

```sql
-- 0001_foundation.sql
create function app_current_tenant() returns uuid
  language sql stable parallel safe
  as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

create function app_current_user() returns uuid
  language sql stable parallel safe
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function enable_tenant_rls(t regclass) returns void language plpgsql as $$
begin
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format(
    'create policy tenant_isolation on %s as permissive for all to lp_app
       using (tenant_id = app_current_tenant())
       with check (tenant_id = app_current_tenant())', t);
end $$;
```

**Fail-closed behaviour:**

| Situation | Result |
| --- | --- |
| No `app.tenant_id` set (never set on this connection) | `current_setting(…, true)` returns NULL → `tenant_id = NULL` is never true → zero rows; inserts fail `WITH CHECK` |
| Setting ended with a previous transaction | PostgreSQL reports `''`; `nullif` turns it into NULL → zero rows (V1's reason for `nullif` is kept) |
| Malformed value | The `::uuid` cast raises an error → the statement fails (closed) |
| Role other than `lp_app` (e.g. `lp_owner`) | The policy applies `to lp_app` only; with FORCE RLS and no applicable policy, other non-bypass roles see zero rows |

**Root `tenants` table [V2]:**

```sql
alter table tenants enable row level security;
alter table tenants force row level security;
create policy tenant_self on tenants for all to lp_app
  using (id = app_current_tenant())
  with check (id = app_current_tenant());
grant select, insert, update on tenants to lp_app;   -- no DELETE
```

**Tenant creation under RLS:**

1. The onboarding service generates the new tenant id in the application.
2. It opens `withTenantTx({tenantId: newId, …})`.
3. It inserts `tenants`, then `tenant_memberships`, the default branch and other rows. `WITH CHECK` passes because the context equals the new id.
4. No `SECURITY DEFINER` function is needed, and the user can only ever create rows for the id in their own context.

**`audit_logs` [V2]:**

- In V1, platform and auth events with `tenant_id NULL` could not be written by `lp_app` under RLS. In V2:
  - `audit_logs` uses `enable_tenant_rls`, so `lp_app` writes and reads only rows of the current tenant.
  - Platform events (`tenant_id` NULL or any tenant) are written by `admin-api` as `lp_platform`.
  - Authentication events go to the separate global, insert-only `auth_events` table.
- `audit_logs` is partitioned. RLS is enforced through the parent, and `lp_app` has **no** privileges on individual partitions.

### 5.5 Table policy catalog

**Kinds:**

- **T** = `tenant_isolation` policy via `enable_tenant_rls`.
- **R** = root policy on `tenants.id`.
- **G** = global table without RLS. Access is limited by grants and by the module that owns it.
- **Q** = pg-boss schema.

| Table | Kind | `lp_app` | `lp_platform` | Notes |
| --- | --- | --- | --- | --- |
| `users` | G | S I U (auth module only) | S U | Global identity; other modules read names through `v_member_profiles` |
| `sessions`, `auth_tokens` | G | S I U | S I U | Auth module only |
| `auth_events` | G | I | S I | Insert-only |
| `rate_limit_counters` | G | S I U D | — | UNLOGGED |
| `platform_role_assignments` | G | S | S I U | `lp_app` reads only to enforce account separation (§4.5) |
| `trial_grants` | G | S I | S I | Hashed email/phone only |
| `business_categories`, `category_service_templates`, `category_loyalty_templates`, `service_attribute_definitions` **[MS]** | G | S | S I U | Platform-managed reference data |
| `tenants` | R | S I U | S U | |
| `tenant_capability_overrides` **[MS]** | T | S | S I U D | Platform-managed per-tenant capability switches |
| `tenant_memberships`, `membership_branches`, `invitations`, `branches`, `services`, `uploads`, `staff_members`, `service_staff`, `service_attribute_values` | T | S I U (+D on `membership_branches`, `service_staff`, `service_attribute_values`) | S (U on `tenant_memberships` for support actions, audited) | |
| `customers`, `customer_credentials`, `customer_consent_events`, `customer_exports` | T | S I U (consent events: I only) | S | |
| `loyalty_programs`, `loyalty_program_versions`, `loyalty_program_version_services`, `loyalty_cycles`, `visits`, `visit_services`, `loyalty_ledger_entries`, `loyalty_recalculations`, `rewards`, `idempotency_keys` | T | S I U (versions, version services, ledger, recalculations, visit services: S I only) | S | Platform has **no** write access to loyalty data |
| `wallet_provider_objects`, `wallet_passes`, `wallet_registrations`, `wallet_update_logs` | T | S I U D (D only on registrations) | S | |
| `wallet_devices` | G | S I U D | S | Reached only through the PassKit module |
| `plans`, `plan_entitlements`, `platform_settings` | G | S | S I U | |
| `subscriptions`, `invoices`, `invoice_lines`, `payments`, `refunds`, `usage_records` | T | S I U | S I U | Billing admins record manual payments and refunds |
| `invoice_number_series` | G | S U | S U | Locked counter row (§15.3) |
| `payment_events` | G | S I U | S | Raw webhooks before tenant resolution |
| `notifications` | T | S I U | S | |
| `platform_approvals`, `platform_daily_metrics` | G | — | S I U | |
| `audit_logs` (partitioned) | T | S I | S I | Append-only; no U/D except `lp_maintenance` retention |
| `pgboss.*` | Q | full (pg-boss) | send + `platform.*` queues | Payloads carry ids only |

Column-level `UPDATE` grants restrict mutable columns where practical. Immutability triggers back up the grants on versions, ledger, visit services and issued invoices.

**Member profile view (no RLS on `users` needed):**

```sql
create view v_member_profiles with (security_invoker = on) as
  select m.tenant_id, m.id as membership_id, m.user_id, m.role, m.status, m.extra_permissions,
         coalesce(m.display_name, u.full_name) as display_name, u.email
  from tenant_memberships m join users u on u.id = m.user_id;
grant select on v_member_profiles to lp_app;
```

With `security_invoker`, RLS on `tenant_memberships` applies, so the view returns only members of the current tenant.

### 5.6 Resolver functions (narrow `SECURITY DEFINER`)

Public and pre-context entry points (login membership lists, card links, invitations, PassKit, payment references, job fan-out) cannot have a tenant context yet. They call these functions.

Every resolver:

- is owned by `lp_resolver` (BYPASSRLS, column-level `SELECT` only on what it reads);
- sets `search_path = pg_catalog, public, pg_temp`, with `pg_temp` explicitly **last**, because otherwise it is searched first;
- uses schema-qualified names;
- has `EXECUTE` revoked from `PUBLIC` and granted only to `lp_app`;
- returns only ids and statuses, never personal data.

```sql
create function resolve_card_link(p_hash bytea)
returns table (tenant_id uuid, customer_id uuid, credential_id uuid, credential_status text,
               revoked_reason text, customer_status text, tenant_status text)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select c.tenant_id, c.customer_id, c.id, c.status, c.revoked_reason, cu.status, t.status
  from public.customer_credentials c
  join public.customers cu on cu.tenant_id = c.tenant_id and cu.id = c.customer_id
  join public.tenants   t  on t.id = c.tenant_id
  where c.token_hash = p_hash and c.kind = 'card_link';
$$;
alter function resolve_card_link(bytea) owner to lp_resolver;
revoke all on function resolve_card_link(bytea) from public;
grant execute on function resolve_card_link(bytea) to lp_app;

grant select (id, tenant_id, customer_id, kind, token_hash, status, revoked_reason)
  on customer_credentials to lp_resolver;
grant select (tenant_id, id, status) on customers to lp_resolver;
grant select (id, status, slug, name) on tenants to lp_resolver;
```

| Function | Returns | Caller |
| --- | --- | --- |
| `resolve_memberships_for_user(p_user uuid)` | tenant id, slug, name, status, membership id, role (active memberships) | `GET /auth/me`, login |
| `resolve_membership(p_user uuid, p_slug citext)` | one row: tenant id, status, membership id, role, extra permissions, branch ids | Every tenant request |
| `resolve_card_link(p_hash bytea)` | see above (includes revoked rows so the API can answer `410`) | Card endpoints |
| `resolve_invitation(p_hash bytea)` | tenant id, invitation id, email, role, status, expires at | Invitation acceptance |
| `resolve_wallet_pass(p_provider text, p_serial text)` | tenant id, pass id, customer id, status, auth token hash | PassKit endpoints, Google callbacks |
| `apple_serials_for_device(p_device text, p_pass_type text, p_since timestamptz)` **[V2]** | serial numbers and max `last_updated_at` across **all** tenants for this device | Apple "serials changed" endpoint (a device can hold passes of many businesses; a tenant-scoped query would miss them) |
| `resolve_payment_reference(p_provider text, p_ref text)` | tenant id, payment id, invoice id | Payment event processing |
| `list_tenant_ids_for_job(p_job text)` | `setof uuid` of tenants eligible for a cron job (e.g. not `pending`/`archived`) | Cron fan-out |

Maintenance functions are owned by `lp_maintenance` and executable by `lp_app` only where listed:

| Function | Purpose | Executable by |
| --- | --- | --- |
| `purge_expired_rows()` | Deletes expired sessions, auth tokens, idempotency keys, rate-limit windows, old wallet logs, ready exports past expiry | `lp_app` (worker cron) |
| `create_audit_partitions(p_months int)` | Creates future monthly partitions and revokes `lp_app` on them | `lp_app` (worker cron) |
| `drop_audit_partitions_before(p_date date)` | Retention | `lp_app` (worker cron) |
| `purge_tenant_operational_data(p_tenant uuid, p_approval uuid)` | Deletes a tenant's operational data after an approved two-person request (§8) | `lp_platform` only |

### 5.7 Composite foreign keys

- Every tenant-owned table declares `unique (tenant_id, id)`, and every reference to another tenant-owned row is `foreign key (tenant_id, x_id) references x (tenant_id, id)`.
- PostgreSQL referential-integrity checks run **without** RLS. Without composite keys, a buggy insert in tenant A could point at a customer of tenant B. With them, that insert fails.
- References to global rows (e.g. `users`, `plans`) are plain foreign keys.

### 5.8 Background-worker isolation

- Every job payload is validated by its Zod schema from the job registry (§18.6) and includes `tenantId` (UUID).
- The runner verifies the tenant exists, then opens `withTenantTx({tenantId, userId: null, actorType: 'system'})`. Handlers receive only the transaction and the tenant-scoped repositories.
- Cron jobs never query across tenants directly. They call `list_tenant_ids_for_job()` and enqueue one job per tenant.
- The worker process has **no** `lp_platform` credentials (§3.1).
- Payloads contain ids only. Handlers re-read current state, so retries never act on stale or cross-tenant data.

### 5.9 Platform access isolation

- Only `admin-api` holds `DATABASE_URL_PLATFORM`. It mounts only `/api/v1/platform/*`, and every route requires a `platform` session with TOTP verified in the session.
- Any request that reads a specific tenant's operational data:
  - requires the header `X-Access-Reason` (10–500 characters);
  - writes an `audit_logs` row (`actor_type='platform'`, `tenant_id` = target) **in the same transaction, before returning data**.
- `lp_platform` has `SELECT` on tenant tables but **no** write grants on loyalty tables. "No platform writes to visits and rewards" is therefore enforced by the database, not just by code.

### 5.10 Isolation tests (merge-blocking; details in §26)

1. **Catalog test:** every table with a `tenant_id` column has `relrowsecurity` and `relforcerowsecurity` true, and a policy named `tenant_isolation`. `tenants` has `tenant_self`.
2. **No-context test:** as `lp_app` with no context, `select count(*)` returns 0 for every RLS table, and inserts fail.
3. **Cross-context test:** with tenant A's context, raw selects and updates of tenant B's rows affect 0 rows; inserts with B's `tenant_id` fail.
4. **Pool reuse test:** one connection runs a tenant A transaction and then a tenant B transaction. B sees none of A's rows, and a query after commit with no context sees zero rows.
5. **Composite FK test:** inserting a visit in tenant A that references tenant B's customer fails with `foreign_key_violation`.
6. **Route test:** for every tenant route with an id parameter, calling it as A's owner with B's id returns `404`, and the database is unchanged.
7. **Resolver test:** each resolver returns only documented columns, `PUBLIC` cannot execute it, and `search_path` is set (checked through `pg_proc.proconfig`).

---

## 6. Roles and permissions

### 6.1 Roles

| Role | Scope | Authentication |
| --- | --- | --- |
| `super_admin` | Platform | Password + mandatory TOTP; `admin.DOMAIN` only |
| `support` | Platform | Password + mandatory TOTP |
| `billing_admin` | Platform | Password + mandatory TOTP |
| `owner` | Business (at least one per tenant) | Password; TOTP optional, recommended |
| `manager` | Business | Password |
| `staff` **[MS]** | Business (front-desk or service staff using the app) | Password |
| Customer | One card | Possession of the card link token |

**Notes:**

- Roles are fixed bundles of permission keys in `packages/contracts/permissions.ts`. They are identical for every business category.
- An owner can grant a manager extra *grantable* permissions (`tenant_memberships.extra_permissions`).
- **App roles are not the staff roster [MS]:**
  - A `staff_members` row describes a person who performs services (for attribution and service assignment). It may have no login.
  - A membership describes someone who uses the app.
  - A one-person business has an owner membership and may have no roster at all.

### 6.2 Tenant permission matrix

✓ = allowed. — = denied. *G* = grantable to a manager by an owner. *branch* = limited to the member's locations (an empty list means all locations).

| Permission key | Feature | Owner | Manager | Staff |
| --- | --- | --- | --- | --- |
| `analytics:read` | Dashboard KPIs and trends | ✓ | ✓ | — (own visits today only) |
| `analytics:staff` | Per-member and per-roster activity | ✓ | ✓ | — |
| `catalog:read` **[MS]** | Services, roster, locations (read) | ✓ | ✓ | ✓ |
| `customers:read` | Search, profiles, histories, rewards | ✓ | ✓ | ✓ |
| `customers:create` | Register customers | ✓ | ✓ | ✓ |
| `customers:update` | Edit details | ✓ | ✓ | ✓ (audited) |
| `customers:deactivate` | Deactivate / reactivate | ✓ | ✓ | — |
| `customers:anonymize` | Irreversible erasure | ✓ (re-auth) | — | — |
| `customers:export` | CSV export | ✓ | *G* | — |
| `customers:rotate_credentials` | Regenerate QR / card link | ✓ | ✓ | ✓ (audited) |
| `qr:resolve` | Scan / identify | ✓ | ✓ | ✓ |
| `visits:create` | Confirm visits (incl. amount for spend programs) | ✓ | ✓ | ✓ *branch* |
| `visits:read` | Visit log | ✓ | ✓ | ✓ |
| `visits:void` | Void visits (cases A/B, §11.9) | ✓ | ✓ | own visit within the void window only [DEC-07] |
| `visits:void_settled` | Void affecting a settled cycle (case C write-off) | ✓ | ✓ | — |
| `rewards:redeem` | Redeem | ✓ | ✓ | ✓ *branch* |
| `rewards:cancel` | Cancel an available reward | ✓ | ✓ | — |
| `loyalty:read` | View program, templates, versions | ✓ | ✓ | ✓ |
| `loyalty:manage` | Change rules, earning model, reward; activate/pause | ✓ | *G* | — |
| `loyalty:adjust` | Manual point adjustments (§11.10) | ✓ | *G* | — |
| `services:manage` | Services, prices, durations, attributes, staff assignment | ✓ | ✓ | — |
| `branches:manage` | Locations | ✓ | — | — |
| `tenant:update` | Business profile, branding, settings, notifications | ✓ | — | — |
| `tenant:category` **[MS]** | Change business category (re-auth) | ✓ | — | — |
| `staff:read` | App members list | ✓ | ✓ | — |
| `staff:manage` | Invite/suspend/remove members (managers: `staff` role only); manage roster | ✓ | ✓ | — |
| `staff:roles` | Change roles, grant extra permissions | ✓ | — | — |
| `wallet:resync` | Force a pass update | ✓ | ✓ | — |
| `audit:read` | Tenant audit log | ✓ | ✓ | — |
| `billing:read` | Subscription, invoices, payments | ✓ | — | — |
| `billing:manage` | Checkout, change plan, cancel, resume | ✓ (re-auth for cancel) | — | — |

### 6.3 Platform permission matrix

| Permission key | Feature | Super Admin | Support | Billing Admin |
| --- | --- | --- | --- | --- |
| `platform:analytics` | Overview, loyalty monitor (revenue only with `platform:revenue`) | ✓ | ✓ | ✓ |
| `platform:revenue` | MRR, revenue analytics | ✓ | — | ✓ |
| `platform:tenants:read` | Tenant list and detail | ✓ | ✓ | ✓ |
| `platform:tenant_data:read` | Customers and visits of a tenant (reason required, masked phones) | ✓ | ✓ | — |
| `platform:tenants:status` | Suspend, reactivate, cancel, archive | ✓ | — | ✓ (billing reasons only) |
| `platform:categories` **[MS]** | Business categories, templates, attribute definitions, capability overrides | ✓ | — | — |
| `platform:approvals` | Request or approve two-person actions | ✓ | — | — |
| `platform:tenants:purge` | Execute an approved purge | ✓ | — | — |
| `platform:plans` | Plans and entitlements | ✓ | — | — |
| `platform:billing` | Subscriptions, invoices, manual payments, refunds, credit notes | ✓ | — | ✓ |
| `platform:support_actions` | Resend invitations, reset owner MFA, unlock accounts | ✓ | ✓ | — |
| `platform:users` | Platform users and roles | ✓ | — | — |
| `platform:audit` | Platform audit (scoped for support and billing) | ✓ | ✓ (scoped) | ✓ (scoped) |
| `platform:wallet_health` | Wallet health, dead-letter retry | ✓ | ✓ | — |
| `platform:config` | Platform settings, feature flags, certificate status | ✓ | — | — |

### 6.4 Enforcement rules

1. Route middleware checks the permission. Services re-check resource-level rules:
   - staff location (branch) scope;
   - "own visit within window" for voids;
   - managers manage `staff`-role members only;
   - roster entries and services belong to the tenant.
2. **Re-authentication** within 10 minutes is required for:
   - anonymization, subscription cancellation and category change;
   - role changes to or from owner, and granting extra permissions;
   - disabling MFA and large manual adjustments (§11.10);
   - platform: TOTP for purge, refunds, role changes, plan price changes and retiring categories.
3. **Last owner:** changing or removing an owner takes the tenant row `FOR UPDATE` (L1, §10) → `409 LAST_OWNER`.
4. The full role × permission matrix is generated from `permissions.ts` and tested (§26.5).
5. No impersonation in v1. Platform staff never act as tenant users, and the database grants prevent platform writes to loyalty data.

## 7. Database conventions and table catalog

### 7.1 Conventions

| Topic | Rule |
| --- | --- |
| Engine | PostgreSQL 17+ (16 acceptable; then UUIDv7 generated in the application) |
| Primary keys | `uuid`, UUIDv7 generated by the application |
| Tenant keys | Every tenant-owned table has `tenant_id uuid not null`, `unique (tenant_id, id)` and composite FKs (§5.7) |
| Time | `timestamptz`, UTC. `created_at` on every table. `updated_at` on mutable tables (trigger `set_updated_at`) |
| Append-only tables | No `updated_at`; trigger `reject_mutation` blocks UPDATE/DELETE |
| Money | `bigint` minor units + `currency char(3)`. TND has 3 decimals. Never floating point |
| Identifiers | `citext` for emails and slugs; E.164 phones; category and template codes `^[a-z][a-z0-9_]+$` |
| Status columns | `text` + `check (status in (…))`; transitions in services |
| Deletion | Business records are never deleted by the application; retention deletes only through `lp_maintenance` functions (§8) |
| JSON **[MS]** | Allowed only for: (1) localized display strings of platform reference data (`{fr, ar, en}`, checked by `is_localized_text`); (2) validated blobs that are never queried relationally (`branding`, `settings`, `address`, `opening_hours`, snapshots, enum option lists). **Core business data (services, prices, durations, rules, rewards, points, amounts) is always in typed columns.** Category attributes use typed value columns |
| Naming | snake_case database, camelCase API, identical enum values; no category names in core table or column names |

### 7.2 Table catalog (56 tables)

| # | Table | Category | RLS | Purpose |
| --- | --- | --- | --- | --- |
| 1 | `users` | Identity | G | Login identities for business staff and platform staff |
| 2 | `sessions` | Identity | G | Opaque, revocable sessions per surface |
| 3 | `auth_tokens` | Identity | G | Email verification, password reset, MFA reset tokens (hashed) |
| 4 | `platform_role_assignments` | Identity | G | Platform roles |
| 5 | `auth_events` | Identity / audit | G | Authentication events |
| 6 | `rate_limit_counters` | Infrastructure | G | Fixed-window rate limits (UNLOGGED) |
| 7 | `trial_grants` | Billing / abuse | G | One trial per owner email and phone (hashed) |
| 8 | `business_categories` **[MS]** | Reference | G | Categories: localized names, icon, unit-label defaults, capabilities, status |
| 9 | `category_service_templates` **[MS]** | Reference | G | Suggested services per category |
| 10 | `category_loyalty_templates` **[MS]** | Reference | G | Suggested loyalty program configurations per category |
| 11 | `service_attribute_definitions` **[MS]** | Reference | G | Typed, category-specific service fields |
| 12 | `tenants` | Tenant root | R | Business: category, profile, status, branding, settings |
| 13 | `tenant_capability_overrides` **[MS]** | Tenant | T | Platform-set capability switches per tenant |
| 14 | `tenant_memberships` | Tenant | T | App users ↔ business, role, status |
| 15 | `membership_branches` | Tenant | T | Location scope of members |
| 16 | `invitations` | Tenant | T | Pending member invitations |
| 17 | `branches` | Tenant | T | Locations (address, coordinates, opening hours) |
| 18 | `staff_members` **[MS]** | Tenant | T | Roster of people who perform services (login optional) |
| 19 | `services` | Tenant | T | Generic services: description, price type, optional duration |
| 20 | `service_staff` **[MS]** | Tenant | T | Optional service ↔ roster assignment |
| 21 | `service_attribute_values` **[MS]** | Tenant | T | Typed values of category attributes per service |
| 22 | `uploads` | Tenant | T | Logo uploads and validation state |
| 23 | `customers` | Tenant | T | Business-specific customer profiles |
| 24 | `customer_credentials` | Tenant | T | Hashed card-link and QR credentials |
| 25 | `customer_consent_events` | Tenant | T | Append-only consent history |
| 26 | `customer_exports` | Tenant | T | Async CSV exports |
| 27 | `loyalty_programs` | Tenant | T | Program (one per tenant in MVP) |
| 28 | `loyalty_program_versions` | Tenant | T | Immutable rules: earning model, threshold, labels, reward |
| 29 | `loyalty_program_version_services` | Tenant | T | Eligible services (+ points for `per_service`) |
| 30 | `loyalty_cycles` | Tenant | T | Progress runs toward a reward (ledger projection) |
| 31 | `visits` | Tenant | T | Confirmed customer interactions (points, optional amounts, performer) |
| 32 | `visit_services` | Tenant | T | Visit lines (quantity, price snapshot, eligibility, points) |
| 33 | `loyalty_ledger_entries` | Tenant | T | Authoritative immutable point movements |
| 34 | `loyalty_recalculations` | Tenant | T | One row per tail replay |
| 35 | `rewards` | Tenant | T | One per completed cycle; typed reward snapshot |
| 36 | `idempotency_keys` | Tenant | T | Replayable responses |
| 37 | `wallet_provider_objects` | Wallet | T | Per-tenant provider resources |
| 38 | `wallet_passes` | Wallet | T | One pass per customer per provider |
| 39 | `wallet_devices` | Wallet | G | Apple devices and push tokens |
| 40 | `wallet_registrations` | Wallet | T | Device ↔ pass |
| 41 | `wallet_update_logs` | Wallet | T | Provider update attempts |
| 42 | `plans` | Billing | G | Sellable plans and prices |
| 43 | `plan_entitlements` | Billing | G | Entitlement values per plan |
| 44 | `subscriptions` | Billing | T | Tenant plan, period, status |
| 45 | `invoice_number_series` | Billing | G | Gapless numbering counters |
| 46 | `invoices` | Billing | T | Invoices and credit notes |
| 47 | `invoice_lines` | Billing | T | Line items |
| 48 | `payments` | Billing | T | Manual and gateway payments |
| 49 | `refunds` | Billing | T | Refunds linked to credit notes |
| 50 | `payment_events` | Billing | G | Raw provider notifications |
| 51 | `usage_records` | Billing | T | Daily usage snapshots |
| 52 | `notifications` | Messaging | T | Outbound message log |
| 53 | `platform_settings` | Platform | G | Configuration and feature flags |
| 54 | `platform_approvals` | Platform | G | Two-person approvals |
| 55 | `platform_daily_metrics` | Platform | G | Daily platform metric snapshots (incl. per category) |
| 56 | `audit_logs` | Audit | T | Append-only audit trail |

**Deliberately not in the core:**

- Category-specific tables (they belong to extension modules, §3.6).
- Appointment, vehicle, package or product tables [FUTURE].
- A cross-business person table.
- Per-tenant role tables.
- An analytics warehouse.
- An outbox table (the fallback only, §18.6).

## 8. Data retention, deletion and anonymization

| Data | Retention | Mechanism |
| --- | --- | --- |
| Active tenant data | Life of the subscription | — |
| Cancelled tenant | Read-only 30 days → `archived` | Status job (§14) |
| Archived tenant | 90 days, then operational data purged after two-person approval | `purge_tenant_operational_data` (owned by `lp_maintenance`, executable by `lp_platform`): deletes customers, credentials, loyalty, wallet, notifications, uploads, exports, service attribute values, service–staff assignments, staff roster, services, capability overrides, memberships and locations in dependency order, and sets `tenants.purged_at`. Keeps the `tenants` row with name/legal name, plus invoices, invoice lines, payments, refunds, subscriptions and audit logs (accounting) |
| Deactivated customer | Kept (history and rewards) | Reactivation possible |
| Customer erasure request | Immediate anonymization | `customers:anonymize` (§13.6): names → "Anonymized", phone/email NULL, consent cleared, credentials revoked, wallet passes revoked; visits, ledger and rewards kept as anonymous history |
| Inactive customers | Anonymized after 24 months without visits **[DEC-20]** | Monthly per-tenant job |
| `sessions` | Deleted 7 days after expiry or revocation | `purge_expired_rows()` nightly |
| `auth_tokens`, `idempotency_keys`, `rate_limit_counters` | Deleted 48 h after expiry | Nightly |
| `customer_exports` files | Object deleted 24 h after ready; row kept 90 days | Nightly |
| `wallet_update_logs` | 90 days | Nightly |
| `auth_events` | 180 days | Nightly |
| `notifications` | Content fields cleared after 90 days; row kept 1 year | Nightly |
| `audit_logs` | 2 years (tenant actions), 5 years (platform and billing) **[DEC-20]** | Monthly partition drop; platform/billing rows copied to a long-retention partition set first |
| Invoices, payments, refunds | 10 years **[EXT-05: confirm the Tunisian legal period]** | Never purged with the tenant |
| Backups | 7 daily, 4 weekly, 12 monthly | Provider + offsite dump (§27) |

---

## 9. Complete schema (DDL)

This is the target schema, organized by migration. It is a specification, not migration files to run as-is. Each tenant table calls `enable_tenant_rls` and `attach_updated_at` (if mutable) in the **same** migration that creates it. Grants follow §5.5.

### 9.1 `0001_foundation.sql`

```sql
create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists btree_gin;

-- app_current_tenant(), app_current_user(), enable_tenant_rls(): see §5.4

create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create function attach_updated_at(t regclass) returns void language plpgsql as $$
begin
  execute format('create trigger set_updated_at before update on %s
                  for each row execute function set_updated_at()', t);
end $$;

-- Append-only guard. Retention deletes run as lp_maintenance, which is exempt.
create function reject_mutation() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_has_role(current_user, 'lp_maintenance', 'USAGE') then
    return old;
  end if;
  raise exception '% is append-only (% rejected)', tg_table_name, tg_op using errcode = '0A000';
end $$;

create function make_append_only(t regclass) returns void language plpgsql as $$
begin
  execute format('create trigger append_only before update or delete on %s
                  for each row execute function reject_mutation()', t);
end $$;
```

### 9.2 `0002_identity.sql`

```sql
create table users (
  id                       uuid primary key,
  email                    citext not null unique,
  email_verified_at        timestamptz,
  password_hash            text not null,
  full_name                text not null check (length(full_name) between 1 and 120),
  locale                   text not null default 'fr' check (locale in ('fr','ar','en')),
  mfa_totp_secret_enc      bytea,
  mfa_key_version          smallint,
  mfa_enabled_at           timestamptz,
  mfa_recovery_code_hashes text[] not null default '{}',
  status                   text not null default 'active' check (status in ('active','locked','disabled')),
  failed_login_count       int  not null default 0 check (failed_login_count >= 0),
  locked_until             timestamptz,
  password_changed_at      timestamptz not null default now(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check ((mfa_enabled_at is null) = (mfa_totp_secret_enc is null)),
  check ((mfa_totp_secret_enc is null) = (mfa_key_version is null))
);
select attach_updated_at('users');

create table sessions (
  id                 uuid primary key,
  token_hash         bytea not null unique,                -- sha256(cookie value)
  csrf_token_hash    bytea not null,                       -- sha256(csrf token)
  user_id            uuid  not null references users(id) on delete cascade,
  scope              text  not null check (scope in ('tenant_app','platform')),
  mfa_verified_at    timestamptz,
  reauthenticated_at timestamptz,
  ip                 inet,
  user_agent         text check (length(user_agent) <= 512),
  created_at         timestamptz not null default now(),
  last_seen_at       timestamptz not null default now(),
  idle_expires_at    timestamptz not null,
  expires_at         timestamptz not null,
  revoked_at         timestamptz,
  revoked_reason     text check (revoked_reason in ('logout','password_reset','mfa_reset','admin','user_disabled','rotation')),
  check (idle_expires_at <= expires_at),
  check (scope <> 'platform' or mfa_verified_at is not null),
  check ((revoked_at is null) = (revoked_reason is null))
);
create index sessions_user_active on sessions (user_id) where revoked_at is null;
create index sessions_expiry      on sessions (expires_at);

create table auth_tokens (
  id          uuid primary key,
  user_id     uuid not null references users(id) on delete cascade,
  purpose     text not null check (purpose in ('email_verify','password_reset','mfa_reset')),
  token_hash  bytea not null unique,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index auth_tokens_user on auth_tokens (user_id, purpose) where consumed_at is null;

create table platform_role_assignments (
  id         uuid primary key,
  user_id    uuid not null references users(id),
  role       text not null check (role in ('super_admin','support','billing_admin')),
  granted_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  check ((revoked_at is null) = (revoked_by is null)),
  check (granted_by <> user_id)
);
create unique index platform_roles_active on platform_role_assignments (user_id, role) where revoked_at is null;

create table auth_events (
  id         uuid primary key,
  user_id    uuid references users(id) on delete set null,
  email_hash bytea,                                         -- sha256(lower(email)) for unknown users
  event      text not null check (event in ('login_success','login_failure','lockout','logout','mfa_success',
              'mfa_failure','password_reset_requested','password_reset','mfa_enabled','mfa_disabled','mfa_reset')),
  surface    text not null check (surface in ('tenant_app','platform')),
  ip         inet,
  user_agent text,
  created_at timestamptz not null default now()
);
select make_append_only('auth_events');
create index auth_events_user on auth_events (user_id, created_at desc);
create index auth_events_ip   on auth_events (ip, created_at desc);

create unlogged table rate_limit_counters (
  bucket_key   text        not null,                         -- e.g. 'login:ip:203.0.113.7'
  window_start timestamptz not null,
  count        int         not null default 0 check (count >= 0),
  expires_at   timestamptz not null,
  primary key (bucket_key, window_start)
);
create index rate_limit_expiry on rate_limit_counters (expires_at);
-- increment: insert … on conflict (bucket_key, window_start) do update set count = count + 1 returning count
```

### 9.3 `0003_categories_tenancy_catalog.sql` [MS]

```sql
-- ── Localized display text: the one documented jsonb use for reference data ──
-- Shape: {"fr": "…", "ar": "…", "en": "…"}; "fr" required. Validated by this check + Zod.
create function is_localized_text(j jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(j) = 'object' and j ? 'fr'
     and not exists (select 1 from jsonb_object_keys(j) k where k not in ('fr','ar','en'))
$$;

-- ── Business categories (global, platform-managed) ──
create table business_categories (
  id                           uuid primary key,
  code                         text not null unique check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name                         jsonb not null check (is_localized_text(name)),
  description                  jsonb check (description is null or is_localized_text(description)),
  icon_key                     text not null check (icon_key ~ '^[a-z0-9-]{1,40}$'),   -- from the UI icon set
  status                       text not null default 'active' check (status in ('active','hidden','retired')),
  default_unit_label_singular  jsonb not null check (is_localized_text(default_unit_label_singular)),
  default_unit_label_plural    jsonb not null check (is_localized_text(default_unit_label_plural)),
  capabilities                 text[] not null default '{}'
                               check (capabilities <@ array['service_attributes','appointments','vehicles',
                                                            'prepaid_packages','product_sales']::text[]),
  sort_order                   int not null default 0,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now()
);
select attach_updated_at('business_categories');
-- 'hidden': not offered at sign-up, existing tenants unaffected; 'retired': same, plus admin warning.

create table category_service_templates (
  id                       uuid primary key,
  category_id              uuid not null references business_categories(id),
  name                     jsonb not null check (is_localized_text(name)),
  description              jsonb check (description is null or is_localized_text(description)),
  price_type               text not null default 'fixed' check (price_type in ('fixed','from','variable','free')),
  default_price_minor      bigint check (default_price_minor >= 0),
  default_duration_minutes int check (default_duration_minutes between 1 and 1440),
  loyalty_eligible         boolean not null default true,
  sort_order               int not null default 0,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
select attach_updated_at('category_service_templates');
create index category_service_templates_cat on category_service_templates (category_id, sort_order);

create table category_loyalty_templates (
  id                         uuid primary key,
  category_id                uuid not null references business_categories(id),
  code                       text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  is_default                 boolean not null default false,
  name                       jsonb not null check (is_localized_text(name)),             -- "Stamp card", "Spend & save"
  earning_model              text not null check (earning_model in ('per_visit','per_service','per_amount')),
  points_per_visit           int check (points_per_visit between 1 and 1000),
  amount_unit_minor          bigint check (amount_unit_minor >= 1),
  points_per_amount_unit     int check (points_per_amount_unit between 1 and 1000),
  max_points_per_visit       int check (max_points_per_visit between 1 and 100000),
  required_points            int not null check (required_points between 1 and 10000),
  reward_type                text not null check (reward_type in ('free_service','discount_percent','discount_amount','custom')),
  reward_name                jsonb not null check (is_localized_text(reward_name)),
  reward_service_template_id uuid references category_service_templates(id),           -- free_service suggestion
  reward_discount_bp         int check (reward_discount_bp between 1 and 10000),
  reward_amount_minor        bigint check (reward_amount_minor >= 1),
  reward_validity_days       int check (reward_validity_days between 1 and 730),
  min_minutes_between_visits int not null default 0 check (min_minutes_between_visits between 0 and 10080),
  unit_label_singular        jsonb check (unit_label_singular is null or is_localized_text(unit_label_singular)),
  unit_label_plural          jsonb check (unit_label_plural is null or is_localized_text(unit_label_plural)),
  sort_order                 int not null default 0,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  unique (category_id, code),
  check ((earning_model = 'per_visit')  = (points_per_visit is not null)),
  check ((earning_model = 'per_amount') = (amount_unit_minor is not null and points_per_amount_unit is not null)),
  check (earning_model <> 'per_amount' or max_points_per_visit is not null),
  check ((reward_type = 'discount_percent') = (reward_discount_bp is not null)),
  check ((reward_type = 'discount_amount')  = (reward_amount_minor is not null))
);
select attach_updated_at('category_loyalty_templates');
create unique index category_loyalty_one_default on category_loyalty_templates (category_id) where is_default;

create table service_attribute_definitions (
  id           uuid primary key,
  category_id  uuid not null references business_categories(id),
  key          text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label        jsonb not null check (is_localized_text(label)),
  help_text    jsonb check (help_text is null or is_localized_text(help_text)),
  data_type    text not null check (data_type in ('text','integer','decimal','boolean','enum')),
  enum_options jsonb,     -- [{"value":"suv","label":{"fr":"SUV",…}}, …] only for enum; validated by Zod
  is_required  boolean not null default false,
  status       text not null default 'active' check (status in ('active','retired')),
  sort_order   int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (category_id, key),
  unique (category_id, id),
  check ((data_type = 'enum') = (enum_options is not null and jsonb_typeof(enum_options) = 'array'))
);
select attach_updated_at('service_attribute_definitions');

-- ── Tenants ──
create table tenants (
  id                uuid primary key,
  category_id       uuid not null references business_categories(id),          -- [MS]
  slug              citext not null unique check (slug ~ '^[a-z0-9](-?[a-z0-9]){2,39}$'),
  name              text not null check (length(name) between 2 and 80),
  legal_name        text check (length(legal_name) <= 160),
  tax_identifier    text check (length(tax_identifier) <= 40),     -- [EXT-05]
  billing_email     citext,
  contact_email     citext,
  status            text not null default 'pending'
                    check (status in ('pending','trial','active','past_due','suspended','cancelled','archived')),
  status_changed_at timestamptz not null default now(),
  trial_ends_at     timestamptz,
  grace_ends_at     timestamptz,
  cancelled_at      timestamptz,
  archived_at       timestamptz,
  purged_at         timestamptz,
  country_code      char(2) not null default 'TN',
  currency          char(3) not null default 'TND' check (currency ~ '^[A-Z]{3}$'),   -- for service prices / spend
  timezone          text not null default 'Africa/Tunis',
  locale            text not null default 'fr' check (locale in ('fr','ar','en')),
  phone_e164        text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  website_url       text check (website_url ~ '^https://'),
  address           jsonb,                                         -- {line1, line2, city, postalCode, governorate}
  branding          jsonb not null default '{}'::jsonb,            -- {logoUploadId, primaryColor, foregroundColor, labelColor}
  settings          jsonb not null default '{}'::jsonb,            -- §14.5, Zod-validated, schemaVersion field
  onboarding_step   text not null default 'category'
                    check (onboarding_step in ('category','business_details','services','plan','loyalty','staff','activate','done')),
  created_by        uuid not null references users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (status <> 'trial'     or trial_ends_at is not null),
  check (status <> 'past_due'  or grace_ends_at is not null),
  check (status <> 'cancelled' or cancelled_at is not null),
  check (status <> 'archived'  or archived_at  is not null),
  check (purged_at is null or status = 'archived')
);
-- root policy tenant_self: §5.4
select attach_updated_at('tenants');
create index tenants_status   on tenants (status);
create index tenants_category on tenants (category_id);

create table tenant_capability_overrides (
  tenant_id   uuid not null references tenants(id),
  capability  text not null check (capability in ('service_attributes','appointments','vehicles','prepaid_packages','product_sales')),
  enabled     boolean not null,
  reason      text not null check (length(reason) >= 5),
  set_by      uuid not null references users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, capability)
);
select enable_tenant_rls('tenant_capability_overrides'); select attach_updated_at('tenant_capability_overrides');

-- ── Memberships (app users) ──
create table tenant_memberships (
  id                uuid primary key,
  tenant_id         uuid not null references tenants(id),
  user_id           uuid not null references users(id),
  role              text not null check (role in ('owner','manager','staff')),          -- [MS] 'barber' → 'staff'
  status            text not null default 'active' check (status in ('active','suspended','removed')),
  extra_permissions text[] not null default '{}'
                    check (extra_permissions <@ array['loyalty:manage','loyalty:adjust','customers:export']::text[]),
  display_name      text check (length(display_name) <= 80),
  invited_by        uuid,
  removed_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, user_id),
  check ((status = 'removed') = (removed_at is not null)),
  check (role = 'manager' or cardinality(extra_permissions) = 0),
  foreign key (tenant_id, invited_by) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('tenant_memberships'); select attach_updated_at('tenant_memberships');
create index memberships_user on tenant_memberships (user_id) where status = 'active';

create table branches (                                   -- "locations" in the UI
  id         uuid primary key,
  tenant_id  uuid not null references tenants(id),
  name       text not null check (length(name) between 1 and 80),
  address    jsonb,
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  latitude   numeric(9,6) check (latitude  between -90  and 90),
  longitude  numeric(9,6) check (longitude between -180 and 180),
  opening_hours jsonb,                                    -- validated weekly schedule; display only
  status     text not null default 'active' check (status in ('active','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  check ((latitude is null) = (longitude is null))
);
select enable_tenant_rls('branches'); select attach_updated_at('branches');

create table membership_branches (
  tenant_id     uuid not null,
  membership_id uuid not null,
  branch_id     uuid not null,
  created_at    timestamptz not null default now(),
  primary key (membership_id, branch_id),
  foreign key (tenant_id, membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, branch_id)     references branches (tenant_id, id)
);
select enable_tenant_rls('membership_branches');
create index membership_branches_branch on membership_branches (tenant_id, branch_id);

create table invitations (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  email                    citext not null,
  role                     text not null check (role in ('owner','manager','staff')),
  branch_ids               uuid[] not null default '{}',   -- validated at acceptance via membership_branches FKs
  create_staff_profile     boolean not null default true,   -- also create a staff_members roster entry
  token_hash               bytea not null unique,
  status                   text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by_membership_id uuid not null,
  expires_at               timestamptz not null,
  accepted_at              timestamptz,
  accepted_user_id         uuid references users(id),
  revoked_at               timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, invited_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'accepted') = (accepted_at is not null and accepted_user_id is not null)),
  check ((status = 'revoked') = (revoked_at is not null))
);
select enable_tenant_rls('invitations'); select attach_updated_at('invitations');
create unique index invitations_pending_email on invitations (tenant_id, email) where status = 'pending';

-- ── Staff roster [MS]: people who perform services; login is optional ──
create table staff_members (
  id            uuid primary key,
  tenant_id     uuid not null references tenants(id),
  display_name  text not null check (length(display_name) between 1 and 80),
  title         text check (length(title) <= 60),                 -- free text: "Therapist", "Detailer", "Coach"
  membership_id uuid,                                              -- linked app account, if any
  status        text not null default 'active' check (status in ('active','inactive')),
  display_order int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, membership_id) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('staff_members'); select attach_updated_at('staff_members');
create unique index staff_members_membership on staff_members (tenant_id, membership_id) where membership_id is not null;

-- ── Services [MS]: generic; duration and staff are optional ──
create table services (
  id               uuid primary key,
  tenant_id        uuid not null references tenants(id),
  name             text not null check (length(name) between 1 and 80),
  description      text check (length(description) <= 500),
  price_type       text not null default 'fixed' check (price_type in ('fixed','from','variable','free')),
  price_minor      bigint check (price_minor >= 0),                -- tenant currency; display + prefill only
  duration_minutes int check (duration_minutes between 1 and 1440), -- null = not applicable (walk-in, wash, product)
  status           text not null default 'active' check (status in ('active','archived')),
  display_order    int not null default 0,
  source_template_id uuid references category_service_templates(id), -- provenance only; no live link
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  check ((price_type in ('fixed','from')) = (price_minor is not null)),
  check (price_type <> 'free' or price_minor is null)
);
select enable_tenant_rls('services'); select attach_updated_at('services');

create table service_staff (                               -- optional: who can perform a service
  tenant_id       uuid not null,
  service_id      uuid not null,
  staff_member_id uuid not null,
  created_at      timestamptz not null default now(),
  primary key (service_id, staff_member_id),
  foreign key (tenant_id, service_id)      references services (tenant_id, id),
  foreign key (tenant_id, staff_member_id) references staff_members (tenant_id, id)
);
select enable_tenant_rls('service_staff');
create index service_staff_member on service_staff (tenant_id, staff_member_id);

-- ── Typed category attributes on services [MS] ──
create table service_attribute_values (
  tenant_id       uuid not null,
  service_id      uuid not null,
  definition_id   uuid not null references service_attribute_definitions(id),
  value_text      text check (length(value_text) <= 200),
  value_integer   bigint,
  value_decimal   numeric(14,3),
  value_boolean   boolean,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (service_id, definition_id),
  foreign key (tenant_id, service_id) references services (tenant_id, id),
  check (num_nonnulls(value_text, value_integer, value_decimal, value_boolean) = 1)
);
select enable_tenant_rls('service_attribute_values'); select attach_updated_at('service_attribute_values');
-- The service layer checks: definition belongs to the tenant's current category, data_type matches
-- the populated column, enum value ∈ enum_options. Values for definitions of a former category are
-- kept but hidden (DEC-26).

create table uploads (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  purpose                  text not null check (purpose in ('tenant_logo')),
  object_key               text not null unique,
  content_type             text not null check (content_type in ('image/png','image/jpeg','image/webp')),
  size_bytes               int  not null check (size_bytes between 1 and 1048576),
  status                   text not null default 'pending' check (status in ('pending','ready','rejected')),
  rejection_reason         text,
  processed_object_key     text,
  created_by_membership_id uuid not null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'rejected') = (rejection_reason is not null))
);
select enable_tenant_rls('uploads'); select attach_updated_at('uploads');

-- v_member_profiles: §5.5; resolve_membership(s), resolve_invitation: §5.6
-- Seed: the eight categories of §1.3 with their service and loyalty templates and
-- one attribute definition (car_wash_detailing.vehicle_class, enum compact|sedan|suv|van).
```

### 9.4 `0004_audit.sql`

```sql
create table audit_logs (
  id                  uuid not null,
  tenant_id           uuid,                                    -- null only for platform-wide events (lp_platform)
  actor_type          text not null check (actor_type in ('user','platform','system','customer')),
  actor_user_id       uuid,
  actor_membership_id uuid,
  action              text not null check (action ~ '^[a-z_]+\.[a-z_.]+$'),   -- e.g. 'visit.voided'
  target_type         text,
  target_id           uuid,
  reason              text,
  metadata            jsonb not null default '{}'::jsonb,
  ip                  inet,
  user_agent          text,
  request_id          text,
  created_at          timestamptz not null default now(),
  primary key (created_at, id)
) partition by range (created_at);
select enable_tenant_rls('audit_logs');
select make_append_only('audit_logs');
create index audit_tenant_time on audit_logs (tenant_id, created_at desc);
create index audit_target      on audit_logs (tenant_id, target_type, target_id);
-- partitions: create_audit_partitions(3) here and monthly by cron; lp_app has no grants on partitions
```

### 9.5 `0005_plans_subscriptions.sql` (Phase 3) [V2: moved earlier]

```sql
create table plans (
  id                  uuid primary key,
  code                text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name                text not null,
  description         text,
  status              text not null default 'active' check (status in ('active','retired')),
  currency            char(3) not null default 'TND' check (currency ~ '^[A-Z]{3}$'),
  price_monthly_minor bigint check (price_monthly_minor >= 0),
  price_annual_minor  bigint check (price_annual_minor  >= 0),
  trial_days          int not null default 14 check (trial_days between 0 and 90),
  is_public           boolean not null default true,
  sort_order          int not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (price_monthly_minor is not null or price_annual_minor is not null)
);
select attach_updated_at('plans');

create table plan_entitlements (
  plan_id    uuid not null references plans(id),
  key        text not null,               -- validated against the entitlement registry (§15.8)
  value      jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, key)
);
select attach_updated_at('plan_entitlements');

create table subscriptions (
  id                    uuid primary key,
  tenant_id             uuid not null references tenants(id),
  plan_id               uuid not null references plans(id),
  status                text not null check (status in ('trialing','active','past_due','suspended','cancelled','expired')),
  billing_interval      text not null check (billing_interval in ('month','year')),
  price_minor           bigint not null check (price_minor >= 0),      -- snapshot at start/renewal
  currency              char(3) not null,
  trial_ends_at         timestamptz,
  current_period_start  timestamptz not null,
  current_period_end    timestamptz not null,
  cancel_at_period_end  boolean not null default false,
  cancelled_at          timestamptz,
  grace_ends_at         timestamptz,
  pending_plan_id       uuid references plans(id),                     -- scheduled downgrade/interval change
  pending_interval      text check (pending_interval in ('month','year')),
  entitlement_overrides jsonb not null default '{}'::jsonb,
  overrides_expire_at   timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, id),
  check (current_period_end > current_period_start),
  check (status <> 'trialing' or trial_ends_at is not null),
  check (status <> 'past_due' or grace_ends_at is not null),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((pending_plan_id is null) = (pending_interval is null))
);
select enable_tenant_rls('subscriptions'); select attach_updated_at('subscriptions');
create unique index subscriptions_one_live on subscriptions (tenant_id)
  where status in ('trialing','active','past_due','suspended');
create index subscriptions_period_end on subscriptions (current_period_end) where status in ('trialing','active','past_due');

create table trial_grants (
  id         uuid primary key,
  email_hash bytea not null unique,                -- HMAC(TOKEN_PEPPER, lower(email))
  phone_hash bytea unique,                         -- HMAC(TOKEN_PEPPER, e164)
  tenant_id  uuid not null references tenants(id),
  created_at timestamptz not null default now()
);

create table platform_settings (
  key        text primary key check (key ~ '^[a-z0-9_.]+$'),
  value      jsonb not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
-- seeds: billing.grace_days=7, lifecycle.suspended_to_cancelled_days=30, lifecycle.cancelled_readonly_days=30,
-- lifecycle.archive_to_purge_days=90, wallet.apple.enabled=false, wallet.google.enabled=false,
-- billing.tax_rules (effective-dated, [EXT-05]), plan seed rows (§15.8)
```

### 9.6 `0006_customers.sql` (Phase 5)

```sql
create table customers (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  member_code              text not null check (member_code ~ '^[A-HJ-NP-Z2-9]{8}$'),  -- random, shown on passes
  first_name               text not null check (length(first_name) between 1 and 60),
  last_name                text check (length(last_name) <= 60),
  phone_e164               text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  email                    citext,
  preferred_locale         text check (preferred_locale in ('fr','ar','en')),
  status                   text not null default 'active' check (status in ('active','deactivated','anonymized')),
  source                   text not null check (source in ('staff','self_signup','import')),
  home_branch_id           uuid,
  marketing_consent_at     timestamptz,
  marketing_channels       text[] not null default '{}'
                           check (marketing_channels <@ array['email','sms','whatsapp']::text[]),
  last_visit_at            timestamptz,                         -- denormalized in the visit transaction
  deactivated_at           timestamptz,
  deactivation_reason      text,
  anonymized_at            timestamptz,
  created_by_membership_id uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, member_code),
  foreign key (tenant_id, home_branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check (marketing_consent_at is not null or cardinality(marketing_channels) = 0),
  check ((status = 'deactivated') = (deactivated_at is not null and anonymized_at is null)),
  check ((status = 'anonymized') = (anonymized_at is not null)),
  check (status <> 'anonymized' or (phone_e164 is null and email is null and last_name is null))
);
select enable_tenant_rls('customers'); select attach_updated_at('customers');
create unique index customers_phone_uq on customers (tenant_id, phone_e164) where phone_e164 is not null;
create index customers_name_search on customers using gin (tenant_id, (first_name || ' ' || coalesce(last_name, '')) gin_trgm_ops);
create index customers_recent      on customers (tenant_id, created_at desc);
create index customers_inactive    on customers (tenant_id, last_visit_at) where status = 'active';

create table customer_credentials (
  id                       uuid primary key,
  tenant_id                uuid not null,
  customer_id              uuid not null,
  kind                     text not null check (kind in ('card_link','qr')),
  token_hash               bytea not null unique,     -- HMAC-SHA256(TOKEN_PEPPER_v, kind || ':' || token) §12.2
  hash_key_version         smallint not null,
  derivation_key_version   smallint,                  -- QR only (QR_DERIVATION_KEY_v)
  token_hint               text not null check (length(token_hint) = 4),
  status                   text not null default 'active' check (status in ('active','revoked')),
  revoked_at               timestamptz,
  revoked_reason           text check (revoked_reason in ('rotated','customer_deactivated','customer_anonymized',
                                                         'key_rotation','tenant_archived')),
  revoked_by_membership_id uuid,
  last_used_at             timestamptz,
  created_by_membership_id uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, revoked_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((kind = 'qr') = (derivation_key_version is not null)),
  check ((status = 'revoked') = (revoked_at is not null and revoked_reason is not null))
);
select enable_tenant_rls('customer_credentials'); select attach_updated_at('customer_credentials');
create unique index credentials_one_active on customer_credentials (tenant_id, customer_id, kind) where status = 'active';

create table customer_consent_events (
  id                  uuid primary key,
  tenant_id           uuid not null,
  customer_id         uuid not null,
  granted             boolean not null,
  channels            text[] not null default '{}' check (channels <@ array['email','sms','whatsapp']::text[]),
  source              text not null check (source in ('card','staff','self_signup','anonymization')),
  actor_membership_id uuid,
  ip                  inet,
  created_at          timestamptz not null default now(),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id),
  check (granted or cardinality(channels) = 0)
);
select enable_tenant_rls('customer_consent_events'); select make_append_only('customer_consent_events');
create index consent_customer on customer_consent_events (tenant_id, customer_id, created_at desc);

create table customer_exports (
  id                         uuid primary key,
  tenant_id                  uuid not null,
  requested_by_membership_id uuid not null,
  filters                    jsonb not null default '{}'::jsonb,
  status                     text not null default 'queued' check (status in ('queued','running','ready','failed','expired')),
  object_key                 text,
  row_count                  int check (row_count >= 0),
  error                      text,
  completed_at               timestamptz,
  expires_at                 timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, requested_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'ready') = (object_key is not null and completed_at is not null and expires_at is not null))
);
select enable_tenant_rls('customer_exports'); select attach_updated_at('customer_exports');

-- resolve_card_link: §5.6
```

### 9.7 `0007_loyalty_programs.sql` (Phase 6) [MS: configurable earning and reward models]

```sql
create table loyalty_programs (
  id                 uuid primary key,
  tenant_id          uuid not null references tenants(id),
  status             text not null default 'draft' check (status in ('draft','active','paused')),
  current_version_id uuid,
  activated_at       timestamptz,
  paused_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  check (status = 'draft' or current_version_id is not null),
  check ((status = 'paused') = (paused_at is not null))
);
select enable_tenant_rls('loyalty_programs'); select attach_updated_at('loyalty_programs');
-- MVP: one program per tenant. Enforced by this index; dropping it later enables multiple programs
-- without migrating history, because cycles, ledger entries and rewards are already keyed by program.
create unique index loyalty_one_program_per_tenant on loyalty_programs (tenant_id);

create table loyalty_program_versions (                    -- immutable (append-only trigger)
  id                         uuid primary key,
  tenant_id                  uuid not null,
  program_id                 uuid not null,
  version_no                 int  not null check (version_no >= 1),
  source_template_id         uuid references category_loyalty_templates(id),   -- provenance only
  -- earning
  earning_model              text not null check (earning_model in ('per_visit','per_service','per_amount')),
  points_per_visit           int    check (points_per_visit between 1 and 1000),
  amount_unit_minor          bigint check (amount_unit_minor >= 1),             -- e.g. 1000 = 1 TND
  points_per_amount_unit     int    check (points_per_amount_unit between 1 and 1000),
  max_points_per_visit       int    check (max_points_per_visit between 1 and 100000),
  all_services_eligible      boolean not null default false,
  -- threshold and display
  required_points            int  not null check (required_points between 1 and 10000),
  unit_label_singular        text not null check (length(unit_label_singular) between 1 and 30),   -- "visit", "wash", "point"
  unit_label_plural          text not null check (length(unit_label_plural) between 1 and 30),
  -- reward
  reward_type                text not null check (reward_type in ('free_service','discount_percent','discount_amount','custom')),
  reward_name                text not null check (length(reward_name) between 1 and 80),
  reward_description         text check (length(reward_description) <= 500),
  reward_service_id          uuid,
  reward_discount_bp         int    check (reward_discount_bp between 1 and 10000),
  reward_amount_minor        bigint check (reward_amount_minor >= 1),
  reward_validity_days       int    check (reward_validity_days between 1 and 730),   -- null = never expires
  -- abuse control
  min_minutes_between_visits int  not null default 0 check (min_minutes_between_visits between 0 and 10080),
  created_by_membership_id   uuid not null,
  created_at                 timestamptz not null default now(),
  unique (tenant_id, id),
  unique (program_id, version_no),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, reward_service_id) references services (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((earning_model = 'per_visit')  = (points_per_visit is not null)),
  check ((earning_model = 'per_amount') = (amount_unit_minor is not null and points_per_amount_unit is not null)),
  check (earning_model <> 'per_amount' or max_points_per_visit is not null),
  check (max_points_per_visit is null or max_points_per_visit <= required_points * 10),   -- bounds rewards per visit
  check ((reward_type = 'free_service')     = (reward_service_id is not null)),
  check ((reward_type = 'discount_percent') = (reward_discount_bp is not null)),
  check ((reward_type = 'discount_amount')  = (reward_amount_minor is not null))
);
select enable_tenant_rls('loyalty_program_versions'); select make_append_only('loyalty_program_versions');

alter table loyalty_programs add foreign key (tenant_id, current_version_id)
  references loyalty_program_versions (tenant_id, id) deferrable initially deferred;

create table loyalty_program_version_services (            -- eligibility (+ points for per_service)
  tenant_id          uuid not null,
  program_version_id uuid not null,
  service_id         uuid not null,
  points             int  not null default 1 check (points between 1 and 1000),   -- used only by per_service
  created_at         timestamptz not null default now(),
  primary key (program_version_id, service_id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);
select enable_tenant_rls('loyalty_program_version_services'); select make_append_only('loyalty_program_version_services');
```

### 9.8 `0008_loyalty_core.sql` (Phase 6) [ledger kept from V2; generalized to points]

```sql
create table loyalty_recalculations (
  id                  uuid primary key,
  tenant_id           uuid not null,
  customer_id         uuid not null,
  program_id          uuid not null,
  trigger_type        text not null check (trigger_type in ('visit_void')),
  trigger_visit_id    uuid not null,
  actor_membership_id uuid not null,
  cycles_superseded   int  not null check (cycles_superseded >= 1),
  rewards_cancelled   int  not null check (rewards_cancelled >= 0),
  rewards_issued      int  not null check (rewards_issued >= 0),
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('loyalty_recalculations'); select make_append_only('loyalty_recalculations');

create table loyalty_cycles (
  id                             uuid primary key,
  tenant_id                      uuid not null,
  customer_id                    uuid not null,
  program_id                     uuid not null,                           -- [MS] future multi-program
  program_version_id             uuid not null,
  sequence_no                    int  not null check (sequence_no >= 1),
  required_points                int  not null check (required_points between 1 and 10000),   -- snapshot
  earned_points                  int  not null default 0 check (earned_points >= 0),            -- PROJECTION
  status                         text not null default 'active' check (status in ('active','completed','superseded')),
  started_at                     timestamptz not null,
  completed_at                   timestamptz,
  superseded_at                  timestamptz,
  superseded_by_recalculation_id uuid,
  replaces_cycle_id              uuid,
  created_at                     timestamptz not null default now(),
  updated_at                     timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, superseded_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, replaces_cycle_id) references loyalty_cycles (tenant_id, id),
  check (status <> 'active'     or (completed_at is null and earned_points < required_points)),
  check (status <> 'completed'  or (completed_at is not null and earned_points = required_points)),
  check ((status = 'superseded') = (superseded_at is not null and superseded_by_recalculation_id is not null)),
  check (status <> 'superseded' or earned_points = 0)
);
select enable_tenant_rls('loyalty_cycles'); select attach_updated_at('loyalty_cycles');
create unique index cycles_one_active on loyalty_cycles (tenant_id, customer_id, program_id) where status = 'active';
create unique index cycles_live_seq   on loyalty_cycles (tenant_id, customer_id, program_id, sequence_no) where status <> 'superseded';
create index cycles_customer          on loyalty_cycles (tenant_id, customer_id, program_id, sequence_no);

create table visits (                                     -- a completed customer interaction confirmed by staff
  id                           uuid primary key,
  tenant_id                    uuid not null,
  customer_id                  uuid not null,
  branch_id                    uuid not null,
  recorded_by_membership_id    uuid not null,                         -- app user who confirmed
  performed_by_staff_member_id uuid,                                  -- [MS] optional roster attribution
  program_id                   uuid,                                  -- null when no program existed
  program_version_id           uuid,                                  -- version whose rules computed `points`
  points                       int  not null check (points >= 0),     -- total points earned (may span cycles)
  points_capped                boolean not null default false,        -- max_points_per_visit applied
  amount_minor                 bigint check (amount_minor >= 0),      -- [MS] total spent, optional
  eligible_amount_minor        bigint check (eligible_amount_minor >= 0),   -- required for per_amount
  currency                     char(3),
  source                       text not null check (source in ('qr_scan','manual_search')),
  occurred_at                  timestamptz not null,
  status                       text not null default 'confirmed' check (status in ('confirmed','voided')),
  void_effect                  text check (void_effect in ('no_points','reversed','recalculated','written_off_settled')),
  voided_at                    timestamptz,
  voided_by_membership_id      uuid,
  void_reason                  text check (length(void_reason) between 3 and 500),
  cooldown_overridden          boolean not null default false,
  cooldown_override_reason     text check (length(cooldown_override_reason) between 3 and 500),
  note                         text check (length(note) <= 300),
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, recorded_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, performed_by_staff_member_id) references staff_members (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, voided_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'voided') = (voided_at is not null and voided_by_membership_id is not null
                                and void_reason is not null and void_effect is not null)),
  check (points = 0 or program_version_id is not null),
  check (void_effect <> 'no_points' or points = 0),
  check ((amount_minor is null and eligible_amount_minor is null) or currency is not null),
  check (eligible_amount_minor is null or amount_minor is null or eligible_amount_minor <= amount_minor),
  check (cooldown_overridden = (cooldown_override_reason is not null))
);
select enable_tenant_rls('visits'); select attach_updated_at('visits');
create index visits_customer on visits (tenant_id, customer_id, occurred_at desc);
create index visits_timeline on visits (tenant_id, occurred_at desc);
create index visits_staff    on visits (tenant_id, recorded_by_membership_id, occurred_at desc);
create index visits_performer on visits (tenant_id, performed_by_staff_member_id, occurred_at desc)
  where performed_by_staff_member_id is not null;
create index visits_branch   on visits (tenant_id, branch_id, occurred_at desc);

alter table loyalty_recalculations add foreign key (tenant_id, trigger_visit_id) references visits (tenant_id, id);

create table visit_services (                             -- immutable lines
  tenant_id        uuid not null,
  visit_id         uuid not null,
  service_id       uuid not null,
  quantity         int  not null default 1 check (quantity between 1 and 99),
  unit_price_minor bigint check (unit_price_minor >= 0),    -- optional snapshot (prefills eligible amount)
  eligible         boolean not null,                       -- eligibility under the computing version
  points           int  not null default 0 check (points >= 0),   -- per_service attribution; 0 otherwise
  created_at       timestamptz not null default now(),
  primary key (visit_id, service_id),
  foreign key (tenant_id, visit_id)   references visits (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);
select enable_tenant_rls('visit_services'); select make_append_only('visit_services');
create index visit_services_service on visit_services (tenant_id, service_id);

create table loyalty_ledger_entries (                     -- append-only, authoritative
  id                   uuid primary key,
  tenant_id            uuid not null,
  customer_id          uuid not null,
  program_id           uuid not null,
  cycle_id             uuid not null,
  entry_type           text not null check (entry_type in
                         ('visit_earn','visit_reversal','manual_adjustment','recalc_reversal','recalc_rebook')),
  points               int  not null check (points <> 0 and points between -100000 and 100000),
  visit_id             uuid,
  origin_entry_id      uuid,
  source_adjustment_id uuid,
  adjustment_group_id  uuid,
  adjustment_kind      text check (adjustment_kind in ('goodwill','correction','migration')),
  recalculation_id     uuid,
  reason               text check (length(reason) <= 500),
  actor_type           text not null check (actor_type in ('user','system')),
  actor_membership_id  uuid,
  effective_at         timestamptz not null,
  created_at           timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, visit_id) references visits (tenant_id, id),
  foreign key (tenant_id, origin_entry_id) references loyalty_ledger_entries (tenant_id, id),
  foreign key (tenant_id, source_adjustment_id) references loyalty_ledger_entries (tenant_id, id),
  foreign key (tenant_id, recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id),
  check (entry_type <> 'visit_earn'        or (visit_id is not null and points > 0 and origin_entry_id is null and recalculation_id is null)),
  check (entry_type <> 'visit_reversal'    or (visit_id is not null and points < 0 and origin_entry_id is not null)),
  check (entry_type <> 'manual_adjustment' or (visit_id is null and origin_entry_id is null and adjustment_kind is not null
                                               and adjustment_group_id is not null and length(reason) >= 10
                                               and actor_type = 'user' and actor_membership_id is not null)),
  check (entry_type not in ('recalc_reversal','recalc_rebook') or (recalculation_id is not null and origin_entry_id is not null
                                               and (visit_id is not null) <> (source_adjustment_id is not null))),
  check (entry_type <> 'recalc_reversal' or points < 0),
  check (entry_type <> 'recalc_rebook'   or points > 0),
  check (actor_type <> 'user' or actor_membership_id is not null)
);
select enable_tenant_rls('loyalty_ledger_entries'); select make_append_only('loyalty_ledger_entries');
-- [MS] a visit may earn into several cycles (overflow): one earn entry per (visit, cycle), one reversal per earn
create unique index ledger_one_earn_per_visit_cycle on loyalty_ledger_entries (visit_id, cycle_id) where entry_type = 'visit_earn';
create unique index ledger_one_reversal_per_origin  on loyalty_ledger_entries (origin_entry_id) where entry_type in ('visit_reversal','recalc_reversal');
create index ledger_cycle    on loyalty_ledger_entries (tenant_id, cycle_id);
create index ledger_visit    on loyalty_ledger_entries (tenant_id, visit_id) where visit_id is not null;
create index ledger_customer on loyalty_ledger_entries (tenant_id, customer_id, created_at);

create table rewards (
  id                            uuid primary key,
  tenant_id                     uuid not null,
  customer_id                   uuid not null,
  program_id                    uuid not null,
  cycle_id                      uuid not null unique,        -- exactly one reward per cycle
  program_version_id            uuid not null,
  -- snapshot of the reward definition at issue time [MS]
  reward_type                   text not null check (reward_type in ('free_service','discount_percent','discount_amount','custom')),
  name                          text not null,
  description                   text,
  service_id                    uuid,                         -- free_service
  discount_bp                   int    check (discount_bp between 1 and 10000),
  amount_minor                  bigint check (amount_minor >= 1),
  currency                      char(3),
  status                        text not null default 'available'
                                check (status in ('available','redeemed','expired','cancelled')),
  issued_at                     timestamptz not null,
  expires_at                    timestamptz,
  issued_by_recalculation_id    uuid,
  redeemed_at                   timestamptz,
  redeemed_by_membership_id     uuid,
  redeemed_branch_id            uuid,
  redeemed_value_minor          bigint check (redeemed_value_minor >= 0),   -- optional value given (reporting)
  redemption_note               text check (length(redemption_note) <= 300),
  expired_at                    timestamptz,
  cancelled_at                  timestamptz,
  cancel_kind                   text check (cancel_kind in ('staff','recalculation')),
  cancel_reason                 text check (length(cancel_reason) between 3 and 500),
  cancelled_by_membership_id    uuid,
  cancelled_by_recalculation_id uuid,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id),
  foreign key (tenant_id, redeemed_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, redeemed_branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, cancelled_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, issued_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, cancelled_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  check ((reward_type = 'free_service')     = (service_id is not null)),
  check ((reward_type = 'discount_percent') = (discount_bp is not null)),
  check ((reward_type = 'discount_amount')  = (amount_minor is not null and currency is not null)),
  check (expires_at is null or expires_at > issued_at),
  check ((status = 'redeemed') = (redeemed_at is not null and redeemed_by_membership_id is not null and redeemed_branch_id is not null)),
  check ((status = 'expired')  = (expired_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null and cancel_kind is not null
                                   and cancel_reason is not null and cancelled_by_membership_id is not null)),
  check ((cancel_kind = 'recalculation') = (cancelled_by_recalculation_id is not null))
);
select enable_tenant_rls('rewards'); select attach_updated_at('rewards');
create index rewards_customer on rewards (tenant_id, customer_id, status);
create index rewards_expiring on rewards (tenant_id, expires_at) where status = 'available' and expires_at is not null;
create index rewards_redeemed on rewards (tenant_id, redeemed_at desc) where status = 'redeemed';

create table idempotency_keys (
  tenant_id       uuid  not null references tenants(id),
  key             text  not null check (key ~ '^[A-Za-z0-9_-]{16,64}$'),
  membership_id   uuid  not null,
  endpoint        text  not null,
  request_hash    bytea not null,
  response_status int,
  response_body   jsonb,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '48 hours',
  primary key (tenant_id, key),
  foreign key (tenant_id, membership_id) references tenant_memberships (tenant_id, id),
  check ((response_status is null) = (response_body is null))
);
select enable_tenant_rls('idempotency_keys');
create index idempotency_expiry on idempotency_keys (expires_at);
```

**Database-enforced loyalty invariants (kept from V2, renamed to points):**

```sql
create function assert_cycle_balanced() returns trigger language plpgsql as $$
declare v_cycle uuid; v_earned int; v_sum int;
begin
  v_cycle := case when tg_table_name = 'loyalty_cycles' then new.id else new.cycle_id end;
  select earned_points into v_earned from loyalty_cycles where tenant_id = new.tenant_id and id = v_cycle;
  select coalesce(sum(points), 0) into v_sum
    from loyalty_ledger_entries where tenant_id = new.tenant_id and cycle_id = v_cycle;
  if v_earned is distinct from v_sum then
    raise exception 'cycle % unbalanced: earned=% ledger=%', v_cycle, v_earned, v_sum using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger cycles_balanced after insert or update of earned_points on loyalty_cycles
  deferrable initially deferred for each row execute function assert_cycle_balanced();
create constraint trigger ledger_balanced after insert on loyalty_ledger_entries
  deferrable initially deferred for each row execute function assert_cycle_balanced();

create function assert_completed_cycle_rewarded() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' and not exists
     (select 1 from rewards r where r.tenant_id = new.tenant_id and r.cycle_id = new.id) then
    raise exception 'completed cycle % has no reward', new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger cycles_rewarded after insert or update of status on loyalty_cycles
  deferrable initially deferred for each row execute function assert_completed_cycle_rewarded();

-- visit totals equal the sum of their earn entries at commit (catches partial allocation bugs)
create function assert_visit_points_booked() returns trigger language plpgsql as $$
declare v_sum int;
begin
  if new.points > 0 then
    select coalesce(sum(points), 0) into v_sum from loyalty_ledger_entries
     where tenant_id = new.tenant_id and visit_id = new.id and entry_type = 'visit_earn';
    if v_sum <> new.points then
      raise exception 'visit % points % but earn entries %', new.id, new.points, v_sum using errcode = '23514';
    end if;
  end if;
  return null;
end $$;
create constraint trigger visits_points_booked after insert on visits
  deferrable initially deferred for each row execute function assert_visit_points_booked();
```

Displayed progress therefore **cannot** be edited directly: any change to `earned_points` without matching ledger entries fails at commit.

### 9.9 `0009_jobs.sql`

pg-boss creates and migrates its own schema (`pgboss`) on first start. This migration creates the schema owned by `lp_owner` and grants `lp_app` the privileges pg-boss requires. It also grants `lp_platform` the privileges needed to **send** jobs, plus to consume the `platform.*` queues that `admin-api` processes. pg-boss runs with `migrate: false` in application processes; its schema migrations run in the pre-deploy step as `lp_owner`.

### 9.10 `0010_wallet.sql` (Phase 11)

```sql
create table wallet_provider_objects (
  id                uuid primary key,
  tenant_id         uuid not null references tenants(id),
  provider          text not null check (provider in ('apple','google')),
  object_type       text not null check (object_type in ('loyalty_class')),
  external_id       text not null unique,                  -- '{issuerId}.tenant_{tenantHex}'
  content_hash      bytea,
  content_version   bigint not null default 1,
  delivered_version bigint not null default 0,
  review_status     text,                                  -- as reported by provider
  last_synced_at    timestamptz,
  last_error        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, provider, object_type)
);
select enable_tenant_rls('wallet_provider_objects'); select attach_updated_at('wallet_provider_objects');

create table wallet_passes (
  id                   uuid primary key,
  tenant_id            uuid not null,
  customer_id          uuid not null,
  provider             text not null check (provider in ('apple','google')),
  serial_number        text not null unique,               -- random UUID string; never customer id
  auth_token_hash      bytea,                              -- Apple: HMAC(TOKEN_PEPPER, 'apple_auth:' || token)
  auth_key_version     smallint,
  external_object_id   text unique,                        -- Google object id
  content_version      bigint not null default 1,
  delivered_version    bigint not null default 0,
  content_hash         bytea,
  last_updated_at      timestamptz not null default now(), -- Apple passesUpdatedSince / Last-Modified
  sync_lease_until     timestamptz,                        -- per-pass provider-call lease (§18.7)
  consecutive_failures int  not null default 0 check (consecutive_failures >= 0),
  last_error           text,
  status               text not null default 'active' check (status in ('active','revoked')),
  revoked_at           timestamptz,
  revoked_reason       text check (revoked_reason in ('customer_deactivated','customer_anonymized','tenant_archived','reissued')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  check ((provider = 'apple')  = (auth_token_hash is not null and auth_key_version is not null)),
  check ((provider = 'google') = (external_object_id is not null)),
  check (delivered_version <= content_version),
  check ((status = 'revoked') = (revoked_at is not null and revoked_reason is not null))
);
select enable_tenant_rls('wallet_passes'); select attach_updated_at('wallet_passes');
create unique index wallet_pass_one_active on wallet_passes (tenant_id, customer_id, provider) where status = 'active';
create index wallet_pass_customer on wallet_passes (tenant_id, customer_id);
create index wallet_pass_undelivered on wallet_passes (tenant_id, last_updated_at) where delivered_version < content_version;

create table wallet_devices (
  id                   uuid primary key,
  device_library_id    text not null unique check (length(device_library_id) <= 128),
  push_token           text not null check (length(push_token) <= 256),
  last_registration_at timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
select attach_updated_at('wallet_devices');

create table wallet_registrations (
  tenant_id  uuid not null,
  pass_id    uuid not null,
  device_id  uuid not null references wallet_devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pass_id, device_id),
  foreign key (tenant_id, pass_id) references wallet_passes (tenant_id, id)
);
select enable_tenant_rls('wallet_registrations');
create index wallet_registrations_device on wallet_registrations (device_id);

create table wallet_update_logs (
  id                 uuid primary key,
  tenant_id          uuid not null,
  pass_id            uuid,
  provider_object_id uuid,
  provider           text not null check (provider in ('apple','google')),
  operation          text not null check (operation in ('create','push','patch','insert','class_sync','invalidate')),
  trigger            text not null,                       -- job name
  content_version    bigint not null,
  outcome            text not null check (outcome in ('success','skipped_stale','retry','failed','dead_letter')),
  http_status        int,
  error              text,
  duration_ms        int,
  created_at         timestamptz not null default now(),
  foreign key (tenant_id, pass_id) references wallet_passes (tenant_id, id),
  foreign key (tenant_id, provider_object_id) references wallet_provider_objects (tenant_id, id),
  check ((pass_id is null) <> (provider_object_id is null))
);
select enable_tenant_rls('wallet_update_logs'); select make_append_only('wallet_update_logs');
create index wallet_logs_pass on wallet_update_logs (tenant_id, pass_id, created_at desc);

-- resolve_wallet_pass, apple_serials_for_device: §5.6
```

### 9.11 `0011_billing.sql` (Phase 9)

```sql
create table invoice_number_series (
  series_key    text primary key,                          -- 'INV-2027', 'CN-2027'
  document_type text not null check (document_type in ('invoice','credit_note')),
  year          int  not null check (year between 2026 and 2100),
  prefix        text not null,
  next_number   bigint not null default 1 check (next_number >= 1),
  updated_at    timestamptz not null default now(),
  unique (document_type, year)
);
select attach_updated_at('invoice_number_series');

create table invoices (
  id                    uuid primary key,
  tenant_id             uuid not null,
  subscription_id       uuid not null,
  document_type         text not null default 'invoice' check (document_type in ('invoice','credit_note')),
  corrects_invoice_id   uuid,                               -- credit notes only
  number                text unique,                        -- assigned at issue (§15.3); null while draft
  status                text not null default 'draft' check (status in ('draft','issued','paid','void','uncollectible')),
  currency              char(3) not null,
  subtotal_minor        bigint not null check (subtotal_minor >= 0),
  tax_minor             bigint not null check (tax_minor >= 0),
  stamp_duty_minor      bigint not null default 0 check (stamp_duty_minor >= 0),
  total_minor           bigint not null,
  amount_paid_minor     bigint not null default 0 check (amount_paid_minor >= 0),
  amount_credited_minor bigint not null default 0 check (amount_credited_minor >= 0),
  period_start          timestamptz,
  period_end            timestamptz,
  issued_at             timestamptz,
  due_at                timestamptz,
  paid_at               timestamptz,
  voided_at             timestamptz,
  void_reason           text,
  billing_snapshot      jsonb not null,                     -- legal name, tax id, address, plan, tax rules applied
  pdf_object_key        text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, subscription_id) references subscriptions (tenant_id, id),
  foreign key (tenant_id, corrects_invoice_id) references invoices (tenant_id, id),
  check (total_minor = subtotal_minor + tax_minor + stamp_duty_minor),
  check ((document_type = 'credit_note') = (corrects_invoice_id is not null)),
  check ((status = 'draft') = (number is null)),
  check (status = 'draft' or issued_at is not null),
  check ((status = 'paid') = (paid_at is not null)),
  check ((status = 'void') = (voided_at is not null and void_reason is not null)),
  check (document_type = 'invoice' or status in ('draft','issued','void'))
);
select enable_tenant_rls('invoices'); select attach_updated_at('invoices');
create index invoices_tenant on invoices (tenant_id, issued_at desc);
create index invoices_open   on invoices (due_at) where status = 'issued';
-- trigger invoices_guard_issued: once status <> 'draft', only status, amount_paid_minor, amount_credited_minor,
-- paid_at, voided_at, void_reason, pdf_object_key may change; lines of non-draft invoices are immutable.

create table invoice_lines (
  id                uuid primary key,
  tenant_id         uuid not null,
  invoice_id        uuid not null,
  line_no           int  not null check (line_no >= 1),
  kind              text not null check (kind in ('subscription','proration_charge','proration_credit','adjustment','refund')),
  description       text not null,
  quantity          int  not null default 1 check (quantity >= 1),
  unit_price_minor  bigint not null,                       -- negative only for proration_credit/adjustment
  tax_rate_bp       int  not null check (tax_rate_bp between 0 and 10000),   -- basis points; rate [EXT-05]
  tax_minor         bigint not null,
  line_total_minor  bigint not null,                       -- quantity * unit_price + tax
  period_start      timestamptz,
  period_end        timestamptz,
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (invoice_id, line_no),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id),
  check (unit_price_minor >= 0 or kind in ('proration_credit','adjustment')),
  check (line_total_minor = quantity * unit_price_minor + tax_minor)
);
select enable_tenant_rls('invoice_lines');

create table payments (
  id                   uuid primary key,
  tenant_id            uuid not null,
  invoice_id           uuid not null,
  method               text not null check (method in ('manual_transfer','manual_cash','manual_cheque','gateway')),
  provider             text,                                -- gateway code when method = 'gateway'
  provider_payment_ref text,
  manual_reference     text,                                -- bank/cash receipt reference
  amount_minor         bigint not null check (amount_minor > 0),
  currency             char(3) not null,
  status               text not null default 'pending'
                       check (status in ('pending','succeeded','failed','needs_review','refunded','partially_refunded')),
  refunded_minor       bigint not null default 0 check (refunded_minor >= 0),
  received_at          timestamptz,
  succeeded_at         timestamptz,
  failure_reason       text,
  recorded_by_user_id  uuid references users(id),           -- platform billing admin for manual payments
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (tenant_id, id),
  unique (provider, provider_payment_ref),
  foreign key (tenant_id, invoice_id) references invoices (tenant_id, id),
  check ((method = 'gateway') = (provider is not null and provider_payment_ref is not null)),
  check (method = 'gateway' or (manual_reference is not null and recorded_by_user_id is not null and received_at is not null)),
  check (refunded_minor <= amount_minor),
  check (status not in ('succeeded','refunded','partially_refunded') or succeeded_at is not null)
);
select enable_tenant_rls('payments'); select attach_updated_at('payments');
create unique index payments_manual_ref on payments (tenant_id, method, manual_reference) where manual_reference is not null;
create index payments_pending on payments (created_at) where status = 'pending';

create table refunds (
  id                  uuid primary key,
  tenant_id           uuid not null,
  payment_id          uuid not null,
  credit_note_id      uuid not null,
  amount_minor        bigint not null check (amount_minor > 0),
  method              text not null check (method in ('provider','manual_transfer','manual_cash')),
  provider_refund_ref text,
  status              text not null default 'pending' check (status in ('pending','succeeded','failed')),
  reason              text not null check (length(reason) >= 5),
  created_by_user_id  uuid not null references users(id),
  completed_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, payment_id) references payments (tenant_id, id),
  foreign key (tenant_id, credit_note_id) references invoices (tenant_id, id)
);
select enable_tenant_rls('refunds'); select attach_updated_at('refunds');

create table payment_events (
  id                 uuid primary key,
  provider           text not null,
  dedupe_key         text not null,                -- provider event id, else sha256(raw body)
  received_at        timestamptz not null default now(),
  http_method        text not null,
  headers            jsonb not null,               -- allow-listed headers only
  payload            jsonb,                        -- raw body; content fields stripped after 90 days
  provider_ref       text,                         -- extracted payment reference
  verification       text not null default 'pending' check (verification in ('pending','verified','rejected','unmatched')),
  payment_id         uuid,                         -- set after tenant resolution (no FK: payments is tenant-owned)
  tenant_id          uuid,
  processing_attempts int not null default 0,
  processed_at       timestamptz,
  error              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (provider, dedupe_key)
);
select attach_updated_at('payment_events');
create index payment_events_pending on payment_events (received_at) where processed_at is null;

create table usage_records (
  tenant_id   uuid not null references tenants(id),
  metric      text not null check (metric in ('customers','seats','branches','services','visits','points_earned','wallet_passes')),
  value       int  not null check (value >= 0),
  recorded_on date not null,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, metric, recorded_on)
);
select enable_tenant_rls('usage_records');

-- resolve_payment_reference: §5.6
```

### 9.12 `0012_notifications_platform.sql` (Phases 9–12)

```sql
create table notifications (
  id                  uuid primary key,
  tenant_id           uuid not null,
  customer_id         uuid,
  recipient_user_id   uuid references users(id),
  recipient_type      text not null check (recipient_type in ('customer','staff','owner')),
  channel             text not null check (channel in ('email','sms','whatsapp')),
  template_key        text not null,
  locale              text not null check (locale in ('fr','ar','en')),
  dedupe_key          text not null,                -- e.g. 'reward_expiring:{rewardId}'
  status              text not null default 'queued' check (status in ('queued','suppressed','sent','failed')),
  suppression_reason  text check (suppression_reason in ('no_consent','tenant_disabled','not_entitled','quiet_hours_expired','no_address')),
  destination_hash    bytea,                        -- hash of email/phone used (no plaintext)
  provider_message_id text,
  error               text,
  scheduled_for       timestamptz not null default now(),
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, dedupe_key, channel),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  check ((recipient_type = 'customer') = (customer_id is not null)),
  check ((status = 'suppressed') = (suppression_reason is not null)),
  check ((status = 'sent') = (sent_at is not null))
);
select enable_tenant_rls('notifications'); select attach_updated_at('notifications');

create table platform_approvals (
  id               uuid primary key,
  action           text not null check (action in ('tenant_purge')),
  target_tenant_id uuid not null references tenants(id),
  reason           text not null check (length(reason) >= 10),
  requested_by     uuid not null references users(id),
  approved_by      uuid references users(id),
  status           text not null default 'pending' check (status in ('pending','approved','rejected','expired','executed')),
  expires_at       timestamptz not null,                  -- 24 h
  decided_at       timestamptz,
  executed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (approved_by is null or approved_by <> requested_by),
  check ((status in ('approved','executed')) = (approved_by is not null)),
  check ((status = 'executed') = (executed_at is not null))
);
select attach_updated_at('platform_approvals');

create table platform_daily_metrics (
  metric_date date    not null,
  metric      text    not null,                -- 'mrr_minor', 'tenants_active', 'churn_logo', ...
  dims_key    text    not null default '',     -- e.g. 'plan=pro'
  value       numeric not null,
  created_at  timestamptz not null default now(),
  primary key (metric_date, metric, dims_key)
);
```

---

## 10. Transactions, lock hierarchy and retries [V2]

### 10.1 Transaction rules

1. Each mutating HTTP request runs **at most one** database transaction. Bulk operations such as tenant-wide expiry or pass revocation run one transaction per customer, inside jobs.
2. **No external network calls inside a database transaction** (APNs, Google, payment gateway, email, object storage). Work that needs them is enqueued as a job inside the transaction and executed after commit.
3. Idempotency claim, business writes, ledger entries, audit rows, job enqueue and the stored idempotent response all happen in the **same** transaction.
4. Isolation level is `READ COMMITTED` with explicit row locks. Analytics and exports use read-only `REPEATABLE READ` transactions on the same pool.
5. Each transaction sets `lock_timeout = '3s'`. `statement_timeout` is `'10s'` in `api` and `'60s'` in `worker`.

### 10.2 Lock hierarchy

A transaction acquires locks **only in increasing level order** and never acquires a lower level after a higher one. Within one level, multiple rows are locked in the stated order.

| Level | Resource | Lock mode | Order within level | Taken by |
| --- | --- | --- | --- | --- |
| L0 | `idempotency_keys` row (insert claim) | Unique-index insert wait | One key per transaction | Every idempotent mutation |
| L1 | `tenants` row | `FOR KEY SHARE` for writes that depend on tenant status; `FOR UPDATE` for status transitions and owner changes | One tenant per transaction | Visits, redemptions, customer creation (KEY SHARE); lifecycle, billing activation, last-owner checks (UPDATE) |
| L1b | `loyalty_programs` row | `FOR UPDATE` | — | Program rule changes, activate, pause |
| L1c | Entitlement advisory lock `pg_advisory_xact_lock(hashtextextended('limit:' \|\| metric \|\| ':' \|\| tenant_id, 0))` | Exclusive | Alphabetical by metric | Creation of customers, branches, staff (limit checks) |
| L2 | `customers` row — **the per-customer mutex** | `FOR NO KEY UPDATE` | One customer per transaction | Every loyalty mutation, credential change, deactivation, anonymization |
| L3 | `loyalty_cycles` of that customer | `FOR NO KEY UPDATE` | Ascending `sequence_no` | Visit, void, adjustment, redemption (when the cycle state is read) |
| L4 | `visits` of that customer | `FOR NO KEY UPDATE` | Ascending `(occurred_at, id)` | Void, recalculation |
| L5 | `rewards` of that customer | `FOR NO KEY UPDATE` | Ascending `id` | Redemption, cancellation, expiry, recalculation |
| L6 | `customer_credentials`, then `wallet_passes` of that customer | `FOR NO KEY UPDATE` | Ascending `id` | Rotation, deactivation, anonymization |
| L7 | Billing: `subscriptions` → `invoices` (ascending id) → `payments` → `invoice_number_series` (always last) | `FOR UPDATE` | As listed | Billing transactions |
| — | Inserts into ledger, audit, `visit_services`, notifications, jobs | No explicit locks | — | — |

**Why `FOR NO KEY UPDATE` for the customer mutex:**

- Inserting rows that reference a customer through a foreign key takes `FOR KEY SHARE` on the customer row. This includes visits, consent events, wallet passes and notifications.
- `FOR UPDATE` conflicts with `FOR KEY SHARE`, so a worker inserting a notification for the customer could block behind, or deadlock with, a loyalty transaction.
- `FOR NO KEY UPDATE` does not conflict with `KEY SHARE`, but two `NO KEY UPDATE` locks do conflict with each other. That preserves mutual exclusion between loyalty operations without blocking foreign-key inserts. The same reasoning applies to cycles.

**Rules that make deadlocks impossible by construction:**

- Never lock two customers in one transaction.
- A void looks up the visit's `customer_id` **without a lock**, takes the customer mutex (L2), and only then locks the visit (L4) and re-validates it. V1 locked the visit first, which deadlocked against a concurrent recalculation that re-pointed visits of the same customer.
- Cron jobs that touch many rewards or passes process **one customer per transaction**.
- Program changes (L1b) never take customer locks. Visits read the immutable version rows without locking the program.

### 10.3 Lock plan per operation

| Operation | L0 | L1 | L1b | L1c | L2 | L3 | L4 | L5 | L6 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Register customer | ✓ | KEY SHARE | | customers | (new row) | | | | (new rows) |
| Record visit | ✓ | KEY SHARE | | | ✓ | active cycle | | new reward | |
| Redeem reward | ✓ | KEY SHARE | | | ✓ | | | target reward | |
| Cancel reward | ✓ | KEY SHARE | | | ✓ | | | target reward | |
| Void visit (A/B/C) | ✓ | KEY SHARE | | | ✓ | all live cycles | target visit; B: tail visits | B/C: rewards of tail | |
| Manual adjustment | ✓ | KEY SHARE | | | ✓ | active cycle | | new reward | |
| Program change / activate / pause | ✓ | | ✓ | | | | | | |
| Expire rewards (job, per customer) | | | | | ✓ | | | expiring rewards | |
| Deactivate / reactivate / anonymize customer | ✓ | KEY SHARE | | | ✓ | | | | credentials, passes |
| Rotate credentials | ✓ | KEY SHARE | | | ✓ | | | | credentials |
| Tenant status transition | | UPDATE | | | | | | | |
| Payment activation | | UPDATE | | | | | | | L7: sub → invoice → payment |
| Issue invoice | | KEY SHARE | | | | | | | L7: sub → invoice → series |
| Wallet provider sync (job) | | | | | | | | | `wallet_passes` lease only (§18.7) |

### 10.4 Retry policy

`retryTransient(fn)` wraps every transaction:

| SQLSTATE | Meaning | Action |
| --- | --- | --- |
| `40P01` | deadlock_detected | Retry the **whole** transaction, up to 3 attempts, backoff `25 ms × 2^n + jitter(0–25 ms)`. Count as a metric, because a deadlock indicates a hierarchy violation and must be investigated |
| `40001` | serialization_failure | Retry (only REPEATABLE READ readers can hit it) |
| `55P03` | lock_not_available (`lock_timeout`) | Retry once, then give up |
| `23505` on the idempotency claim | Concurrent duplicate | Not an error: handled by the claim protocol (§10.5) |
| Other | — | Roll back; `500` |

- After retries are exhausted, the API returns `503 TRANSIENT_CONFLICT` with `Retry-After: 1`. Clients retry with the **same** `Idempotency-Key`.
- Retrying is safe because nothing (idempotent response, jobs, audit) survives a rolled-back attempt.
- Jobs: pg-boss retries the job (§18.6).

### 10.5 Idempotency protocol

```sql
-- inside the business transaction, first statement after set_config:
insert into idempotency_keys (tenant_id, key, membership_id, endpoint, request_hash)
values (:tenant, :key, :membership, :endpoint, :hash)
on conflict (tenant_id, key) do nothing
returning 1;
-- 1 row  → first execution: continue
-- 0 rows → the original committed (an in-flight original makes this insert WAIT on the unique index):
select membership_id, endpoint, request_hash, response_status, response_body
  from idempotency_keys where tenant_id = :tenant and key = :key;
--   membership/endpoint/hash differ → Outcome rejected 422 IDEMPOTENCY_KEY_REUSED
--   otherwise                       → return stored (response_status, response_body) unchanged
-- … business logic …
update idempotency_keys set response_status = :status, response_body = :body
 where tenant_id = :tenant and key = :key;      -- last statement before COMMIT
```

- If the original rolled back, the waiting insert succeeds and the request executes normally.
- `ok` **and** `rejected` outcomes are stored and replayed. Exceptions are not (they roll back the claim).
- **Required** on:
  - `POST /customers`
  - `POST /visits`
  - `POST /visits/{id}/void`
  - `POST /rewards/{id}/redeem`
  - `POST /rewards/{id}/cancel`
  - `POST /customers/{id}/loyalty-adjustments`
  - `POST /customers/{id}/credentials/rotate`
  - `POST /billing/checkout`
- The dashboard generates the key when a confirmation screen opens and reuses it for retries of that screen.

---

## 11. Configurable loyalty engine and ledger [MS]

The engine is one deterministic implementation shared by every business category. A business chooses an **earning model**, a **threshold** in points, a **reward** and a few limits. Every rule set is an immutable version. Every point movement is an immutable ledger entry.

### 11.1 Terminology

| Term | Definition |
| --- | --- |
| Point | Integer unit of loyalty progress. Its display label is configured per program version (e.g. "visit", "wash", "session", "point") |
| Earning model | How a confirmed visit earns points: `per_visit`, `per_service`, `per_amount` (§11.4) |
| Program version | Immutable rules: earning model and parameters, eligible services, `required_points`, labels, reward definition, validity, cooldown, cap |
| Cycle | One run toward a reward, pinned to the version current when it opened. Status `active` → `completed`, or `superseded` by a recalculation |
| Settled cycle | A completed cycle whose reward is `redeemed`, `expired`, or `cancelled` with `cancel_kind = 'staff'`. Never rewritten |
| Visit | A completed customer interaction confirmed by staff: services (with quantities), optional amount, optional performer. It may earn points into **more than one** cycle (overflow) |
| Ledger entry | Immutable row adding or removing points on one cycle: `visit_earn`, `visit_reversal`, `manual_adjustment`, `recalc_reversal`, `recalc_rebook` |
| Reward | Issued exactly once per completed cycle. Typed: `free_service`, `discount_percent`, `discount_amount`, `custom` (§1.4) |
| Write-off | A void whose points were consumed by settled history; recorded explicitly, never silently reversed |

### 11.2 Source of truth

- `loyalty_ledger_entries` is the only authoritative record of points.
- `loyalty_cycles.earned_points` is a projection, written in the same transaction and verified at commit (§9.8).
- `visits.points` must equal the sum of that visit's `visit_earn` entries (commit-time trigger).
- No endpoint, service method or permission sets displayed progress directly.

### 11.3 Binding rules

1. Rule changes create version *n+1*. A cycle keeps its version until it completes or is superseded. This includes changing the earning model, threshold, labels or reward.
2. At most one active cycle per customer per program. The first cycle opens at the customer's first points. When a cycle completes, the next one opens immediately with the **current** version.
3. Points for a visit are computed by the **active cycle's version** (or the current version if no cycle exists yet) at confirmation time. The version id is stored on the visit (`program_version_id`).
4. Points beyond the active cycle's remaining requirement **overflow** into newly opened cycles. One visit can therefore complete several cycles and issue several rewards, bounded by `max_points_per_visit ≤ required_points × 10`.
5. A cycle completes exactly when `earned_points = required_points`. It issues exactly one reward, whose type and values are snapshotted from the cycle's version. `issued_at` is the completion business time, and `expires_at = issued_at + reward_validity_days` (NULL = never).
6. **Cooldown:** a second point-earning visit within `min_minutes_between_visits` (current version) is rejected, unless an owner or manager overrides it with a reason. 0 disables it (typical for spend programs).
7. Visits, rewards and ledger entries are never deleted. Corrections are voids, cancellations and manual adjustments, each with an actor, a reason and an audit row.
8. A paused program records visits with 0 points, allows redemption of existing rewards, and keeps active cycles unchanged.
9. The platform records the business's sales amounts only as loyalty inputs. It does not process payments or apply discounts at the business's till.

### 11.4 Earning models

| Model | Parameters | Points for a visit | Notes |
| --- | --- | --- | --- |
| `per_visit` | `points_per_visit` (usually 1) | `points_per_visit` if ≥ 1 line is eligible, else 0 | Stamp card; quantities do not multiply |
| `per_service` | `points` per eligible service (version services table), optional `max_points_per_visit` | Σ over eligible lines of `points × quantity`, capped | Different services weigh differently |
| `per_amount` | `amount_unit_minor`, `points_per_amount_unit`, `max_points_per_visit` (required) | If ≥ 1 eligible line: `floor(eligible_amount_minor ÷ amount_unit_minor) × points_per_amount_unit`, capped; else 0 | Staff enter the **eligible amount**. The form prefills it with the sum of eligible line prices where known. The amount must be ≤ the total amount if one is given |

- **Eligibility:** `all_services_eligible`, or a service listed in the version's service table.
- **Cap:** when the cap applies, `visits.points_capped = true` and the dashboard shows "capped at N".
- **Partial refunds** for spend programs are corrected with a negative manual adjustment (`correction`). Full refunds or mistakes are corrected by voiding the visit.

**Configuration constraints (validated in the API and the database, §9.7):**

- `required_points` is between 1 and 10,000.
- Each model's fields are present, and other models' fields are absent.
- The reward type's fields are present. A `free_service` reward refers to an active service of the tenant, and archiving that service is blocked while the current version uses it.
- At least one eligible service unless all services are eligible.
- The earning model must be allowed by the plan entitlement `earning_models`.

### 11.5 Invariants

| # | Invariant | Enforced by |
| --- | --- | --- |
| I1 | For every cycle: `earned_points = Σ ledger.points` of that cycle | Deferred constraint trigger |
| I2 | At most one `active` cycle per customer and program | Partial unique index |
| I3 | Every `completed` cycle has exactly one reward; no cycle has two | `rewards.cycle_id` unique + deferred trigger |
| I4 | `active`: 0 ≤ earned < required; `completed`: earned = required; `superseded`: earned = 0 | Check constraints |
| I5 | For every visit: Σ ledger.points referencing it = `points` if `status = 'confirmed'` or `void_effect = 'written_off_settled'`, else 0 | Commit trigger (at insert) + reconciliation + property tests |
| I6 | For every manual adjustment entry *e*: its points plus all `recalc_*` entries with `source_adjustment_id = e.id` ∈ {0, points(*e*)} | Reconciliation + property tests |
| I7 | For every customer and program: Σ ledger.points = Σ earned over non-superseded cycles | Follows from I1 + I4 |
| I8 | Rewards of superseded cycles are `cancelled` with `cancel_kind = 'recalculation'` | Reconciliation |
| I9 | Reward status changes only from `available` to `redeemed`, `expired` or `cancelled`; terminal states never change | Trigger `rewards_guard_transition` + service |
| I10 | Live cycle sequence numbers per customer and program are exactly 1..n | Partial unique index + reconciliation |
| I11 | Each reward's type fields match its version's reward definition at issue | Check constraints + engine tests |
| I12 | No settled cycle's ledger, counters or reward ever change after it became settled | Case rules (§11.9) + property tests |

```sql
create function rewards_guard_transition() returns trigger language plpgsql as $$
begin
  if old.status <> new.status and old.status <> 'available' then
    raise exception 'reward % is % and cannot become %', old.id, old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
create trigger rewards_guard_transition before update of status on rewards
  for each row execute function rewards_guard_transition();
```

### 11.6 Pure engine API

```ts
// modules/loyalty/engine.ts — pure, no I/O, no category knowledge
interface VersionRules {
  id: string; earningModel: 'per_visit' | 'per_service' | 'per_amount';
  pointsPerVisit?: number; amountUnitMinor?: number; pointsPerAmountUnit?: number; maxPointsPerVisit?: number;
  allServicesEligible: boolean; servicePoints: ReadonlyMap<string, number>;   // eligible service → points
  requiredPoints: number; minMinutesBetweenVisits: number; rewardValidityDays: number | null;
  reward: RewardDefinition;                                                   // discriminated union by type
}
interface VisitInput { lines: { serviceId: string; quantity: number }[]; eligibleAmountMinor?: number; }

pointsForVisit(programActive: boolean, v: VersionRules, input: VisitInput)
  : { points: number; capped: boolean; lineEligibility: Map<string, { eligible: boolean; points: number }> }
  | { error: 'AMOUNT_REQUIRED' };
cooldownUntil(lastEarningAt: Date | null, current: VersionRules): Date | null;
allocatePoints(active: CycleState | null, points: number, versionForNewCycles: () => VersionRules, at: Date): AllocationPlan;
  // entries per cycle, completed cycles, rewards to issue, cycles to open (overflow-safe, bounded)
rewardFor(cycle: CycleState, v: VersionRules, completedAt: Date): RewardDraft;  // typed snapshot + expiresAt
formatReward(r: RewardDraft | RewardRow, locale: Locale, currency: string): string;  // shared by UI and passes
classifyVoid(visit, liveCycles, ledgerByVisit, rewardsByCycle): 'NC' | 'A' | 'B' | 'C';
replayTail(facts: PointFact[], versions: VersionRules[], fallback: VersionRules,
           firstSequenceNo: number, firstStartedAt: Date, now: Date): ReplayPlan;
checkInvariants(snapshot: CustomerLoyaltySnapshot): InvariantViolation[];
```

### 11.7 T1 — Record visit

```text
recordVisit(ctx, {customerId, branchId, lines[], eligibleAmountMinor?, amountMinor?, performedByStaffMemberId?,
                  source, note?, cooldownOverride?}, idemKey):
  withTenantTx(ctx):
    claimIdempotency(…)                                                     -- L0
    tenant = SELECT status, currency FROM tenants FOR KEY SHARE             -- L1; policy 'operate'
    cust = SELECT … FROM customers WHERE id = :customerId FOR NO KEY UPDATE -- L2 customer mutex
    if cust is null: rejected 404 CUSTOMER_NOT_FOUND; if cust.status <> 'active': rejected 409 CUSTOMER_INACTIVE
    validate location (+ staff-role location scope) → 403 BRANCH_NOT_ALLOWED
    validate lines: services active, distinct, quantity 1–99 → 422 SERVICE_INVALID
    validate performer (active roster entry of tenant) → 422 STAFF_MEMBER_INVALID
    program = SELECT status, current_version_id FROM loyalty_programs     -- no lock; versions immutable
    cycle   = SELECT … FROM loyalty_cycles WHERE customer AND program AND status='active' FOR NO KEY UPDATE   -- L3
    rules   = version(cycle ? cycle.program_version_id : program.current_version_id)
    r = engine.pointsForVisit(program.status = 'active', rules, {lines, eligibleAmountMinor})
    if r.error: return rejected 422 AMOUNT_REQUIRED
    if r.points > 0:
      last = SELECT max(occurred_at) FROM visits WHERE customer AND status='confirmed' AND points > 0
      until = engine.cooldownUntil(last, version(program.current_version_id))
      if until > :now and not cooldownOverride: return rejected 409 LOYALTY_COOLDOWN_ACTIVE {until}
      if cooldownOverride and role = staff: return rejected 403 FORBIDDEN
    visit = INSERT visits(points = r.points, points_capped = r.capped, program_id, program_version_id = rules.id,
                          amount_minor, eligible_amount_minor, currency = tenant.currency, performer, …)
    INSERT visit_services(lines with quantity, unit_price_minor snapshot, eligible, points)
    if r.points > 0:
      if cycle is null: cycle = INSERT loyalty_cycles(seq = next, version = current, required, status 'active', started_at :now)
      plan = engine.allocatePoints(cycle, r.points, versionForNewCycles = () => current version, :now)
      for each allocation (ascending cycle sequence):
        INSERT loyalty_ledger_entries(visit_earn, +n, cycle_i, visit, effective_at :now)
        UPDATE loyalty_cycles SET earned_points = earned_points + n [, status='completed', completed_at=:now]
        if completed: INSERT rewards(engine.rewardFor(cycle_i, version(cycle_i), :now)); INSERT next active cycle
    UPDATE customers SET last_visit_at = :now
    audit('visit.created' [, 'visit.cooldown_overridden'] [, 'reward.issued' × k])
    enqueue('wallet.customer_changed'); for each reward: enqueue('notify.reward_unlocked')
    return ok 201 {visit, pointsEarned: r.points, capped: r.capped, progress, rewardsIssued, nextCycle}
```

`POST /visits/quote` runs the same validation and `pointsForVisit` and `allocatePoints` in a **read-only** transaction without locks, so the confirmation sheet can show "This visit earns 35 points and unlocks 1 reward" before confirming.

### 11.8 T2 — Redeem reward (commit-then-reject, kept from V2)

```text
redeemReward(ctx, rewardId, {branchId, redeemedValueMinor?, note?}, idemKey):
  withTenantTx(ctx):
    claim (L0); tenant FOR KEY SHARE (L1; policy 'redeem')
    r0 = SELECT customer_id FROM rewards WHERE id = :rewardId                 -- no lock
    if r0 is null: return rejected 404 REWARD_NOT_FOUND
    customer FOR NO KEY UPDATE (L2); must be active → 409 CUSTOMER_INACTIVE
    validate location
    r = UPDATE rewards SET status='redeemed', redeemed_at=:now, redeemed_by_membership_id=:me, redeemed_branch_id=:branch,
                           redeemed_value_minor=:value, redemption_note=:note
        WHERE id=:rewardId AND status='available' AND (expires_at IS NULL OR expires_at > :now) RETURNING *   -- L5
    if r: audit('reward.redeemed'); enqueue wallet; return ok 200 {reward, text: formatReward(r)}
    cur = SELECT status, expires_at FROM rewards WHERE id=:rewardId FOR NO KEY UPDATE
    if cur.status='available' and cur.expires_at <= :now:
      UPDATE rewards SET status='expired', expired_at=:now WHERE id=:rewardId AND status='available'
      audit('reward.expired', {trigger:'redemption_attempt'}); enqueue wallet
      return rejected 410 REWARD_EXPIRED {expiresAt, expiredAt}                -- transaction COMMITS
    return rejected 409 REWARD_NOT_AVAILABLE {status}
```

| Situation | Committed effect | HTTP | Replay with same key |
| --- | --- | --- | --- |
| Available, not expired | `redeemed` (+ optional value given) | `200` | Same `200` |
| Available, past `expires_at` | `expired` | `410 REWARD_EXPIRED` | Same `410` |
| Already terminal | None | `409 REWARD_NOT_AVAILABLE` | Same `409` |

### 11.9 T3 — Void visit and correction

Under the L2 → L3 → L4 → L5 locks, the classification considers every live cycle holding a positive balance from the visit, called the **touched** cycles. With overflow, a visit can touch two or more cycles.

| Case | Condition | Effect | `void_effect` | Permission |
| --- | --- | --- | --- | --- |
| NC | `visit.points = 0` | Visit voided | `no_points` | `visits:void` |
| A | All touched cycles are the active cycle | `visit_reversal` for each earn entry; earned decreases | `reversed` | `visits:void` |
| B | ≥ 1 touched cycle is completed, and no live cycle from the earliest touched one onward is settled | Recalculation of the tail | `recalculated` | `visits:void` |
| C | A settled cycle exists from the earliest touched cycle onward | Visit voided; **no ledger change**; explicit write-off | `written_off_settled` | `visits:void_settled` + `acknowledgeSettled: true` |

The request field is `acknowledgeSettled`, and the rejection is `409 VOID_AFFECTS_SETTLED_CYCLE`. `GET /visits/{id}/void-preview` returns the case and its effect without writing.

```text
voidVisit(ctx, visitId, {reason, acknowledgeSettled = false}, idemKey):
  withTenantTx(ctx):
    claim (L0); tenant FOR KEY SHARE (L1; policy 'operate')
    v0 = SELECT customer_id FROM visits WHERE id = :visitId                    -- NO lock
    if v0 is null: rejected 404 VISIT_NOT_FOUND
    customer FOR NO KEY UPDATE                                                  -- L2 mutex
    live = cycles of customer+program, status <> 'superseded', ORDER BY sequence_no FOR NO KEY UPDATE   -- L3
    v = SELECT * FROM visits WHERE id = :visitId FOR NO KEY UPDATE             -- L4, re-validate
    if v.status = 'voided': rejected 409 VISIT_ALREADY_VOIDED
    staff role: own visit within the void window, else 403
    rewards = rewards of live cycles ORDER BY id FOR NO KEY UPDATE             -- L5
    touched = live cycles where Σ ledger(visit v, cycle) > 0
    case = engine.classifyVoid(v, live, touched, rewards)
    case C without permission/acknowledgement → rejected (nothing written)
    UPDATE visits SET status='voided', voided_at, voided_by_membership_id, void_reason, void_effect
    case A: for each positive earn/rebook entry e of v in the active cycle:
              INSERT ledger(visit_reversal, −e.points, cycle, visit, origin e); earned −= e.points
    case B: recalculate(tail from earliest touched cycle) — algorithm below
    audit('visit.voided', {case, reason, …}); if A or B: enqueue wallet
    return ok 200 {visit, effect, progress, recalculation?}
```

**Recalculation (case B):** this is V2's algorithm, generalized to point amounts and multi-cycle visits.

1. Read the tail facts and compute the replay plan **in memory** first. Then insert `loyalty_recalculations` with its final counts.
2. Reverse every positive entry of the voided visit in the tail (`visit_reversal`, with `origin` = that entry).
3. Cancel the tail's available rewards, setting **all** cancellation columns:
   - `cancelled_at`, `cancel_kind='recalculation'`, `cancel_reason='Recalculated after visit void'`;
   - `cancelled_by_membership_id`, `cancelled_by_recalculation_id`.
4. For each remaining source (visit or manual adjustment) with a positive net balance in each tail cycle, insert `recalc_reversal` entries. Then set the tail cycles to `superseded` with `earned_points = 0`.
5. `replayTail(facts ordered by (effective_at, source_id), versions of the superseded cycles in order, fallback = current version)` re-allocates each source's points into rebuilt cycles (`recalc_rebook` entries, overflow allowed). Rewards are issued for completed rebuilt cycles, with `issued_at` = the completing fact's time and status `expired` if already past expiry. The plan always ends with exactly one active cycle.

**Write-off rationale (case C):**

- A consumed or expired reward cannot be undone automatically.
- The ledger keeps the points; the visit records `written_off_settled`, which invariant I5 counts explicitly.
- Write-offs appear in the monthly report. The owner may post an explicit negative adjustment [DEC-06].

### 11.10 T4 — Manual point adjustment

- **Endpoint:** `POST /t/{slug}/customers/{id}/loyalty-adjustments`.
- **Permission:** `loyalty:adjust` (owner; grantable to managers).
- **Input:**
  - `points`: a non-zero integer;
  - `kind`: `goodwill` (+), `correction` (±) or `migration` (+, opening balances from paper cards or previous systems);
  - `reason`: 10–500 characters.
- **Limits:**
  - `|points| ≤ required_points` of the active cycle's version (else `422 ADJUSTMENT_TOO_LARGE`).
  - Re-authentication is required when `|points|` exceeds 3 × `points_per_visit` (per visit) or 10% of `required_points` (other models).
- **Negative adjustments** apply only to the active cycle and never below 0 (`409 ADJUSTMENT_EXCEEDS_PROGRESS {available}`).
- **Positive adjustments** use `allocatePoints`, so they may complete cycles and issue rewards. Split entries share one `adjustment_group_id`.
- **Locks:** L0, then L1 KEY SHARE, L2, L3. Audit `loyalty.adjusted` with before/after; wallet update enqueued.
- Platform staff cannot adjust (database grants).

### 11.11 T5 — Cancel reward (staff)

- **Endpoint:** `POST /t/{slug}/rewards/{id}/cancel` with `{reason}`.
- **Permission:** `rewards:cancel`.
- **Locks:** L0, then L1, L2, L5.
- **Update:** sets `status='cancelled'`, `cancelled_at`, `cancel_kind='staff'`, `cancel_reason`, `cancelled_by_membership_id` where `status='available'`. Zero rows → `409 REWARD_NOT_AVAILABLE`.
- The cycle becomes settled. Audit; wallet update.

### 11.12 T6 — Program changes

```text
updateProgram(ctx, rules: ProgramRulesInput, idemKey):            permission loyalty:manage
  claim (L0); loyalty_programs FOR UPDATE (L1b)
  validate (§11.4 constraints; plan entitlement earning_models; reward service active and owned)
  v = INSERT loyalty_program_versions(version_no = max + 1, …); INSERT version services (with points for per_service)
  UPDATE loyalty_programs SET current_version_id = v.id
  audit('loyalty.program_changed', {fromVersion, toVersion, diff}); enqueue('wallet.tenant_changed') if labels changed
  return ok 200 {version: v, activeCyclesKeepPreviousRules: count(active cycles)}
activate / pause: same lock; status change; audit; enqueue('wallet.tenant_changed')
```

- Changing the earning model never converts existing points: active cycles finish under their own rules [REQ: no silent changes].
- The response and UI state how many customers keep the previous rules.
- `POST /loyalty/program/preview` computes example outcomes, e.g. "a 45 TND spend earns 45 points; 200 points unlock 20 TND off".

### 11.13 T7 — Expiry, reminders and reconciliation

- **`loyalty.expire_rewards`** (hourly, fan-out per tenant): one customer per transaction (L2 → L5), `expired` with `expired_at`, audit, wallet update. Redemption checks expiry itself.
- **`loyalty.reward_expiring_reminders`** (daily, tenant time): rewards expiring within 7 days → `notify.reward_expiring` (consent, tenant setting and entitlement required).
- **`loyalty.reconcile_tenant`** (nightly): checks I5, I6, I8, I10 and I11 on recently changed customers plus a rotating sample. Violations are audited and alerted, never auto-fixed.
- **Write-off report:** a monthly list for owners.

### 11.14 Concurrency analysis

| Scenario | Protection | Result |
| --- | --- | --- |
| Double tap / network retry | Same `Idempotency-Key` | One visit; identical replayed response |
| Two staff confirm the same customer (different keys) | L2 mutex; cooldown | Second → `409 LOYALTY_COOLDOWN_ACTIVE` (if cooldown 0, both count) |
| Large spend crossing several thresholds | Allocation under L2/L3; cap; unique earn entry per (visit, cycle) | Exact rewards; no over-filled cycle |
| Two voids of different visits of the same customer | L2 before visit locks | Serialized; no deadlock |
| Visit, void, redeem and adjust at once | All take L2 first | Serialized |
| Simultaneous redemptions | L2 + conditional update | One `200`, others `409` |
| Redemption racing expiry | Both take L2 | `redeemed` xor `expired` |
| Rule or model change during a visit | Visit uses immutable versions | Deterministic |
| FK inserts during a loyalty transaction | `FOR NO KEY UPDATE` | No blocking |
| Crash after commit | Jobs enqueued in the transaction | Run after restart |
| Projection or visit-total bug | Deferred triggers | Commit fails |

### 11.15 Worked examples (seed templates, not product rules)

**A. Car wash, per visit:** 1 point per wash; 8 washes → free "Exterior wash"; 60-day validity; cooldown 2 h; unit label "wash/washes".

1. Washes 1–8 → cycle #1 completed; reward R1 (`free_service`, Exterior wash) available; cycle #2 at 0/8.
2. Wash 9 → 1/8.
3. **Void wash 3 (case B):** R1 cancelled (recalculation). The remaining 8 washes replay: new cycle #1 completes on wash 9 → R1′ is issued at wash 9's time; cycle #2 at 0/8.
4. R1′ redeemed → cycle #1′ settled.
5. **Void wash 5 (case C):** write-off with acknowledgement; progress unchanged.

**B. Spa, per amount:** 1 point per 1.000 TND (`amount_unit_minor = 1000`); 200 points → 20.000 TND off; cap 400 points per visit; no cooldown; unit label "point/points".

1. Visit with eligible amount 145.500 TND → 145 points; 145/200.
2. Visit with 310.000 TND → 310 points (cap 400 not reached). Allocation:
   - 55 points complete cycle #1 → R1 "20.000 TND off";
   - 200 points complete cycle #2 → R2;
   - 55 points go to cycle #3.
   - One visit issued two rewards; its earn entries (55 + 200 + 55) equal `visits.points` (310).
3. **Void the 310 TND visit (case B, R1 and R2 still available):** R1 and R2 cancelled. The replay of the remaining 145 points leaves the customer at 145/200 with no reward.
4. **Partial refund of 10 TND on visit 1:** manual `correction` of −10 points (a reason is required), giving 135/200.

## 12. QR and credential security

### 12.1 Two non-interchangeable credentials [REQ + V2]

| | Card link token | QR scan token |
| --- | --- | --- |
| Purpose | Opens the customer's own card (`card.DOMAIN/c/{token}`) | Identifies the customer to staff at the counter |
| Format | `ct1_` + base64url(32 random bytes) | `LC1.` + base64url(HMAC-SHA256(`QR_DERIVATION_KEY_v{n}`, `"qr:" ‖ credential_id`)) |
| Entropy | 256 bits | 256 bits |
| Stored | `HMAC-SHA256(TOKEN_PEPPER_v{n}, "card_link:" ‖ token)` | `HMAC-SHA256(TOKEN_PEPPER_v{n}, "qr:" ‖ token)` |
| Re-displayable by the server | **No.** Shown once at issue or rotation | **Yes.** Re-derived from `credential_id` and a key held outside the database (needed for the card page and every wallet pass rebuild) |
| Resolved by | `resolve_card_link` (public, bearer) | Tenant-scoped query under RLS by authenticated staff (`qr:resolve`) |
| Accepted by | `Authorization: Card …` on `/public/card/*` only | `POST /t/{slug}/qr/resolve` body only |
| Expiry | None; rotated on loss or request | None (wallet passes need a stable barcode); rotated on regeneration |
| Contains personal data | No | No |

**Why they cannot be used interchangeably:**

1. Different prefixes. Each endpoint validates the exact format (`^ct1_[A-Za-z0-9_-]{43}$`, `^LC1\.[A-Za-z0-9_-]{43}$`) and returns `422` before any database lookup.
2. Domain-separated hashing. The kind is part of the HMAC input, so a QR token can never produce the hash of a card link.
3. Each lookup also filters on `kind`.
4. A QR token resolves only inside the staff member's own tenant transaction. A QR from another business is simply not found (`404 QR_NOT_FOUND`, identical for unknown, revoked and foreign codes).

The database stores only keyed hashes. A database dump alone reveals no usable token: card links are random, and QR tokens need `QR_DERIVATION_KEY`, which is not in the database.

### 12.2 Keys

| Key (env) | Use | Rotation |
| --- | --- | --- |
| `TOKEN_PEPPER_V{n}` | HMAC for all stored token hashes (card, QR, Apple auth, trial grants) | Yearly or on suspicion (§12.4) |
| `QR_DERIVATION_KEY_V{n}` | Derives QR tokens | On suspicion only (forces QR reissue) |
| `APPLE_PASS_AUTH_KEY_V{n}` | Derives Apple `authenticationToken` from pass id | On suspicion (forces pass reissue) |
| `WALLET_TICKET_KEY` | Signs 60-second Apple download tickets | Any time (tickets are short-lived) |
| `MFA_ENCRYPTION_KEY_V{n}` | Encrypts TOTP secrets | Yearly; re-encrypt job |

Keys are 32 random bytes, stored only in Railway secrets. The current and previous version may be configured at the same time during rotation.

### 12.3 Flows

- **Issue:**
  - On customer creation, insert two `customer_credentials` rows (`card_link`, `qr`) in the creation transaction.
  - The response returns the card link URL **once**, plus a *handoff QR*: the card link encoded as a QR that the staff screen shows so the customer scans it with their own phone.
  - The handoff screen auto-hides after 2 minutes and is never stored.
- **Resolve (scan):**
  - The scanner posts the raw scanned string.
  - Anything that is not the `LC1.` format returns `422 QR_MALFORMED`. If a customer shows their card *link* QR by mistake, the dashboard explains "This is a card link, not a member code. Ask the customer to open their card."
  - Valid codes are hashed and looked up under RLS. The response includes customer, progress, available rewards and `cooldownUntil`, and updates `last_used_at`.
- **Confirm:** resolution never writes a visit. Staff choose services and confirm with `POST /visits` (T1).
- **Rotate:**
  - `POST /customers/{id}/credentials/rotate` with `kinds` and `reason`.
  - Inside one transaction (L2 → L6): revoke the old rows (`revoked_reason='rotated'`) and insert new ones (the partial unique index guarantees one active row per kind).
  - QR rotation enqueues `wallet.customer_changed`, so passes get the new barcode.
- **Deactivate, anonymize or archive:** revoke both credentials with the corresponding reason (§13).

### 12.4 Key rotation procedures

- **Pepper rotation:**
  1. Deploy `TOKEN_PEPPER_V{n+1}` alongside `V{n}`.
  2. QR credentials are re-hashed by a job, because their tokens can be re-derived.
  3. Card-link lookups try `V{n+1}` first, then `V{n}`. A match on `V{n}` re-hashes the row with `V{n+1}` in the same request (lazy migration).
  4. After 180 days, card links still on `V{n}` are reported to their businesses for rotation, and `V{n}` is removed.
- **QR derivation key rotation:**
  1. Per tenant, in batches of 200 customers, issue new QR credentials and revoke the old ones (`key_rotation`).
  2. Enqueue wallet updates, rate-limited by the wallet queue.
  3. Card pages show the new QR at the next online load. Offline cached QRs stop resolving immediately (§23.3).
- **Apple auth key rotation:** reissue passes. The new serial and new token are delivered by push, and the old pass is voided.

### 12.5 Abuse controls

| Threat | Control |
| --- | --- |
| Photographed QR used by someone else | QR only identifies. Staff confirm in person with the customer's name on screen. Cooldown. Every visit is attributed to a staff member and branch |
| Token guessing | 256-bit tokens; rate limits (§4.6); 20 consecutive `404`s on `qr/resolve` by one member in 10 minutes raises a security audit event |
| Staff fraud | Attribution, per-staff analytics (unusual visit rates flagged), owner voids, audit log |
| Forwarded card link | Shows first name, progress and QR only (no phone, last name, staff names or prices); rotation available to staff |
| Token leakage through logs, referrers or analytics | Header-based API auth (§4.4), pino redaction, `no-referrer`, no third-party scripts, Sentry scrubbing |
| Key compromise | Versioned keys and the procedures in §12.4 |

**Optional (not v1):** a time-based rotating QR on the card page would defeat screenshots, but it cannot work in wallet passes. Revisit only if fraud data justifies it.

---

## 13. Customers, services and staff

### 13.1 Customer registration

| Path | Who | Required fields | Notes |
| --- | --- | --- | --- |
| Staff registration | `customers:create` | First name, phone (unless "no phone" is ticked [DEC-21]), consent choice | Default path; handoff QR shown |
| Self sign-up (`card.DOMAIN/j/{tenantSlug}`) | Public, if `settings.selfSignupEnabled` [DEC-04] | First name, phone, consent, Turnstile | New phone → card link. Existing phone → neutral response; no enumeration |
| Bulk import | [FUTURE] v1.1 | — | `source='import'` reserved; balances via `migration` adjustments (§11.10) |

- **Member code:** 8 characters from an unambiguous alphabet, random, unique per tenant. Shown on the card and passes and usable in search. It is not a credential.
- **Phone:** E.164 (`libphonenumber-js`, default region = tenant country). Unique per tenant among non-anonymized customers (`409 PHONE_EXISTS {customerId, status}`). The same phone at another business is unrelated and invisible.
- **Entitlements:** creation checks `customers_limit` under the L1c advisory lock (§15.8).
- **Customer fields are universal.** Category-specific customer data (vehicles, memberships) belongs to future extension modules (§3.6), not to `customers`.

### 13.2 Search

- Digits (≥ 3) → phone suffix; an 8-character code → member code; otherwise trigram name search.
- Filters: status, has available reward, inactive days, home location. Cursor pagination, maximum 50 per page. Phones are masked.

### 13.3 Profile

Profile contents:

- Details.
- Progress (active cycle with unit label).
- Available rewards (typed text).
- Cycle history (superseded cycles collapsed under "recalculated").
- Visits (lines, amount, performer, void markers).
- Reward history.
- Ledger.
- Credential status.
- Wallet status.
- Consent history.
- Audit excerpt.

### 13.4 Edit

- Editable: names, phone, email, home location and preferred language.
- Each change writes an audit row with a field-level diff (phones masked).

### 13.5 Deactivate and reactivate

- **Deactivate** (`customers:deactivate`, reason required, locks L2 → L6):
  - Status becomes `deactivated`; both credentials are revoked; active wallet passes are revoked.
  - Rewards stay but cannot be redeemed while the customer is inactive.
- **Reactivate:** new credentials and a new handoff QR. Wallet passes must be re-added.

### 13.6 Anonymize

- Requires the owner, re-authentication and typing the customer's first name.
- One transaction:
  - set the first name to "Anonymized" and clear other personal fields;
  - clear consent (consent event `anonymization`);
  - set `status = 'anonymized'`;
  - revoke credentials and passes;
  - clear notification destinations.
- Visits, ledger and rewards remain as anonymous history.

### 13.7 Export

- An async CSV job writes to the private bucket. The download is a 10-minute signed URL, and the file is deleted after 24 hours.
- Columns: member code, names, phone, email, status, created, last visit, progress, unit label, available rewards, consent.
- Requires `customers:export` and the `export` entitlement. Audited.

### 13.8 Services [MS]

| Field | Rule | Why generic |
| --- | --- | --- |
| Name, description | Required name (unique per business), optional description ≤ 500 | Every industry |
| Price type | `fixed` (price required), `from` (minimum price required), `variable` (no price, e.g. detailing quotes), `free` | Not every service has one price |
| Price | Minor units in the tenant currency; display and prefill only | The platform is not a POS |
| Duration | Optional, 1–1440 minutes | Walk-in services, washes and products have no duration |
| Assigned staff | Optional roster entries (`service_staff`) | Many businesses have no assignment |
| Status | `active` / `archived` (archived services stay in history) | — |
| Display order | Drag-and-drop order | Service picker usability |
| Category attributes | Typed values for the category's attribute definitions (§13.9) | Only where a category needs them |

**Rules:**

- Archiving a service removes it from new visits. Loyalty versions keep referencing it for history.
- Archiving the **reward service** of the current version is blocked (`409 SERVICE_IN_ACTIVE_REWARD`) until the program changes.
- Services created from category templates record `source_template_id` for analytics only. There is no live link; later template edits do not change tenant services.
- `services_limit` applies (§15.8).
- **Appointment booking is not part of services in MVP.** `duration_minutes` is informational until the `appointments` extension exists.

### 13.9 Category service attributes [MS]

**Purpose:** a small number of category-specific fields on services, without polluting the core schema.

**Model:**

- Platform admins define attributes per category: `service_attribute_definitions` with key, localized label, type (`text`, `integer`, `decimal`, `boolean`, `enum`), enum options, required flag and status.
- Tenants store values in `service_attribute_values` with one typed column per data type, exactly one of which is non-null.

**Behaviour:**

- The service form renders attribute fields generically from the definitions; there is no category-specific UI code.
- Values are validated against type, enum options and the required flag (`422 ATTRIBUTE_INVALID {key}`).
- Attributes require the `service_attributes` capability, which is on by default for categories that define attributes.

**After a category change:** values of the old category's definitions are kept but hidden. They come back if the category is reverted [DEC-26].

**Seed in MVP:** one example, `car_wash_detailing.vehicle_class` (enum: compact, sedan, SUV, van). This lets "Full wash — SUV" and "Full wash — compact" be distinct services with a filterable attribute.

**Not for:**

- Loyalty rules, prices or durations (core typed columns).
- Customer data (future extensions).

### 13.10 Staff roster [MS]

- `staff_members` lists the people who perform services: display name, optional title ("Therapist", "Detailer", "Coach"), status, optional link to an app membership.
- **No staff is required.** A one-person business records visits with no performer. The "Performed by" field is hidden when the roster is empty.
- Accepting an invitation creates a roster entry when `create_staff_profile` is true (the default). Owners can create roster entries for people without app access.
- A visit's `performed_by_staff_member_id` is optional attribution. It defaults to the current user's roster entry if one exists, and is filtered by `service_staff` assignment when services have assignments.
- Analytics use the roster for "visits by staff member" (advanced analytics). Commissions and schedules are [FUTURE].
- `seats_limit` counts app memberships, not roster entries.

## 14. Onboarding, business configuration and tenant lifecycle

### 14.1 Onboarding flow [MS]

Onboarding is a resumable checklist (`tenants.onboarding_step`). Category templates **pre-fill** every step; nothing is forced, and every value is editable.

1. **Register and verify email:** `POST /auth/register`, then verification (link valid 24 hours, single use, resend limited to 3 per hour) [EXT-08].
2. **Choose category:** `GET /categories` shows a grid of active categories with icons, plus "Other".
3. **Create business:** `POST /onboarding/tenants {categoryCode, name, slug, phone, city, timezone, locale}`. One transaction under the new tenant's context creates:
   - the tenant (`pending`, step `business_details`);
   - the owner membership;
   - a default location "Main" (renamable);
   - a draft loyalty program with **no version yet**;
   - an audit row.
4. **Business details:** address, contact email, website, logo, colours (applied if entitled; preview always shown), opening hours (optional).
5. **Services:** a checklist of the category's service templates with editable name, price type, price and optional duration, plus "Add your own".
   - `POST /onboarding/services` creates the services.
   - At least one service is required, because loyalty eligibility needs a service.
   - Categories with attribute definitions show their typed fields.
6. **Plan and trial:** `POST /onboarding/start-trial {planCode}` checks `trial_grants`, creates a `trialing` subscription and sets the tenant to `trial`.
   - The earning models allowed by the plan determine which loyalty templates are selectable next.
7. **Loyalty program:**
   - The owner picks one of the category's loyalty templates (or "Start from scratch").
   - The form adapts to the earning model and shows only that model's fields. Unit labels and the reward are pre-filled from the template.
   - A live card preview and `POST /loyalty/program/preview` show example outcomes.
   - Saving creates **version 1** (`PUT /loyalty/program`).
8. **Team (optional):**
   - Invite app users (`owner`, `manager`, `staff`) and/or add roster staff members without login.
   - **Skippable**: a business can operate with the owner alone.
9. **Activate:** `POST /onboarding/activate-program` validates the program. The app opens on the scanner with a "Register your first customer" prompt.

**Category-specific onboarding steps** are not part of MVP. An extension module may later add an optional step (e.g. "Add vehicle types") through a registered onboarding hook, shown only when its capability is on (§3.6).

**Abuse guards:**

- At most 3 `pending` tenants per user.
- Pending tenants are archived after 30 days of inactivity.
- One trial per owner email and phone.

### 14.2 Status lifecycle (unchanged from V2)

```mermaid
stateDiagram-v2
  [*] --> pending: business created
  pending --> trial: plan + trial chosen
  pending --> active: paid without trial
  pending --> archived: idle 30 d
  trial --> active: payment verified
  trial --> past_due: trial ended unpaid
  active --> past_due: renewal invoice unpaid at period end
  active --> cancelled: cancel at period end
  past_due --> active: paid
  past_due --> suspended: grace over (7 d)
  suspended --> active: paid
  suspended --> cancelled: 30 d
  cancelled --> active: resubscribe and pay
  cancelled --> archived: 30 d
  archived --> [*]: operational data purged after 90 d (approval)
```

All transitions go through `tenants.service.transition(from, to, reason, actor)`:

- It takes L1 `FOR UPDATE`, validates the transition, sets timestamps and writes the audit row.
- It enqueues side effects: emails, wallet status display, voiding on archive.
- Only a verified payment returns a tenant to `active`.

### 14.3 What each status allows

| Policy | Allowed statuses | Used by |
| --- | --- | --- |
| `onboarding` | `pending` | Onboarding steps 4–9 |
| `operate` | `trial`, `active`, `past_due` | Customer create/edit, visits, voids, adjustments, credential rotation, program/service/staff changes, invitations |
| `redeem` | `trial`, `active`, `past_due`, `suspended` | Reward redemption and staff cancellation of rewards |
| `read` | `trial`, `active`, `past_due`, `suspended`, `cancelled` | All reads and exports |
| `billing` | `pending`, `trial`, `active`, `past_due`, `suspended`, `cancelled` | Subscription and payment pages |

| Status | Staff app | Customer card | Wallet passes |
| --- | --- | --- | --- |
| `pending` | Onboarding only | Not issued | Not issued |
| `trial`, `active` | Full | Full | Updated |
| `past_due` | Full + payment banner | Full | Updated |
| `suspended` | Read-only + redemption + billing | Readable | Valid; redemptions and expiries still update them |
| `cancelled` | Read-only + export + billing, 30 days | "This program has ended"; QR hidden | Updated once to "program ended"; voided at `archived` |
| `archived` | No access (export through support) | `410 PROGRAM_ENDED` | Revoked |

### 14.4 Lifecycle jobs (daily, per tenant)

| Job | Condition | Action |
| --- | --- | --- |
| `billing.trial_ending` | `trial_ends_at − 3 d` | Email owner; issue first invoice |
| `billing.trial_expired` | `trial_ends_at ≤ now`, unpaid | `trial → past_due`, grace set |
| `billing.renewal_invoices` | `current_period_end − 7 d` | Issue and email the renewal invoice |
| `billing.period_end` | `current_period_end ≤ now` | Roll the period / `past_due` / `cancelled` (if cancel at period end) |
| `billing.grace_expired` | `grace_ends_at ≤ now` | `past_due → suspended` |
| `lifecycle.suspended_timeout` | 30 days suspended | `→ cancelled` |
| `lifecycle.cancelled_timeout` | 30 days cancelled | `→ archived`; revoke credentials and passes per customer |
| `lifecycle.pending_timeout` | 30 days idle | `pending → archived` |

### 14.5 Business settings (`tenants.settings`, Zod schema version 2)

```ts
interface TenantSettingsV2 {
  schemaVersion: 2;
  selfSignupEnabled: boolean;              // default false [DEC-04]
  staffVoidWindowMinutes: number;          // default 15, 0–60 [DEC-07]
  inactiveCustomerDays: number;            // default from category (e.g. 45; fitness 21), editable
  visitForm: {
    requirePerformer: boolean;             // default false; only meaningful with a roster
    allowAmountEntry: boolean;             // default true for per_amount, optional otherwise
    defaultServiceIds: string[];           // preselected services on the confirmation sheet
  };
  notifications: {                         // effective only with entitlement 'notifications'
    rewardUnlocked: { email: boolean; sms: boolean; whatsapp: boolean };
    rewardExpiring: { email: boolean; sms: boolean; whatsapp: boolean };
  };
  cardDisplay: { showPhone: boolean; showAddress: boolean; showOpeningHours: boolean };
}
```

Category defaults for settings are applied once at creation. Later category changes do not overwrite settings.

### 14.6 Changing category [MS]

- `POST /t/{slug}/category` requires the owner and re-authentication [DEC-26].
- **Changes:** the category icon and the default suggestions offered from then on, and which attribute definitions are shown (values of the old category's definitions are hidden, not deleted).
- **Unchanged:** services, prices, program versions, unit labels, rewards, customers and history. The owner can then adopt new templates explicitly.
- Audited, with a count of hidden attribute values shown before confirmation.

## 15. Subscriptions and billing

### 15.1 Market constraints and design consequences

| Constraint | Consequence |
| --- | --- |
| Stripe does not support Tunisian merchants, and TND is not freely convertible | A provider-neutral `PaymentProvider` interface, a local gateway adapter, and manual payment methods as first-class |
| TND has 3 decimals | `bigint` millimes everywhere; formatting `Intl.NumberFormat('fr-TN', {style: 'currency', currency: 'TND'})` |
| Small businesses often pay by bank transfer or cash | `manual_transfer`, `manual_cash` and `manual_cheque` are recorded by billing admins |
| Card-on-file recurring charges are not assumed to be available | Invoice-based renewals with a payment link and manual options. **Whether any shortlisted gateway supports recurring charges is part of EXT-04** |
| Tax and invoice rules | VAT, stamp duty, mandatory mentions, numbering and rounding are configuration (`platform_settings.billing.tax_rules`, effective-dated) and **must be confirmed by a Tunisian accountant [EXT-05]** before the first real invoice |

**Gateway shortlist** (none is assumed to have any capability until verified in a sandbox spike, [EXT-04], [DEC-12]): Konnect, Flouci, ClicToPay (SMT), Paymee.

The spike checks:

- the webhook authenticity mechanism;
- a server-side status API;
- refunds;
- recurring support;
- fees;
- payout timing;
- contract requirements.

### 15.2 Money rules

- Amounts are integers in minor units, with `currency` stored on every monetary row.
- Line tax: `tax_minor = round_half_up(quantity × unit_price_minor × tax_rate_bp / 10000)`, computed per line. The rounding mode is to be confirmed [EXT-05].
- Invoice totals are sums of lines plus stamp duty (per-invoice amount from the tax rules).
- Proration for an upgrade within a period:
  - `credit = round_half_up(old_price × remaining_seconds / period_seconds)`
  - `charge = round_half_up(new_price × remaining_seconds / period_seconds)`
  - The two appear as `proration_credit` (negative unit price) and `proration_charge` lines.
- No floating point anywhere. The rounding helpers live in `packages/contracts/money.ts` and are tested with exact cases.

### 15.3 Gapless invoice numbering [V2]

**A PostgreSQL `SEQUENCE` is not gapless:**

- `nextval` is never rolled back, so failed transactions leave holes.
- V1's comment "global gapless sequence" was therefore wrong.
- Whether Tunisian law requires strictly gapless numbering is part of [EXT-05]. The design below provides it either way.

**Design:**

- **Drafts carry no number.** A number is assigned only in the transaction that **issues** the document, by incrementing a locked counter row.
- The counter update and the invoice status change commit or roll back together, so no gaps are possible.
- **Concurrency:** concurrent issuers serialize on the counter row. It is taken as the **last** lock (L7) and held for milliseconds, which is fine at the expected volume (hundreds per month).
- **Numbered documents are never deleted.** A wrong invoice is voided (it keeps its number) and corrected with a credit note from the separate `CN` series.

```sql
-- issueInvoice: last statements of the transaction
insert into invoice_number_series (series_key, document_type, year, prefix)
values (:series, :docType, :year, :prefix)                -- e.g. 'INV-2027', 'invoice', 2027, 'INV-2027-'
on conflict (series_key) do nothing;

update invoice_number_series
   set next_number = next_number + 1, updated_at = now()
 where series_key = :series
returning prefix, next_number - 1 as assigned;            -- row lock held until COMMIT

update invoices
   set number = :prefix || lpad(:assigned::text, 6, '0'), status = 'issued', issued_at = :now, due_at = :due
 where tenant_id = :tenant and id = :invoiceId and status = 'draft';   -- must affect exactly 1 row, else rollback
```

The series year is the calendar year of `issued_at` in `Africa/Tunis`.

### 15.4 Invoice issuance

1. **Build the draft:** lines, tax per the effective tax rules, and `billing_snapshot` (legal name, tax identifier, address, plan, rules version).
2. **Issue:** within the same transaction as §15.3, set `due_at`:
   - renewals: the period end;
   - checkout: now + 7 days.
3. **After commit:** a job renders the PDF (server-side HTML → PDF) to the private bucket, stores `pdf_object_key`, and emails the owner.
4. **Immutability:** the trigger `invoices_guard_issued` makes issued invoices and their lines immutable except for payment and void fields.

### 15.5 Payment provider interface

```ts
interface PaymentProvider {
  readonly id: 'konnect' | 'flouci' | 'clictopay' | 'paymee';   // only the chosen one is implemented [DEC-12]
  createPayment(i: { invoiceId: string; amountMinor: number; currency: 'TND'; returnUrl: string; webhookUrl: string })
    : Promise<{ providerRef: string; redirectUrl: string }>;
  parseNotification(raw: RawWebhook): { dedupeKey: string; providerRef: string | null } | null;
  verifySignature?(raw: RawWebhook): boolean;                     // only if the provider offers one
  fetchStatus(providerRef: string): Promise<{ status: 'pending' | 'succeeded' | 'failed';
                                              amountMinor: number; currency: string; paidAt?: Date }>;
  refund?(providerRef: string, amountMinor: number): Promise<{ refundRef: string }>;
}
```

### 15.6 Payment confirmation (never from a browser redirect)

1. **Checkout:**
   - `POST /t/{slug}/billing/checkout` creates or reuses the open invoice and a `payments` row (`pending`, `gateway`) with `provider_payment_ref`.
   - It returns `redirectUrl`.
   - The return page only shows "Payment processing…" and polls `GET /billing/subscription`.
2. **Webhook ingestion:** `POST /webhooks/payments/{provider}`:
   - parses minimally;
   - inserts into `payment_events` with `on conflict (provider, dedupe_key) do nothing`;
   - enqueues `billing.process_payment_event {eventId}`;
   - returns `200` within one second (also for duplicates).
3. **Verification job:**
   - Verify the signature if the provider supports one (failure → `rejected`).
   - **Always** call `fetchStatus(providerRef)` over TLS with our API secret.
   - Resolve the tenant with `resolve_payment_reference`. Unknown reference → `unmatched`, plus an alert.
4. **Activation transaction** (tenant context):
   - Locks: L1 tenant `FOR UPDATE` → L7 subscription → invoice → payment.
   - If the payment is already `succeeded`, it is a no-op (idempotent).
   - If amount or currency differ from the invoice's open balance, set `needs_review` and alert.
   - Otherwise:
     - payment becomes `succeeded`;
     - add to `amount_paid_minor`; the invoice becomes `paid` when fully covered;
     - extend the subscription period (renewal), or apply the pending plan (upgrade);
     - the tenant transitions to `active` if it was `trial`, `past_due` or `suspended`;
     - audit `billing.payment_succeeded` (system) and email the owner.
5. **Reconciliation cron (every 15 minutes):** `fetchStatus` for gateway payments `pending` for more than 10 minutes, which covers lost webhooks. After 24 hours still pending → mark `failed` (gateway) and notify.

### 15.7 Manual payments, refunds and credit notes

- **Manual payment** (admin-api, `platform:billing`, TOTP-verified session):
  - Input: invoice, amount, method, reference, received date.
  - `payments_manual_ref` prevents recording the same bank reference twice.
  - The same activation transaction as §15.6 step 4 runs in the target tenant's context. The audit row records the platform actor.
- **Refund:**
  1. A billing admin issues a **credit note** (`document_type='credit_note'`, `corrects_invoice_id`, own number series) for the refunded amount.
  2. They create a `refunds` row (`provider` if the gateway supports refunds [EXT-04], otherwise manual).
  3. Payment becomes `refunded` or `partially_refunded`; the invoice's `amount_credited_minor` increases.
- Refunds never reopen loyalty data and never change tenant status automatically. A full refund of the current period may be followed by a manual cancellation.

### 15.8 Entitlements

**Registry** (`packages/contracts/entitlements.ts`); unknown keys are rejected:

| Key | Type | Enforced at |
| --- | --- | --- |
| `customers_limit` | int or `null` (unlimited) | Customer creation, self sign-up, reactivation |
| `seats_limit` **[MS]** | int or `null` | Active app memberships (invitation creation and acceptance). Roster staff members without login are not counted |
| `branches_limit` | int or `null` | Location creation |
| `services_limit` **[MS]** | int or `null` | Service creation (prevents catalog abuse; generous defaults) |
| `custom_branding` | bool | Branding applied to card and passes (otherwise platform palette) |
| `earning_models` **[MS]** | text[] ⊆ `per_visit`, `per_service`, `per_amount` | Program version creation (e.g. a basic plan may allow only `per_visit`) [DEC-10] |
| `apple_wallet` / `google_wallet` | bool | Wallet endpoints and card buttons (also require the platform flags) |
| `analytics_advanced` | bool | Retention, frequency, staff and spend analytics |
| `notifications` | bool | Automatic customer messages |
| `export` | bool | Customer CSV export |
| `ext_<capability>` [FUTURE] | bool | Extension modules sold as add-ons (§3.6) |

- **Effective entitlements:** the plan's entitlements, overlaid with `subscriptions.entitlement_overrides` while `overrides_expire_at` is NULL or in the future. They are resolved once per request.
- **Limit checks** happen **inside** the creating transaction, after acquiring the L1c advisory lock for that metric. Two concurrent creations at `limit − 1` therefore cannot both pass.
- **Over-limit after a downgrade or override expiry:**
  - Existing data stays and new creations are blocked with `402 PLAN_LIMIT_REACHED {key, limit, current}`.
  - Downgrades are refused when usage exceeds the target plan (`409 DOWNGRADE_EXCEEDS_USAGE`).
  - A downgrade that removes an earning model in use is refused until the program uses an allowed model.

**Example plan seed** (data, not decided pricing [DEC-11]); plans are identical for all categories [DEC-27]:

| Plan | Customers | Seats | Locations | Earning models | Wallets | Branding | Advanced analytics | Notifications | Export |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `starter` | 500 | 2 | 1 | per_visit | — | — | — | — | ✓ |
| `pro` | 2,000 | 6 | 2 | all | Apple + Google | ✓ | ✓ | ✓ | ✓ |
| `business` | unlimited | 15 | 5 | all | Apple + Google | ✓ | ✓ | ✓ | ✓ |

### 15.9 Subscription lifecycle summary

| Event | Effect |
| --- | --- |
| Trial start (Phase 3) | Subscription `trialing`; tenant `trial` |
| Trial end, unpaid | Subscription and tenant `past_due`; grace 7 days |
| Checkout and payment verified | `active`; period starts at payment (trial) or continues (renewal) |
| Renewal | Invoice 7 days before period end; on payment the period extends |
| Upgrade (same interval) | Prorated invoice; new plan applies when paid [DEC-16] |
| Downgrade or interval change | `pending_plan_id` / `pending_interval`, applied at period end after the usage check |
| Cancel | `cancel_at_period_end = true` (re-authentication); resumable until period end |
| Grace expired | Subscription and tenant `suspended` |
| Suspended 30 days | `cancelled` |
| Reactivation after cancellation | New subscription row, new invoice; `active` on payment |

---

## 16. Notifications

Wallet updates are **service state** and always sent. Customer messages are **communications** and are sent only with consent. They use different job queues, so messaging settings can never suppress a wallet update.

| Event | Recipient | v1 channel | Later | Rule |
| --- | --- | --- | --- | --- |
| Staff invitation, email verification, password reset, MFA reset | Staff | Email | — | Transactional |
| Trial ending, invoice issued, payment failed or succeeded, status change | Owner | Email | WhatsApp | Transactional |
| Customer registered | Customer | Handoff QR on screen | SMS/WhatsApp link | Customer-initiated |
| Visit recorded, reward redeemed | Customer | Wallet update only | — | No message |
| Reward unlocked | Customer | Wallet update (lock-screen change message) | WhatsApp/SMS/email | Consent + tenant setting + entitlement |
| Reward expiring in 7 days | Customer | — | WhatsApp/SMS/email | Consent + tenant setting + entitlement |

**Pipeline:** `notifications.enqueue(event)` does the following:

1. Resolves the recipient and address.
2. Checks the tenant setting, the `notifications` entitlement and customer consent for the channel.
3. Applies quiet hours (21:00–09:00 tenant time: schedule for 09:00; drop if older than 24 hours).
4. Inserts a `notifications` row with `dedupe_key` (suppressed rows are recorded with their reason).
5. Enqueues `notify.send {notificationId}` for the channel adapter.

- **Adapters:** `EmailChannel` (v1); `SmsChannel` and `WhatsAppChannel` behind the same interface (deferred, [DEC-09], [EXT-10]: WhatsApp needs Meta business verification and pre-approved templates).
- **Templates:** in code, per locale (fr/ar/en).
- **Opt-out:** every customer message includes an opt-out route (`PUT /public/card/consent`).
- **Legal:** Tunisian personal-data law (Organic Law 2004-63, INPDP) applies; legal review before any customer messaging [EXT-06].

---

## 17. Analytics

All metrics come from SQL over operational tables, filtered by `tenant_id` and a time range in the tenant timezone. A nightly rollup is added **only** if analytics p95 exceeds 500 ms on a seeded 50,000-customer tenant. Metric definitions are identical for every category; only labels change (unit label, category icon).

| Metric | Definition | Main index | Plan |
| --- | --- | --- | --- |
| Total / new customers | Non-anonymized; created in period | `customers_recent` | Basic |
| Active customers | ≥ 1 confirmed visit in the last 60 days | `visits_customer` | Basic |
| Visits today / month / trend | Confirmed visits per bucket, by location and service | `visits_timeline`, `visits_branch`, `visit_services_service` | Basic |
| Points earned | Σ `visit_earn` points in period (and manual adjustments separately) | `ledger_customer` | Basic |
| Rewards available / issued / redeemed | Status counts; by reward type | `rewards_customer`, `rewards_redeemed` | Basic |
| Redemption rate | Redeemed ÷ (redeemed + expired), outcome known | `rewards_customer` | Basic |
| Returning customers | ≥ 2 confirmed visits in period | `visits_customer` | Advanced |
| Visit frequency | Median days between consecutive visits (180 days) | `visits_customer` | Advanced |
| Spend (per-amount programs or when amounts are entered) | Σ `amount_minor`, average per visit, per customer | `visits_timeline` | Advanced |
| Reward value given | Σ `redeemed_value_minor` (when recorded) | `rewards_redeemed` | Advanced |
| Cycle completion | Completed ÷ started (non-superseded, started ≥ 90 days ago) | `cycles_customer` | Advanced |
| Inactive customers | No visit for `settings.inactiveCustomerDays` | `customers_inactive` | Basic |
| 90-day retention | Of customers with a visit 91–180 days ago, share with a visit in the last 90 | `visits_customer` | Advanced |
| Staff activity | Visits, redemptions and voids per app member; visits per roster staff member | `visits_staff`, `visits_performer` | Advanced |
| Write-offs | Case C voids per month | `visits_customer` | Basic |

**Platform analytics** (admin-api), snapshotted nightly to `platform_daily_metrics` with a `category=<code>` dimension:

- tenants by status and by category;
- paid tenants, MRR, new subscriptions, cancellations, logo and revenue churn, failed payments;
- **loyalty monitor:** programs by earning model and reward type, tenants without an active program, median days to first reward per category, anomaly flags (e.g. > 50% of visits with cooldown overrides, unusually large adjustments).

## 18. Wallet architecture

### 18.1 Principles

- **[REQ]** Apple Wallet and Google Wallet are supported, but they are **optional channels**. The browser/PWA card is complete without them, and wallet approvals never gate the card launch.
- The wallet buttons appear only when **all** of the following hold:
  - the platform flag (`wallet.apple.enabled` / `wallet.google.enabled`) is on;
  - the tenant is entitled (`apple_wallet` / `google_wallet`);
  - provider health is OK (certificate valid, issuer approved);
  - the device platform matches.
- The loyalty engine knows nothing about wallets. It enqueues `wallet.customer_changed` inside its transaction, and everything else happens asynchronously.

### 18.2 Separation of concerns

| # | Concern | Location | Responsibility |
| --- | --- | --- | --- |
| 1 | Provider-neutral content | `wallet/pass-content.ts` | Builds `PassContent` from database state; computes a canonical hash |
| 2 | Provider interface | `wallet/providers/wallet-provider.ts` | `WalletProvider` contract (below) |
| 3 | Apple adapter | `wallet/providers/apple/` | `.pkpass` build and signing, APNs push, invalidation |
| 4 | Google adapter | `wallet/providers/google/` | Class/object insert and patch, save JWT, state changes |
| 5 | Update event processing | `wallet/wallet-update.service.ts` + job handlers | `customer_changed` → content version → provider jobs; leases; stale-skip |
| 6 | Registration and devices | `wallet/apple/passkit-webservice.routes.ts`, `wallet/registration.repository.ts` | Apple's web-service contract; device and registration lifecycle |
| 7 | Retry and dead letter | Job registry (§18.6) + `wallet/dead-letter.service.ts` | Backoff, dead-letter queue, admin retry |
| 8 | Reconciliation and monitoring | `wallet/reconcile.job.ts`, metrics | Undelivered detection, stuck leases, certificate and issuer health, alerts |

**Build order [V2]:** concerns 1, 2, 5, 7 and 8 form the **wallet foundation** (Phase 11, step 1), tested with a fake provider. The Apple (3, 6) and Google (4) adapters are then built in parallel (Phase 11, steps 2 and 3).

### 18.3 Provider-neutral content [MS: generic progress and reward]

```ts
interface PassContent {
  schemaVersion: 2;
  tenant:   { id: string; name: string; categoryIconKey: string; logoUrl: string | null;
              colors: { bg: string; fg: string; label: string } | null;
              address: string | null; phone: string | null; locations: { lat: number; lng: number }[] };
  customer: { firstName: string; memberCode: string; memberSince: string /* ISO date */ };
  program:  { status: 'active' | 'paused' | 'ended'; earningModel: 'per_visit' | 'per_service' | 'per_amount' };
  progress: { earned: number; required: number;
              unitSingular: string; unitPlural: string;          // "wash"/"washes", "point"/"points"
              display: 'dots' | 'bar' };                         // dots when required ≤ 20, else bar
  reward:   { nextRewardText: string;                            // "Free service: Exterior wash", "20% off", "15.000 TND off"
              availableCount: number; nextExpiry: string | null };
  qrValue:  string;                                              // LC1.… derived (§12.1); never stored
  state:    'active' | 'voided';
  locale:   'fr' | 'ar' | 'en';
}
```

- `buildPassContent(tx, customerId)` reads the tenant (with category icon), customer, active cycle with its version labels, available rewards and active QR credential under the tenant context.
- Reward text is rendered by one shared formatter, `formatReward(type, values, locale, currency)`, used by the card, the dashboard and both wallet adapters. It never contains category-specific strings.
- `contentHash = sha256(canonicalJson(content))`. QR rotation, progress, labels, reward and branding changes all change the hash.

### 18.4 Provider interface

```ts
interface WalletProvider {
  readonly id: 'apple' | 'google';
  isAvailable(): Promise<{ ok: boolean; reason?: 'certificate_expired' | 'issuer_not_approved' | 'disabled' }>;
  ensureTenantResources(ctx: TenantCtx, c: PassContent): Promise<void>;                  // Google class; no-op for Apple
  createPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<
    { kind: 'pkpass'; bytes: Buffer } | { kind: 'save_url'; url: string }>;
  syncPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult>;    // APNs push / PATCH object
  invalidate(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult>;  // voided / INACTIVE
}
type SyncResult =
  | { outcome: 'success' }
  | { outcome: 'retry'; httpStatus?: number; retryAfterSec?: number; error: string }
  | { outcome: 'permanent_failure'; httpStatus?: number; error: string };
```

### 18.5 Pass lifecycle

| Event | Apple | Google | `wallet_passes` |
| --- | --- | --- | --- |
| Customer taps "Add" | Ticket → `.pkpass` download (§4.4) | Object inserted, save URL returned | Row created (`active`) if none |
| Progress, reward or QR change | Push → device fetches the new pass | `PATCH` object | `content_version` +1 |
| Tenant branding or name change | Per-pass push (batched) | Class `PATCH` + per-object patch (batched) | `content_version` +1 for every active pass |
| Customer deactivated or anonymized | Pass rebuilt with `voided: true`, pushed | Object `state: INACTIVE` | `revoked` |
| Customer reactivated | New pass needed (new serial) | New object | New row; old stays `revoked` |
| Tenant archived | Voided (batched) | `INACTIVE` (batched) | `revoked` (`tenant_archived`) |
| Device removes the pass (Apple) | `DELETE` registration | — | Registration deleted; row stays |

### 18.6 Job registry (all background jobs) [V2]

The job registry in `packages/contracts/jobs.ts` defines each job's name, payload schema, producer, singleton key and retry policy. V1's names are normalized here: `wallet.google.patch` → `wallet.google.sync`.

**Transactional enqueue:**

- Jobs are enqueued with pg-boss `send()` using the **caller's transaction connection**, so a rolled-back transaction never emits a job.
- **Phase 1 spike:** verify that the pinned pg-boss version supports sending through an external transaction executor.
- If it does not, add a minimal `outbox_jobs` table (written in the transaction) plus a relay loop in the worker (`FOR UPDATE SKIP LOCKED`, every 500 ms). The rest of the design is unchanged.

| Job | Producer | Payload | Singleton key | Retries → dead letter |
| --- | --- | --- | --- | --- |
| `wallet.customer_changed` | Loyalty, customers, credentials (in transaction) | `{tenantId, customerId}` | `tenantId:customerId` (collapses bursts) | 5, exponential from 10 s |
| `wallet.tenant_changed` | Tenant profile, branding, program status | `{tenantId}` | `tenantId` | 5 |
| `wallet.apple.sync` | `customer_changed` / `tenant_changed` handlers | `{tenantId, passId}` | `passId` | 8: 30 s, 2 min, 10 min, 1 h, 6 h, … → dead letter |
| `wallet.google.sync` | Same | `{tenantId, passId}` | `passId` | 8, same schedule |
| `wallet.google.class_sync` | `tenant_changed` | `{tenantId}` | `tenantId` | 8 |
| `wallet.invalidate` | Deactivation, anonymization, archive | `{tenantId, passId}` | `passId` | 8 |
| `wallet.reconcile` (cron 02:00) | Cron fan-out | `{tenantId}` | `tenantId` | 3 |
| `wallet.cert_check` (cron daily) | Cron | `{}` | — | 3 |
| `notify.reward_unlocked` / `notify.reward_expiring` / `notify.send` | Loyalty / cron / notifications | `{tenantId, rewardId}` / `{tenantId, notificationId}` | `rewardId` / `notificationId` | 5 |
| `loyalty.expire_rewards` → `loyalty.expire_rewards_tenant` (hourly) | Cron | `{}` → `{tenantId}` | `tenantId` | 3 |
| `loyalty.reward_expiring_reminders` (daily) | Cron | `{tenantId}` | `tenantId` | 3 |
| `loyalty.reconcile_tenant` (nightly) | Cron | `{tenantId}` | `tenantId` | 3 |
| `customers.export` | API | `{tenantId, exportId}` | `exportId` | 3 |
| `billing.process_payment_event` | Webhook | `{eventId}` (global) | `eventId` | 8 |
| `billing.reconcile_payments` (15 min) | Cron | `{}` | — | 3 |
| `billing.render_invoice_pdf` | Invoice issue | `{tenantId, invoiceId}` | `invoiceId` | 5 |
| `billing.trial_ending`, `billing.trial_expired`, `billing.renewal_invoices`, `billing.period_end`, `billing.grace_expired` (daily) | Cron fan-out | `{tenantId}` | `job:tenantId` | 3 |
| `lifecycle.suspended_timeout`, `lifecycle.cancelled_timeout`, `lifecycle.pending_timeout` (daily) | Cron fan-out | `{tenantId}` | `job:tenantId` | 3 |
| `usage.snapshot` (daily) | Cron fan-out | `{tenantId}` | `tenantId` | 3 |
| `maintenance.purge_expired_rows`, `maintenance.audit_partitions` | Cron | `{}` | — | 3 |
| `platform.daily_metrics` (daily) | Cron (admin-api scheduler) | `{date}` | `date` | 3 |

Dead-letter jobs are kept 30 days and shown in **Wallet health / Jobs** (admin) with payload ids, last error and a "retry" action (`platform:wallet_health`).

### 18.7 Update processing (idempotent, order-safe)

```text
on wallet.customer_changed {tenantId, customerId}:               -- withTenantTx (system)
  content = buildPassContent(tx, customerId)
  for each wallet_passes row of customer with status='active' (ascending id):
    if sha256(content) != row.content_hash:
      UPDATE wallet_passes SET content_version = content_version + 1, content_hash = :hash,
                               last_updated_at = clock_timestamp()  WHERE id = row.id
      enqueue('wallet.{provider}.sync', {tenantId, passId}, singletonKey = passId)    -- same transaction

on wallet.{provider}.sync {tenantId, passId}:
  1. lease (own short transaction):
     UPDATE wallet_passes SET sync_lease_until = now() + interval '60 seconds'
      WHERE id = :passId AND (sync_lease_until IS NULL OR sync_lease_until < now())
      RETURNING content_version, delivered_version
     -- no row → another worker holds the lease → re-enqueue with 10 s delay, exit
     -- delivered_version >= content_version → release lease, log 'skipped_stale', exit
  2. content = buildPassContent(read-only tx); v = content_version read in step 1
  3. result = provider.syncPass(…)                                     -- outside any DB transaction
  4. finish (own short transaction):
     success → UPDATE … SET delivered_version = greatest(delivered_version, :v), consecutive_failures = 0,
                           last_error = null, sync_lease_until = null
               if content_version > :v → enqueue another sync (content changed meanwhile)
     retry   → UPDATE … SET consecutive_failures = consecutive_failures + 1, last_error = :e, sync_lease_until = null; throw (pg-boss retries)
     permanent_failure → same update; send to dead letter; alert if > 1% of wallet jobs in an hour
  5. INSERT wallet_update_logs(…)
```

- **Duplicate jobs:** singleton keys collapse queued duplicates, the lease prevents concurrent provider calls for one pass, and provider operations are idempotent (an APNs push is a "something changed" signal; Google `PATCH` sets absolute values).
- **Out-of-order jobs:** jobs carry no content. Each execution sends the **current** content, so a late job can never push older data, and `greatest()` keeps `delivered_version` monotonic.

### 18.8 Failure handling matrix

| Situation | Handling |
| --- | --- |
| Provider call fails transiently (timeout, `429`, `5xx`) | Retry with backoff (respect `Retry-After`); after 8 attempts → dead letter. Card and loyalty unaffected |
| Permanent failure (`400`, invalid content) | Dead letter immediately with error; alert; engineering fixes content and retries from admin |
| Credentials or permission failure (Apple cert rejected, Google `401/403`) | Mark provider health `degraded`; hide "Add" buttons; alert; jobs retry after the fix |
| Duplicate jobs | Singleton keys + lease + idempotent operations (§18.7) |
| Out-of-order jobs | Current-state send + monotonic `delivered_version` |
| QR credential rotation | Content hash changes → sync with the new barcode. Until delivered, the old barcode on the device returns `QR_NOT_FOUND`; staff fall back to search |
| Customer deactivation or anonymization | `wallet.invalidate` (Apple voided pass + push; Google `INACTIVE`); pass row `revoked` |
| Tenant branding or name change | `wallet.tenant_changed` → Google class sync + per-pass syncs in batches of 500, at most 50 syncs per second per provider |
| Pass revocation | `revoked` rows are never re-activated. Apple still serves the voided pass to registered devices; Google keeps `INACTIVE` |
| APNs `410 Unregistered` | Delete that registration; delete the device if it has no registrations left |
| Google `404` on patch | Re-insert the object from current content |
| Google `409` on insert | Treat as existing → patch |
| Worker crash during a provider call | The lease expires after 60 s; pg-boss re-runs the job; current-state send makes it safe |
| Apple certificate expired or about to expire | `wallet.cert_check` alerts at 60, 30 and 7 days. After expiry: Apple health `certificate_expired`, buttons hidden, new downloads refused (`503 WALLET_UNAVAILABLE`), syncs paused (not dead-lettered) until renewal |
| Google issuer not yet approved for publishing | Platform flag `wallet.google.enabled` stays **false** in production (demo mode only allows listed test accounts). Staging uses demo mode with test accounts |
| Provider unavailable at launch | Card launches without wallet buttons; nothing else changes |

### 18.9 Apple Wallet adapter

**Prerequisites [EXT-01]** (start in Phase 1; approval can take days to weeks):

- Apple Developer Program **organization** enrollment (legal entity, D-U-N-S number).
- A Pass Type ID (`pass.<reverse-domain>.loyalty`, one for the platform).
- A Pass Type ID certificate (from a CSR; has an expiry date).
- The Apple WWDR intermediate certificate.
- A public HTTPS API domain.
- Physical iPhones for testing.

**Pass (`storeCard`)** fields:

| Field | Content |
| --- | --- |
| `passTypeIdentifier`, `teamIdentifier`, `serialNumber` | Platform pass type, team, random serial (`wallet_passes.serial_number`) |
| `organizationName`, `logoText`, `description` | Business name; "Loyalty card — {business}" |
| `backgroundColor`, `foregroundColor`, `labelColor` | `PassContent.tenant.colors` or the platform palette |
| `headerFields` | Progress with the tenant unit label, e.g. "7 / 10 washes" or "140 / 200 points", with `changeMessage` "%@" |
| `primaryFields` | `reward.nextRewardText` from the shared reward formatter (e.g. "20% off available", "Free: Exterior wash"), with `changeMessage` "%@" |
| `secondaryFields` | First name; member code |
| `auxiliaryFields` | Available rewards; next expiry date |
| `backFields` | Address, phone, program terms, "Powered by {PRODUCT}" |
| `barcodes` | `[{format: "PKBarcodeFormatQR", message: qrValue, messageEncoding: "iso-8859-1", altText: memberCode}]` |
| `locations` | Up to 10 branch coordinates (`branches.latitude/longitude`) |
| `authenticationToken` | `base64url(HMAC(APPLE_PASS_AUTH_KEY_v, "apple_auth:" ‖ pass.id))` (43 characters; Apple requires ≥ 16); stored as `auth_token_hash` |
| `webServiceURL` | `https://api.DOMAIN/api/v1/wallet/apple` |
| `voided` | `true` when `state = 'voided'` |
| Images | `icon.png` (+@2x, @3x) **required by Apple**, using the platform icon; `logo.png` (+@2x, @3x) from the tenant logo upload's processed variants or the platform logo |
| Localization | `fr.lproj`, `ar.lproj`, `en.lproj` `pass.strings` for labels |

Signing uses `passkit-generator` with the certificate, key and WWDR certificate loaded from secrets at boot. A missing or expired certificate sets health to `degraded`.

**PassKit web service** (Apple's fixed contract, base `…/wallet/apple`):

| Request | Behaviour |
| --- | --- |
| `POST /v1/devices/{deviceLibraryIdentifier}/registrations/{passTypeIdentifier}/{serialNumber}` body `{pushToken}` | Verify `Authorization: ApplePass <token>`: `resolve_wallet_pass('apple', serial)` → constant-time compare of the HMAC hash. Then, in `withTenantTx(pass.tenant)`: upsert `wallet_devices` (update the push token), insert `wallet_registrations`. `201` new, `200` existing, `401` bad token |
| `GET /v1/devices/{deviceLibraryIdentifier}/registrations/{passTypeIdentifier}?passesUpdatedSince={tag}` | No auth header (Apple's design). `apple_serials_for_device(device, passType, tagAsTimestamp)` (cross-tenant resolver, §5.6) → `200 {serialNumbers, lastUpdated}` with `lastUpdated` = max `last_updated_at` as epoch **microseconds** string; `204` if none |
| `GET /v1/passes/{passTypeIdentifier}/{serialNumber}` | Verify token. `If-Modified-Since` ≥ `last_updated_at` **truncated to whole seconds** → `304` (HTTP dates have 1-second precision [V2]). Otherwise build and sign → `200` with `Last-Modified` |
| `DELETE /v1/devices/{deviceLibraryIdentifier}/registrations/{passTypeIdentifier}/{serialNumber}` | Verify token; delete registration; delete the device if orphaned; `200` |
| `POST /v1/log` | Rate-limited; truncated messages to structured logs; `200` |

**APNs push:**

- `POST https://api.push.apple.com/3/device/{pushToken}` over HTTP/2 (Node `http2`), header `apns-topic: {passTypeIdentifier}`, JSON body `{}`, authenticated with the Pass Type ID certificate (TLS client certificate). This is the documented method for pass updates.
- **[V2] correction:** V1 asserted that token-based (`.p8`) authentication is not used for passes. Do not depend on either assumption beyond the documented certificate method. The Phase 11 Apple spike verifies the exact current header requirements against Apple's PassKit documentation.
- Responses: `200` success; `410` → remove the registration; `400 BadDeviceToken` → remove the registration; `429`/`5xx` → retry.

**Certificate rotation runbook:**

1. Create a new certificate for the same Pass Type ID.
2. Deploy it as new secret versions.
3. Verify a test pass download and a test push in staging, then production.
4. Remove the old certificate.

Existing passes keep working because the Pass Type ID is unchanged.

**Readiness:** not production-ready until EXT-01 is complete and an end-to-end update has been observed on a physical iPhone.

### 18.10 Google Wallet adapter

**Prerequisites:**

- **[EXT-02]** A Google Pay & Wallet Console issuer account (`issuerId`), a Google Cloud project with the Wallet API enabled, and a service account added as a user of the issuer.
- **[EXT-02]** **Publishing access** requested and granted. Until then, only listed test accounts can save passes (demo mode).
- **[EXT-03]** Availability for Tunisian users verified on real Android devices with Tunisian Google accounts. Google Wallet is not assumed to be usable in Tunisia.
- Public HTTPS images on `assets.DOMAIN`.

**Objects:**

| Resource | Id | Key fields |
| --- | --- | --- |
| LoyaltyClass (per tenant) | `{issuerId}.tenant_{tenantUuidHex}` | `programName` (business name), `issuerName`, `programLogo`, `hexBackgroundColor` (if entitled), `locations`, `reviewStatus` per Google's rules (verify in spike) |
| LoyaltyObject (per pass) | `{issuerId}.pass_{serialHex}` | `classId`, `state` (`ACTIVE`/`INACTIVE`), `accountName` (first name), `accountId` (member code), `loyaltyPoints` (label = tenant unit label, e.g. "Washes"; string balance "7 / 10"), `secondaryLoyaltyPoints` (available rewards), `barcode` `{type: QR_CODE, value: qrValue, alternateText: memberCode}`, `textModulesData` (reward details, expiry) |

**Save flow:**

1. `POST /public/card/wallet/google` runs `ensureTenantResources` (class insert or patch) and inserts the object (`409` → patch). It creates the `wallet_passes` row.
2. It signs a JWT (RS256, service-account key) with `iss` = service-account email, `aud: "google"`, `typ: "savetowallet"`, `origins: ["https://card.DOMAIN"]`, `payload.loyaltyObjects: [{id}]`.
3. It returns `https://pay.google.com/gp/v/save/{jwt}`.

**Update flow:**

- `syncPass` → `PATCH https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/{id}` with absolute field values. The OAuth access token (scope `wallet_object.issuer`) is cached until expiry.
- When a reward unlocks, a `messages` entry may be added. Notification delivery is Google's decision and is not relied on.

**Quotas:** worker concurrency for `wallet.google.*` starts at 5. Confirm the project quota in the Cloud console (EXT-02).

**Security:**

- The service-account key exists only in `api` and `worker` secrets, with no other GCP roles.
- Objects are addressed only through ids stored in tenant-scoped rows.

**Readiness:** not production-ready until EXT-02 and EXT-03 are satisfied and an update has been observed on a physical Android device.

### 18.11 Device registration and management

- `wallet_devices` stores only the device library id and push token. Both are treated as secrets in logs.
- A device registers per pass. Registrations are tenant-scoped rows; devices are global because one phone can hold passes of many businesses.
- **Cleanup:**
  - APNs `410` or `BadDeviceToken` → delete the registration.
  - Devices with no registrations → deleted.
  - Devices with no registration activity for 18 months → deleted, with their registrations, by the nightly purge.

### 18.12 Reconciliation and monitoring

- **`wallet.reconcile` (nightly, per tenant):**
  - Passes with `delivered_version < content_version` and `last_updated_at` older than 1 hour → re-enqueue sync.
  - Leases older than 10 minutes → cleared.
  - Active passes of inactive customers → `wallet.invalidate`.
- **Metrics:**
  - sync success rate per provider;
  - p95 time from commit to delivery;
  - undelivered count;
  - dead-letter count;
  - days until certificate expiry;
  - issuer approval status.
- **Alerts:**
  - dead letters above 1% per hour;
  - undelivered passes older than 6 hours above 50;
  - certificate expiry within 30 days;
  - provider health `degraded`.
- **Admin screen:** Wallet health (§24, A-12).

---

## 19. API specification (`/api/v1`)

### 19.1 Conventions

| Aspect | Rule |
| --- | --- |
| Hosts | Tenant, public, PassKit and webhooks on `https://api.DOMAIN/api/v1`; platform on `https://admin-api.DOMAIN/api/v1/platform` |
| Format | JSON, camelCase. Money as `{amountMinor: integer, currency: "TND"}`. Timestamps ISO-8601 UTC. Ids as UUID strings |
| Auth | **Staff** = `__Host-lp_staff` + `X-CSRF-Token` (non-GET); **Platform** = `__Host-lp_admin` + CSRF + MFA; **Card** = `Authorization: Card <token>`; **ApplePass** = Apple header; **Provider** = webhook verification (§15.6) |
| Tenant routes | `/t/{slug}/…`; tenant from membership (§5.2); `.strict()` schemas |
| Validation | Zod on params, query and body; `400 VALIDATION_FAILED {errors: [{path, code, message}]}` |
| Idempotency | `Idempotency-Key` header (16–64 characters `[A-Za-z0-9_-]`) required where marked **IK** (§10.5) |
| Lists | `?cursor&limit` (default 25, max 100) → `{items, nextCursor}` |
| Errors | `application/problem+json`: `{type, title, status, code, detail, requestId, errors?, …extra}` |
| Status policies | `operate`, `redeem`, `read`, `billing`, `onboarding` (§14.3) |
| Versioning | Additive changes only within `/v1`; breaking changes → `/v2` |

### 19.2 Error code registry

| Code | HTTP | Meaning |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | Input schema violation |
| `UNAUTHENTICATED` | 401 | No or expired session/token |
| `INVALID_CREDENTIALS` | 401 | Login failed (uniform) |
| `MFA_REQUIRED` / `INVALID_MFA_CODE` | 401 | TOTP needed / wrong |
| `REAUTH_REQUIRED` | 401 | Recent re-authentication needed |
| `PLAN_LIMIT_REACHED` | 402 | `{key, limit, current}` |
| `FEATURE_NOT_IN_PLAN` | 402 | Entitlement missing |
| `FORBIDDEN` | 403 | `{permission}` missing or resource rule |
| `CSRF_REJECTED` | 403 | Token or Origin check failed |
| `EMAIL_NOT_VERIFIED` | 403 | — |
| `TENANT_STATUS_BLOCKED` | 403 | `{status, policy}` |
| `BRANCH_NOT_ALLOWED` | 403 | Staff outside branch scope |
| `TENANT_NOT_FOUND`, `CUSTOMER_NOT_FOUND`, `VISIT_NOT_FOUND`, `REWARD_NOT_FOUND`, `CYCLE_NOT_FOUND`, `INVOICE_NOT_FOUND`, `MEMBER_NOT_FOUND`, `PLAN_NOT_FOUND` | 404 | Not found **or belongs to another tenant** |
| `EMAIL_MISMATCH` | 409 | Signed-in user's email differs from the invitation email |
| `QR_NOT_FOUND` | 404 | Unknown, revoked or foreign QR |
| `CARD_NOT_FOUND` | 404 | Unknown card token |
| `ACCOUNT_LOCKED` | 423 | — |
| `SLUG_TAKEN`, `PHONE_EXISTS`, `ALREADY_MEMBER`, `NAME_TAKEN`, `LAST_OWNER`, `TRIAL_ALREADY_USED` | 409 | Conflicts |
| `CUSTOMER_INACTIVE` | 409 | Customer not active |
| `LOYALTY_COOLDOWN_ACTIVE` | 409 | `{until}` |
| `PROGRAM_NOT_ACTIVE` | 409 | Program draft |
| `VISIT_ALREADY_VOIDED` | 409 | — |
| `VOID_AFFECTS_SETTLED_CYCLE` | 409 | `{settledRewardIds}`; resend with `acknowledgeSettled: true` |
| `ADJUSTMENT_EXCEEDS_PROGRESS` | 409 | `{available}` |
| `REWARD_NOT_AVAILABLE` | 409 | `{status}` |
| `DOWNGRADE_EXCEEDS_USAGE` | 409 | `{key, limit, current}` |
| `INVALID_TRANSITION` | 409 | Tenant or subscription status |
| `INVITATION_INVALID` / `TOKEN_INVALID_OR_EXPIRED` | 400 | — |
| `REWARD_EXPIRED` | 410 | `{expiresAt, expiredAt}`; expiry committed |
| `CARD_LINK_REPLACED` / `CARD_INACTIVE` / `PROGRAM_ENDED` | 410 | Card states (§23) |
| `IDEMPOTENCY_KEY_REUSED` | 422 | Same key, different request |
| `QR_MALFORMED`, `SERVICE_INVALID`, `NO_ELIGIBLE_SERVICES`, `PROGRAM_INCOMPLETE` | 422 | — |
| `CATEGORY_NOT_FOUND` | 404 | Unknown or non-active category code |
| `ATTRIBUTE_INVALID` | 422 | `{key}` value fails its definition |
| `AMOUNT_REQUIRED` | 422 | `per_amount` program needs `eligibleAmountMinor` |
| `STAFF_MEMBER_INVALID` | 422 | Unknown or inactive roster staff member |
| `REWARD_SERVICE_INVALID` | 422 | Reward service missing, archived or foreign |
| `EARNING_MODEL_NOT_IN_PLAN` | 402 | Plan entitlement `earning_models` excludes the model |
| `ADJUSTMENT_TOO_LARGE` | 422 | Adjustment exceeds the allowed size (§11.10) |
| `MEMBERSHIP_ALREADY_LINKED` | 409 | Membership already linked to another roster entry |
| `SERVICE_IN_ACTIVE_REWARD` | 409 | Cannot archive the current reward service |
| `RATE_LIMITED` | 429 | `Retry-After` |
| `TRANSIENT_CONFLICT` | 503 | Lock or deadlock retries exhausted; retry with the same key |
| `WALLET_UNAVAILABLE` | 503 | Provider health degraded |

### 19.3 Auth and account (`api.DOMAIN`)

| Endpoint | Auth | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /auth/register` | Public; 5/h/IP | `email`, `password`, `fullName`, `locale` | `202` always | `400` |
| `POST /auth/verify-email` | Token | `token` | `204` | `TOKEN_INVALID_OR_EXPIRED` |
| `POST /auth/verify-email/resend` | Public; 3/h | `email` | `202` always | `429` |
| `POST /auth/login` | Public; limits §4.6 | `email`, `password`, `totp?`, `turnstileToken?` | `200 {user, memberships, csrfToken}` + cookie | `INVALID_CREDENTIALS`, `MFA_REQUIRED`, `INVALID_MFA_CODE`, `ACCOUNT_LOCKED`, `EMAIL_NOT_VERIFIED` |
| `POST /auth/logout` | Staff | — | `204` | — |
| `GET /auth/me` | Staff | — | `200 {user, memberships[{tenantSlug, tenantName, role, tenantStatus, permissions}], csrfToken}` | `401` |
| `POST /auth/reauthenticate` | Staff | `password`, `totp?` | `204` (sets `reauthenticated_at`) | `INVALID_CREDENTIALS` |
| `POST /auth/password/forgot` | Public | `email` | `202` always | `429` |
| `POST /auth/password/reset` | Token | `token`, `password` | `204`; all sessions revoked | `TOKEN_INVALID_OR_EXPIRED`, `400` (weak/breached) |
| `POST /auth/mfa/setup` · `/enable` · `/disable` | Staff (+ re-auth for disable) | `code`, `password` | `200 {otpauthUri, recoveryCodes}` / `204` | `INVALID_MFA_CODE` |
| `GET /auth/sessions` · `DELETE /auth/sessions/{id}` | Staff | — | list / `204` | `404` |
| `PATCH /me` | Staff | `fullName?`, `locale?` | `200` | — |
| `POST /me/password` | Staff + re-auth | `currentPassword`, `newPassword` | `204`; other sessions revoked | — |
| `POST /invitations/accept` | Invitation token (+ session or new-account fields) | `token`, `fullName?`, `password?` | `200 {tenantSlug}` | `INVITATION_INVALID`, `409 EMAIL_MISMATCH`, `PLAN_LIMIT_REACHED` |

### 19.4 Categories, onboarding, business, team, locations, services [MS]

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /categories` | Public (cached 1 h) | `locale` | `200 {items[{code, name, description, iconKey, capabilities}]}` (status `active` only) | — |
| `GET /categories/{code}/templates` | Staff session | `locale` | `200 {services[], loyaltyTemplates[], serviceAttributes[]}` | `404 CATEGORY_NOT_FOUND` |
| `POST /onboarding/tenants` | Staff, verified email; ≤ 3 pending | `categoryCode`, `name`, `slug`, `phone`, `city`, `timezone`, `locale` | `201 {tenant}` | `SLUG_TAKEN`, `CATEGORY_NOT_FOUND` |
| `GET /t/{slug}/onboarding` | owner · any | — | `200 {step, checklist}` | — |
| `POST /t/{slug}/onboarding/services` | owner · onboarding | `fromTemplates[{templateId, name?, priceType?, priceMinor?, durationMinutes?}]`, `custom[]` | `201 {services}` | `SERVICE_INVALID`, `NAME_TAKEN` |
| `POST /t/{slug}/onboarding/start-trial` | owner · onboarding | `planCode` | `200 {tenant, subscription}` | `TRIAL_ALREADY_USED`, `PLAN_NOT_FOUND` |
| `POST /t/{slug}/onboarding/activate-program` | owner · onboarding/operate | — | `200` | `PROGRAM_INCOMPLETE` |
| `GET /t/{slug}` | member · read | — | `200 {tenant, category{code, name, iconKey}, capabilities, entitlements, usage, settings}` | — |
| `PATCH /t/{slug}` | `tenant:update` · operate | `name?`, `legalName?`, `taxIdentifier?`, `contactEmail?`, `phone?`, `websiteUrl?`, `address?`, `branding?`, `settings?` | `200`; `wallet.tenant_changed` if displayed fields changed | `FEATURE_NOT_IN_PLAN` (branding colours) |
| `POST /t/{slug}/category` | owner + re-auth · operate | `categoryCode` | `200 {category, hiddenAttributeCount}` (defaults only; data unchanged) [DEC-26] | `CATEGORY_NOT_FOUND` |
| `POST /t/{slug}/uploads` · `POST /t/{slug}/uploads/{id}/complete` | `tenant:update` | `purpose`, `contentType`, `sizeBytes` | `201 {uploadId, url, fields}` / `200 {status}` | `422` rejected |
| `GET /t/{slug}/members` · `PATCH /{id}` · `POST /{id}/remove` | `staff:read` / `staff:roles` (role, extra permissions; re-auth) / `staff:manage` | `role?`, `status?`, `branchIds?`, `extraPermissions?` | `200` | `LAST_OWNER`, `FORBIDDEN` |
| `GET/POST /t/{slug}/invitations` · `POST /{id}/revoke` · `/resend` | `staff:manage` (managers invite `staff` only) · operate | `email`, `role`, `branchIds[]`, `createStaffProfile` | `201/200` | `PLAN_LIMIT_REACHED (seats_limit)`, `ALREADY_MEMBER` |
| `GET /t/{slug}/staff-members` | `catalog:read` | `status?` | `200 {items[{id, displayName, title, membershipId?, status, serviceIds}]}` | — |
| `POST /t/{slug}/staff-members` · `PATCH /{id}` | `staff:manage` · operate | `displayName`, `title?`, `membershipId?`, `status?`, `serviceIds?` | `201/200` | `MEMBER_NOT_FOUND`, `409 MEMBERSHIP_ALREADY_LINKED` |
| `GET /t/{slug}/branches` · `POST` · `PATCH /{id}` | read: member; write `branches:manage` · operate | `name`, `address`, `phone`, `latitude`, `longitude`, `openingHours?`, `status` | `200/201` | `PLAN_LIMIT_REACHED`, `NAME_TAKEN` |
| `GET /t/{slug}/services` | `catalog:read` | `status?`, `include=attributes,staff` | `200 {items[{id, name, description, priceType, priceMinor, durationMinutes, status, staffMemberIds, attributes{key: value}}]}` | — |
| `POST /t/{slug}/services` · `PATCH /{id}` | `services:manage` · operate | `name`, `description?`, `priceType`, `priceMinor?` (required for `fixed`/`from`), `durationMinutes?`, `status?`, `displayOrder?`, `staffMemberIds?`, `attributes?{key: value}` | `201/200` | `NAME_TAKEN`, `SERVICE_INVALID`, `ATTRIBUTE_INVALID {key}`, `PLAN_LIMIT_REACHED (services_limit)`, `409 SERVICE_IN_ACTIVE_REWARD` (archiving the reward service of the current version) |

### 19.5 Customers, credentials, QR, exports

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}/customers` | `customers:read` · read | `q?`, `status?`, `hasAvailableReward?`, `inactiveDays?`, `cursor`, `limit` | `200 {items[{id, firstName, lastName, phoneMasked, memberCode, progress{earned, required, unitPlural}, availableRewards, lastVisitAt, status}]}` | — |
| `POST /t/{slug}/customers` **IK** | `customers:create` · operate | `firstName`, `lastName?`, `phone?`, `email?`, `homeBranchId?`, `preferredLocale?`, `marketingConsent {granted, channels[]}` | `201 {customer, cardLinkUrl, handoffQr}` (link shown once) | `PHONE_EXISTS {customerId, status}`, `PLAN_LIMIT_REACHED` |
| `GET /t/{slug}/customers/{id}` | `customers:read` | — | `200 {customer, progress, availableRewards, credentials{qr, cardLink}{activeSince, lastUsedAt}, wallet}` | `CUSTOMER_NOT_FOUND` |
| `PATCH /t/{slug}/customers/{id}` | `customers:update` · operate | profile fields | `200` | `PHONE_EXISTS` |
| `POST /t/{slug}/customers/{id}/deactivate` · `/reactivate` | `customers:deactivate` · operate | `reason` | `200` (reactivate returns `cardLinkUrl`, `handoffQr`) | `PLAN_LIMIT_REACHED` (reactivate) |
| `POST /t/{slug}/customers/{id}/anonymize` | `customers:anonymize` + re-auth | `confirmFirstName` | `200` | `REAUTH_REQUIRED`, `422` |
| `GET /t/{slug}/customers/{id}/visits` · `/rewards` · `/cycles` · `/ledger` · `/consent-history` | `customers:read` (ledger: + `loyalty:read`) | cursor | `200 {items}` | — |
| `POST /t/{slug}/customers/{id}/credentials/rotate` **IK** | `customers:rotate_credentials` · operate | `kinds: ('qr'\|'card_link')[]`, `reason` | `200 {cardLinkUrl?, handoffQr?}` | `CUSTOMER_INACTIVE` |
| `POST /t/{slug}/customers/{id}/loyalty-adjustments` **IK** | `loyalty:adjust` (+ re-auth if \|points\| > 3 × points per visit, or > 10 % of required) · operate | `points` (non-zero integer), `kind`, `reason` | `201 {entries, progress, rewardsIssued}` | `ADJUSTMENT_EXCEEDS_PROGRESS`, `ADJUSTMENT_TOO_LARGE`, `CUSTOMER_INACTIVE`, `PROGRAM_NOT_ACTIVE` |
| `GET /t/{slug}/customers/{id}/wallet` · `POST …/wallet/resync` | `customers:read` / `wallet:resync` | — | `200` / `202` | — |
| `POST /t/{slug}/customers/exports` · `GET /t/{slug}/exports/{id}` | `customers:export` + entitlement `export` | `filters?` | `202 {exportId}` / `200 {status, downloadUrl?}` | `FEATURE_NOT_IN_PLAN` |
| `POST /t/{slug}/qr/resolve` | `qr:resolve` · read; 60/min/member | `payload` (raw scanned string) | `200 {customer{id, firstName, lastName, memberCode, status}, progress, availableRewards[], cooldownUntil, earningModel}` | `QR_MALFORMED`, `QR_NOT_FOUND`, `RATE_LIMITED` |

### 19.6 Loyalty, visits, rewards [MS: earning models and reward types]

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}/loyalty/program` | `loyalty:read` | — | `200 {status, version, eligibleServices[{serviceId, points}]}` | — |
| `GET /t/{slug}/loyalty/templates` | `loyalty:read` | — | `200 {items}` (category templates, localized) | — |
| `PUT /t/{slug}/loyalty/program` | `loyalty:manage` · operate | `ProgramRulesInput` (below) | `200 {version, activeCyclesKeepPreviousRules}` | `NO_ELIGIBLE_SERVICES`, `SERVICE_INVALID`, `REWARD_SERVICE_INVALID`, `EARNING_MODEL_NOT_IN_PLAN`, `400` model/field mismatch |
| `POST /t/{slug}/loyalty/program/preview` | `loyalty:manage` | `ProgramRulesInput` + sample visit | `200 {pointsForSample, visitsToReward, rewardText, cardPreview}` (no writes) | `400` |
| `POST /t/{slug}/loyalty/program/activate` · `/pause` | `loyalty:manage` · operate | — | `200` | `PROGRAM_INCOMPLETE` |
| `GET /t/{slug}/loyalty/program/versions` | `loyalty:read` | — | `200 {items}` | — |
| `GET /t/{slug}/cycles/{id}` | `customers:read` | — | `200 {cycle, ledgerEntries, visits, reward}` | `CYCLE_NOT_FOUND` |
| `POST /t/{slug}/visits/quote` | `visits:create` | same body as `POST /visits` | `200 {points, capped, completesRewards, cooldownUntil}` (dry run, no writes) | as `POST /visits` |
| `POST /t/{slug}/visits` **IK** | `visits:create` (branch scope) · operate | `customerId`, `branchId`, `lines[{serviceId, quantity}]` (≥ 1), `eligibleAmountMinor?` (**required for `per_amount`**), `amountMinor?`, `performedByStaffMemberId?`, `source`, `note?`, `cooldownOverride? {reason}` (owner/manager) | `201 {visit, pointsEarned, capped, progress, rewardsIssued[], nextCycle?}` | `CUSTOMER_NOT_FOUND`, `CUSTOMER_INACTIVE`, `LOYALTY_COOLDOWN_ACTIVE`, `SERVICE_INVALID`, `AMOUNT_REQUIRED`, `STAFF_MEMBER_INVALID`, `BRANCH_NOT_ALLOWED`, `TENANT_STATUS_BLOCKED` |
| `GET /t/{slug}/visits` | `visits:read` | `from`, `to`, `branchId?`, `memberId?`, `staffMemberId?`, `customerId?`, `status?`, `voidEffect?` | `200 {items}` | — |
| `GET /t/{slug}/visits/{id}` | `visits:read` | — | `200 {visit, lines, ledgerEntries}` | `VISIT_NOT_FOUND` |
| `GET /t/{slug}/visits/{id}/void-preview` | `visits:void` | — | `200 {case, effect, progressAfter, rewardsAffected}` | — |
| `POST /t/{slug}/visits/{id}/void` **IK** | `visits:void` (+ `visits:void_settled` for case C) · operate | `reason` (3–500), `acknowledgeSettled?: boolean` | `200 {visit, effect, progress, recalculation?}` | `VISIT_ALREADY_VOIDED`, `VOID_AFFECTS_SETTLED_CYCLE`, `FORBIDDEN` |
| `GET /t/{slug}/rewards` | `customers:read` | `status?`, `expiringWithinDays?`, `customerId?`, `rewardType?` | `200 {items}` | — |
| `POST /t/{slug}/rewards/{id}/redeem` **IK** | `rewards:redeem` (branch scope) · redeem | `branchId`, `redeemedValueMinor?`, `note?` | `200 {reward}` | `REWARD_NOT_FOUND`, `REWARD_NOT_AVAILABLE`, `REWARD_EXPIRED` (committed), `CUSTOMER_INACTIVE` |
| `POST /t/{slug}/rewards/{id}/cancel` **IK** | `rewards:cancel` · redeem | `reason` | `200 {reward}` | `REWARD_NOT_AVAILABLE` |

```ts
// packages/contracts/loyalty.ts — validated with a Zod discriminated union on earningModel / rewardType
type ProgramRulesInput = {
  earningModel: 'per_visit' | 'per_service' | 'per_amount';
  pointsPerVisit?: number;                 // per_visit (1–1000)
  amountUnitMinor?: number;                // per_amount (≥ 1)
  pointsPerAmountUnit?: number;            // per_amount (1–1000)
  maxPointsPerVisit?: number;              // required for per_amount; ≤ requiredPoints × 10
  requiredPoints: number;                  // 1–10000
  unitLabelSingular: string; unitLabelPlural: string;
  allServicesEligible: boolean;
  eligibleServices: { serviceId: string; points?: number }[];   // points required for per_service
  reward: { type: 'free_service'; serviceId: string; name: string; description?: string }
        | { type: 'discount_percent'; percent: number /* 0.01–100, stored as bp */; name: string; description?: string }
        | { type: 'discount_amount'; amountMinor: number; name: string; description?: string }
        | { type: 'custom'; name: string; description?: string };
  rewardValidityDays: number | null;
  minMinutesBetweenVisits: number;         // 0–10080
};
```

### 19.7 Analytics and audit

| Endpoint | Permission | Request | Success |
| --- | --- | --- | --- |
| `GET /t/{slug}/analytics/overview` | `analytics:read` | `period` (`today`,`7d`,`30d`,`month`) | `200 {customers, newCustomers, visitsToday, visitsMonth, rewardsAvailable, rewardsRedeemed, retention90d?}` |
| `GET /t/{slug}/analytics/visits` | `analytics:read` | `from`, `to`, `granularity`, `branchId?` | `200 {series}` |
| `GET /t/{slug}/analytics/customers` · `/rewards` | `analytics:read` (+ `analytics_advanced` for retention and frequency) | `from`, `to` | `200` |
| `GET /t/{slug}/analytics/staff` | `analytics:staff` + `analytics_advanced` | `from`, `to` | `200` |
| `GET /t/{slug}/analytics/write-offs` | `analytics:read` | `month` | `200 {items}` |
| `GET /t/{slug}/audit` | `audit:read` | `action?`, `actorId?`, `targetId?`, `from`, `to`, cursor | `200 {items}` |

### 19.8 Billing (tenant)

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /plans` | Public | — | `200 {items[{code, name, prices, trialDays, entitlements}]}` | — |
| `GET /t/{slug}/billing/subscription` | `billing:read` · billing | — | `200 {subscription, plan, usage, openInvoice?}` | — |
| `POST /t/{slug}/billing/checkout` **IK** | `billing:manage` · billing | `invoiceId?` (pay open) or `{planCode, interval}`, `method` (`gateway` \| `manual_transfer`) | `201 {invoiceId, redirectUrl?}` or `{bankDetails, reference}` | `DOWNGRADE_EXCEEDS_USAGE`, `503` (gateway unavailable) |
| `POST /t/{slug}/billing/change-plan` | `billing:manage` | `planCode`, `interval` | `200 {effective: 'on_payment' \| 'period_end', invoiceId?}` | `DOWNGRADE_EXCEEDS_USAGE` |
| `POST /t/{slug}/billing/cancel` · `/resume` | `billing:manage` + re-auth (cancel) | `reason?` | `200` | `INVALID_TRANSITION` |
| `GET /t/{slug}/billing/invoices` · `/invoices/{id}/pdf` · `/payments` | `billing:read` | cursor | `200` / signed URL | `INVOICE_NOT_FOUND` |
| `POST /webhooks/payments/{provider}` (GET also if the provider requires) | Provider | raw | `200` after durable insert (duplicates too) | `400` unparseable |

### 19.9 Public card and self sign-up (`Authorization: Card <token>` unless noted)

| Endpoint | Request | Success | Errors |
| --- | --- | --- | --- |
| `GET /public/card` | — | `200 {business{name, logoUrl, colors, address?, phone?}, customer{firstName, memberCode}, category{iconKey}, program{status, earningModel, rules{unitSingular, unitPlural, required, earningSummary}}, qrValue, progress{earned, required, display}, nextRewardText, rewards{available[{id, type, text, expiresAt}], recent[]}, wallet{apple, google}, fetchedAt}` | `CARD_NOT_FOUND`, `CARD_LINK_REPLACED`, `CARD_INACTIVE`, `PROGRAM_ENDED`, `RATE_LIMITED` |
| `GET /public/card/visits` | cursor | `200 {items[{date, branchName, services[]}]}` | as above |
| `GET /public/card/rewards` | cursor | `200 {items[{name, status, issuedAt, expiresAt, redeemedAt}]}` | as above |
| `PUT /public/card/consent` | `granted`, `channels[]` | `204` (consent event logged) | as above |
| `POST /public/card/wallet/apple/ticket` | — | `200 {downloadUrl}` (60-second signed ticket) | `FEATURE_NOT_IN_PLAN`, `WALLET_UNAVAILABLE` |
| `GET /public/wallet/apple/download/{ticket}` (no header) | — | `200 application/vnd.apple.pkpass` | `410` expired ticket |
| `POST /public/card/wallet/google` | — | `200 {saveUrl}` | `FEATURE_NOT_IN_PLAN`, `WALLET_UNAVAILABLE` |
| `GET /public/join/{tenantSlug}` (public) | — | `200 {business}` | `404` if self sign-up disabled |
| `POST /public/join/{tenantSlug}` (public, Turnstile, 5/h/IP) | `firstName`, `phone`, `consent`, `turnstileToken` | `201 {cardLinkUrl}` or `202 {message}` (existing phone; no enumeration) | `PLAN_LIMIT_REACHED` → `202` neutral message to the customer, alert to the owner |

### 19.10 Apple PassKit web service

Endpoints and behaviour are as in §18.9, under `/wallet/apple/v1/…`.

### 19.11 Platform (`admin-api.DOMAIN/api/v1/platform`, platform session + MFA)

| Endpoint | Permission | Request | Success / notes |
| --- | --- | --- | --- |
| `POST /auth/login` · `/auth/logout` · `GET /auth/me` · `POST /auth/reauthenticate` | — | `email`, `password`, `totp` | `__Host-lp_admin` cookie |
| `GET /overview` | `platform:analytics` (+ `platform:revenue` for money) | `period` | KPIs, wallet health summary |
| `GET /tenants` · `GET /tenants/{id}` | `platform:tenants:read` | `q`, `status`, `planCode`, `trialEndingWithinDays` | Profile, owners, usage, subscription, invoices, status history, wallet health |
| `POST /tenants/{id}/status` | `platform:tenants:status` + TOTP re-auth | `status`, `reason` | `INVALID_TRANSITION` |
| `GET /tenants/{id}/customers` · `/visits` · `/audit` | `platform:tenant_data:read` + `X-Access-Reason` | cursor | Audited per call; phones masked; `POST /tenants/{id}/customers/{cid}/reveal-phone` audited |
| `POST /approvals` · `POST /approvals/{id}/approve` · `/reject` | `platform:approvals` | `action`, `targetTenantId`, `reason` | Approver ≠ requester; expires in 24 h |
| `POST /tenants/{id}/purge` | `platform:tenants:purge` + TOTP | `approvalId` | `202`; tenant must be `archived` ≥ 90 days |
| `GET/POST/PATCH /plans`, `PUT /plans/{id}/entitlements` | `platform:plans` (+ TOTP for price changes) | Plan fields; entitlement map validated against the registry | Price changes affect new subscriptions and renewals after notice [DEC-11] |
| `PATCH /subscriptions/{id}` | `platform:billing` | `trialEndsAt?`, `planId?`, `entitlementOverrides?`, `overridesExpireAt?`, `reason` | Audited |
| `GET /invoices` · `POST /invoices/{id}/void` · `POST /credit-notes` | `platform:billing` | filters / `reason` / `{invoiceId, lines, reason}` | Credit notes numbered in the `CN` series |
| `GET /payments` · `POST /payments/manual` · `POST /payments/{id}/refund` | `platform:billing` (+ TOTP for refunds) | manual: `invoiceId`, `amountMinor`, `method`, `reference`, `receivedAt`; refund: `amountMinor`, `reason`, `method` | Same activation transaction (§15.6) |
| `GET /payment-events` · `POST /payment-events/{id}/reprocess` | `platform:billing` | filters | — |
| `GET/POST/PATCH /users` | `platform:users` (+ TOTP) | `email`, `roles[]` | Account separation enforced (§4.5) |
| `POST /support/resend-invitation` · `/reset-owner-mfa` · `/unlock-user` | `platform:support_actions` | target + `reason` + checklist confirmation | Audited |
| `GET /audit` | `platform:audit` (scoped by role) | filters | — |
| `GET /wallet-health` · `GET /jobs/dead-letter` · `POST /jobs/{id}/retry` | `platform:wallet_health` | filters | — |
| `GET /categories` · `POST /categories` · `PATCH /categories/{id}` | `platform:categories` (+ TOTP for retire) | code, localized names, icon, unit labels, capabilities, status | Code immutable after creation; retiring hides it from sign-up only |
| `GET/POST/PATCH /categories/{id}/service-templates` · `/loyalty-templates` · `/attributes` | `platform:categories` | Template and attribute fields (§9.3), validated like tenant inputs | Changes affect future onboarding only; attribute retirement hides fields |
| `PUT /tenants/{id}/capabilities/{capability}` | `platform:categories` + TOTP | `enabled`, `reason` | Writes `tenant_capability_overrides`; audited |
| `GET /loyalty-monitor` | `platform:analytics` | `categoryCode?`, `earningModel?` | Programs by category and model; tenants without an active program; anomaly flags (§24, A-16) |
| `GET/PUT /config` | `platform:config` (+ TOTP) | key/value (validated per key) | Audited |

---

## 20. Frontend architecture

| App | Host | Users | Initial JS budget (gzip) | API client mode | PWA |
| --- | --- | --- | --- | --- | --- |
| `apps/web` | `app.DOMAIN` | Owners, managers, staff of any business category | ≤ 250 KB; lazy route chunks | `credentials: 'include'` + CSRF header | Installable (front-desk tablet), **no offline writes** |
| `apps/admin` | `admin.DOMAIN` | Platform staff | ≤ 300 KB | `credentials: 'include'` + CSRF, `admin-api` host | No |
| `apps/card` | `card.DOMAIN` | Customers | ≤ 90 KB | `credentials: 'omit'`, `Authorization: Card` | Yes, offline card (§23.3) |

**Shared rules (kept from V2):**

- **Server state:** TanStack Query; keys start with the tenant slug (web) or a card fingerprint (card); switching tenants clears the cache.
- **Mutations:** `IK` mutations create their `Idempotency-Key` when the confirmation UI opens and reuse it for automatic retries (network errors and `503 TRANSIENT_CONFLICT`, up to 2 times).
- **Errors:** problem+json → typed errors → localized messages from the error registry; `requestId` shown in error details.
- **Forms:** React Hook Form + shared Zod schemas, including discriminated unions for earning models and reward types.
- **i18n:** fr, ar (RTL), en; logical CSS properties; tenant timezone for dates.
- **Sentry:** PII scrubbing; card path tokens stripped.

**Business-agnostic UI rules [MS]:**

1. **No category conditionals in UI code.**
   - Differences come from data: category icon key, unit labels, earning model, reward type, attribute definitions and capability flags returned by `GET /t/{slug}`.
   - Lint forbids comparing against category codes outside the admin categories feature.
2. **Earning-model-adaptive components:**
   - `VisitForm`, `ProgramRulesForm` and `ProgressDisplay` switch on `earningModel` and `display` (`dots`/`bar`).
   - `RewardText` uses the shared `formatReward`.
3. **Generic attribute rendering:** `AttributeFields` renders typed inputs (text, number, decimal, switch, select) from definitions.
4. **Capability-gated routes:** extension modules register routes, navigation items and onboarding hooks only when the tenant's effective capabilities include them. MVP ships none.
5. **Icon set:** one neutral line-icon set (e.g. Lucide), with category icon keys mapped in `packages/ui/category-icons.ts`. No industry illustrations in shared screens.

```text
apps/web/src/
  app/            providers, router, shell, tenant switcher, status banners, capability-gated route registry
  auth/           sign-in, register, verify, reset, accept-invite, MFA
  onboarding/     category → business → services → plan → loyalty → team → activate
  features/
    dashboard/ scanner/ visits/ customers/ rewards/ loyalty/ services/ team/ locations/
    billing/ settings/ audit/
  lib/            api client, query keys, i18n, money/date formatters, usePermission, useCapabilities, formatReward
apps/card/src/
  routes: / · /c/:token · /c/:token/rewards · /c/:token/history · /c/:token/info · /j/:tenantSlug · /help/lost-card
  sw.ts   service worker (§23.3)
apps/admin/src/
  features: overview, tenants, categories, loyalty-monitor, subscriptions, plans, payments, invoices, users,
            support, audit, wallet-health, jobs, config, approvals
```

## 21. UX foundations

### 21.1 Principles

1. **Front-desk first.** A staff member confirms a scanned visit in **under 10 seconds** (under 15 seconds when an amount must be typed). The scanner is one tap away from anywhere; touch targets are ≥ 48 px.
2. **Customer first.** The QR is visible within 2 seconds of opening the card link (LCP < 1.5 s on 4G).
3. **Industry-neutral identity [MS]:**
   - The platform brand ({PRODUCT}, [DEC-24]) is a modern, neutral SaaS identity: one brand accent, neutral greys, a clean sans-serif, line icons, no industry imagery.
   - Business identity (logo, colours with `custom_branding`, category icon) appears on the customer card, wallet passes and the dashboard header only.
4. **Words the business chose:**
   - Progress uses the program's unit labels ("7 of 8 washes", "140 of 200 points").
   - Rewards use the shared formatter ("20% off your next visit", "15.000 TND off", "Free: Gel polish").
   - Generic UI copy says "visit", "service", "staff member", "location", "business" — never an industry term.
5. **Only the fields that matter:**
   - Forms show only what the earning model, reward type, roster and capabilities require.
   - No amount field unless the program is per-amount or amount entry is enabled; no duration column unless any service has one; no "Performed by" without a roster.
6. **Plain status language** and next-step error messages.
7. **Safe destructive actions:** void, cancel, deactivate, anonymize, rotate, adjust and category change require a reason and a dialog with the server's preview of the consequence.
8. **Accessibility:** WCAG 2.2 AA; the contrast checker on tenant colours; keyboard operation; screen-reader labels; `prefers-reduced-motion`.
9. **Bilingual parity:** every screen is designed and reviewed in French and Arabic (RTL) [EXT-13].

### 21.2 Layout and breakpoints

| Breakpoint | Business app | Card app |
| --- | --- | --- |
| Phone < 640 px | Bottom bar: Scan (center) · Customers · Rewards · More | Single column |
| Tablet 640–1024 px | Collapsible sidebar; scanner and visit panel side by side in landscape | Centered column, max 480 px |
| Desktop > 1024 px | Fixed sidebar: Dashboard · Scan · Visits · Customers · Rewards · Loyalty · Services · Team · Locations · Settings · Billing · Audit | Same as tablet |

### 21.3 Design system (`packages/ui`)

| Layer | Content |
| --- | --- |
| Tokens | Neutral colour scale, one brand accent, success/warning/danger/info, 4 px spacing, radius 8, type scale 12–32, 2 elevations; light and dark |
| Primitives (Radix) | Dialog, Sheet, Popover, Dropdown, Tabs, Toast, Tooltip, Checkbox, Switch, RadioGroup |
| Components | Button, Input, MoneyInput (millimes, numeric keypad), PhoneInput, Select, Combobox, DateRangePicker, DataTable, StatCard, **ProgressDisplay** (dots ≤ 20 / bar), **RewardText**, **AttributeFields**, **CategoryIcon**, **EarningModelPicker**, **RewardTypePicker**, QRCode, MemberCode, Badge, Banner, EmptyState, ErrorState, Skeleton, ConfirmWithReasonDialog, TypeToConfirmDialog, UpgradePrompt, CameraViewport |
| Patterns | Search-as-you-type list; master/detail; template-prefilled wizard; adaptive forms; confirm-with-preview; status banners; no optimistic UI for loyalty mutations |

### 21.4 Standard states

| State | Pattern |
| --- | --- |
| Loading | Skeletons matching the final layout; spinner only inside buttons |
| Empty | One sentence + one primary action, phrased generically ("No services yet — add your first service") |
| Error | Localized message, "Try again", details (`code`, `requestId`); form errors next to fields |
| Success | Toast for routine actions; full-panel success for visit confirmation and redemption |
| Offline (business app) | Banner; mutations disabled |
| Tenant status | `past_due` amber "Pay now"; `suspended` red, writes hidden; `cancelled` read-only with export |
| Feature not in plan | Inline `UpgradePrompt` (owner) or "Ask the owner" (others) |

## 22. Business application screens (`app.DOMAIN`)

Each screen lists its purpose, route, permission, layout, components, actions with their APIs, states, and responsive behaviour. All screens are identical for every category; differences come only from data (§20). Example data in wireframes is illustrative and drawn from several categories.

### B-00 App shell

- **Layout:**
  - Sidebar or bottom bar.
  - Header with business logo, name and category icon.
  - Location selector (members with more than one location; persisted per device).
  - User menu (profile, language, sign out); status banner slot.
- **Tenant switcher:** for users with several memberships, possibly in different categories. Switching clears the cache.
- **APIs:** `GET /auth/me`, `GET /t/{slug}`.
- **States:** boot skeleton; `401` → sign-in; no memberships → "Create your business" or "Ask the owner for an invitation".

### B-01 Authentication

- **Screens:** Sign in · Register · Verify email · Forgot/Reset password · Accept invitation · MFA challenge · MFA setup.
- **Layout:** centered card (max 420 px) with a language switch.
- **APIs:** `/auth/*`, `/invitations/accept`.
- **States:**
  - `INVALID_CREDENTIALS`; `ACCOUNT_LOCKED` (with unlock time); `EMAIL_NOT_VERIFIED` (with resend); Turnstile after 3 failures.
  - Accept invitation shows business name, category icon and role; `EMAIL_MISMATCH` → "Sign out and continue".

### B-02 Onboarding wizard [MS]

- **Route:** `/onboarding/*`.
- **Permission:** owner of a `pending` tenant.
- **Layout:** stepper; card preview pane at ≥ 1024 px ("Preview" button on phones).

| Step | Content | API |
| --- | --- | --- |
| 1 Category | Grid of category cards (icon + localized name + one-line description) and "Other"; search box when > 12 categories | `GET /categories` |
| 2 Business | Name, slug (availability check), phone, city, language | `POST /onboarding/tenants` |
| 3 Details | Address, contact email, website, logo upload, colours (locked with upgrade hint if not entitled), opening hours (optional) | `PATCH /t/{slug}`, uploads |
| 4 Services | Template checklist with inline-editable name, price type, price, optional duration; attribute fields if the category defines them; "Add your own" | `GET /categories/{code}/templates`, `POST /onboarding/services` |
| 5 Plan | Plan cards; "Start free trial" | `GET /plans`, `POST …/start-trial` |
| 6 Loyalty | Template cards (e.g. "Stamp card · 8 washes → free Exterior wash", "Spend & save · 1 point per TND → 20 TND off at 200") + "Start from scratch"; then the adaptive rules form (B-12) | `GET /loyalty/templates`, `POST /loyalty/program/preview`, `PUT /loyalty/program` |
| 7 Team | Invite app users and/or add roster members; "Skip — I work alone" | `POST /invitations`, `POST /staff-members` |
| 8 Activate | Summary (category, services count, program summary, reward text) + "Activate" | `POST …/activate-program` |

- **States:** resume at `onboarding_step`; `SLUG_TAKEN` inline; `EARNING_MODEL_NOT_IN_PLAN` marks templates "Available on Pro"; success → scanner with a first-customer prompt.

### B-03 Dashboard

- **Route:** `/t/:slug`.
- **Permission:** `analytics:read`. Staff-role users land on the scanner.

```text
┌ Today ─────────┬ This month ────┬ Customers ─────┬ Rewards ───────────┐
│ Visits  23     │ Visits  412    │ Total 1,240    │ Available  38      │
│ ▲ 4 vs last wk │ Points  3,980  │ New (30d) 61   │ Redeemed (30d) 22  │
└────────────────┴────────────────┴────────────────┴────────────────────┘
┌ Visits, last 30 days (bars; location filter) ─────────────────────────┐
└───────────────────────────────────────────────────────────────────────┘
┌ Recent activity ─────────────────────┐┌ Needs attention ──────────────────┐
│ 10:02 Sami K. · Full wash (SUV)      ││ 5 rewards expire within 7 days    │
│ 09:51 Reward redeemed · Lina M.      ││ 2 visits voided today             │
│ 09:40 Nour A. · 145.500 TND · +145 pts││ 14 customers inactive > 45 days  │
└──────────────────────────────────────┘└───────────────────────────────────┘
Advanced (plan): retention 90d · spend · staff activity
```

- **APIs:** `analytics/overview`, `analytics/visits`, `audit`, `rewards?expiringWithinDays=7`.
- **States:** tile skeletons; new business → "Register your first customer" + "Open scanner"; per-tile errors.
- **Responsive:** phone shows 2×2 tiles, a 7-day sparkline and the activity list.
- **Labels:** "Points" tiles use the program's plural unit label ("Washes", "Points").

### B-04 Scanner

- **Route:** `/t/:slug/scan`.
- **Permission:** `qr:resolve`.

```text
┌──────────────────────────────┐
│ ▣ Location: Main ▾   ⚡ torch │
│ ┌──────────────────────────┐ │
│ │      camera viewport      │ │
│ └──────────────────────────┘ │
│  Point at the customer's QR  │
│ [ 🔍 Search name / phone / code ] │
└──────────────────────────────┘
          ↓ success → B-08 sheet
```

- **Behaviour (as V2):** BarcodeDetector with zxing fallback, torch toggle, haptic feedback, the same code debounced for 3 seconds.
- **Errors:** `QR_MALFORMED` (with a specific hint when a card-link QR is scanned); `QR_NOT_FOUND` → "search instead"; camera denied → manual search.

### B-05 Customer list and search

- **Route:** `/t/:slug/customers`.
- **Permission:** `customers:read`.
- **Layout:** search (phone digits, member code or name), filter chips (active, has reward, inactive > N days, deactivated). The table shows name, masked phone, member code, `ProgressDisplay` with the unit label, rewards and last visit; phones get a card list.
- **Actions:** open profile; "Register customer"; export (owner).
- **Empty states:** no customers → register CTA; no match → "Register a new customer with this phone?"

### B-06 Customer registration

- **Shown as:** sheet from the scanner or list.
- **Permission:** `customers:create`.
- **Fields:** first name*, last name, phone* (or "no phone" [DEC-21]), email, home location, language, consent (unticked; channels).
- **Action:** `POST /customers` (IK).
- **Success:** full-panel handoff QR ("Ask the customer to scan this with their phone camera"), auto-hidden after 2 minutes → "Record a visit now?" → B-08.
- **Errors:** `PHONE_EXISTS` → "Open profile / Reactivate"; `PLAN_LIMIT_REACHED` → upgrade prompt.

### B-07 Customer profile

- **Route:** `/t/:slug/customers/:id`.
- **Permission:** `customers:read`; actions per permission.

```text
┌ Lina Mansour · Member K7Q2M9XA · Active ─────────────── [Record visit] [⋯] ┐
│ +216 •• ••• 123 · Home: Main · Since 12 Jan 2027 · Language: Français       │
├ Progress ──────────────────────────┬ Rewards ─────────────────────────────────┤
│ ███████████░░░░  140 / 200 points  │ 20.000 TND off · until 14 Apr  [Redeem] │
│ Rules v3 · Spend & save            │ 20.000 TND off · redeemed 2 Feb (Youssef)│
├ Tabs: Visits | Rewards | Cycles | Ledger | Wallet | Consent | Audit ─────────┤
│ 03 Mar 10:02 Facial, Hammam · 145.500 TND · +145 · Main · by Amel  [Void]    │
│ 24 Feb 16:40 Massage 60 min · 90.000 TND · +90 (voided: wrong customer)       │
└──────────────────────────────────────────────────────────────────────────────┘
⋯ Edit · Rotate QR / card link · Adjust points · Resync wallet · Deactivate · Anonymize
```

- **Actions:**
  - Record visit (B-08), Redeem (B-10), Void (B-09).
  - Rotate → reason dialog → new handoff QR.
  - Adjust points: ± stepper, kind, reason (≥ 10 characters), preview "140 → 150 / 200", re-auth above threshold.
  - Deactivate; Anonymize (type the first name + re-auth).
- **States:** deactivated → grey header with Reactivate only; anonymized → read-only.
- **Responsive:** phone puts progress and rewards first and the tabs in a segmented control.

### B-08 Visit confirmation (adaptive) [MS]

- **Shown as:** bottom sheet or side panel after scan or selection.
- **Permission:** `visits:create`.

```text
Per visit / per service                    Per amount
┌────────────────────────────────────┐    ┌────────────────────────────────────┐
│ Sami Kefi            K7Q2M9XA       │    │ Lina Mansour         P3X8N2QA       │
│ ●●●●●○○○  5 of 8 washes             │    │ ███████░░░  140 / 200 points        │
│ 🎁 1 reward: Free Exterior wash [Redeem]│ │ Services: [✓ Facial] [ Hammam ] [+]│
│ Services: [✓ Full wash (SUV)] [+]   │    │ Eligible amount (TND) [ 145.500 ]   │
│ Performed by: [ Amel ▾ ] (if roster)│    │   prefilled from prices · editable  │
│ This visit: +1 wash → 6 of 8        │    │ This visit: +145 points → unlocks 1 │
│ [        Confirm visit        ]      │    │ reward (20.000 TND off)             │
└────────────────────────────────────┘    │ [        Confirm visit        ]      │
                                           └────────────────────────────────────┘
```

- **Behaviour:**
  - The Idempotency-Key is created when the sheet opens.
  - Services default to `settings.visitForm.defaultServiceIds`, or the member's last used services. Quantity steppers appear only for `per_service`. Non-eligible services show "no points".
  - `POST /visits/quote` updates the "This visit" line (debounced 300 ms). The amount uses `MoneyInput` with millimes, and a cap notice appears when the cap applies.
- **Cooldown:** staff see the remaining time and a disabled button; owners and managers see "Override" (reason).
- **Action:** `POST /visits`.
- **Success:** a full panel shows points earned and new progress. Each reward issued is listed ("🎉 Reward unlocked: 20.000 TND off"), with "Redeem now" and "Later". The sheet auto-returns to the scanner after 4 seconds.
- **Errors:** `AMOUNT_REQUIRED` (field focus); `LOYALTY_COOLDOWN_ACTIVE`; `CUSTOMER_INACTIVE`; `BRANCH_NOT_ALLOWED`; `STAFF_MEMBER_INVALID`; `TENANT_STATUS_BLOCKED`; `TRANSIENT_CONFLICT` (auto-retry with the same key).

### B-09 Visit history and void

- **Route:** `/t/:slug/visits`.
- **Permission:** `visits:read`; void per §6.
- **Filters:** date, location, app member, roster staff member, status, void effect.
- **Columns:** time, customer, services (× qty), amount (if any), points, performer, location, status.
- **Void dialog:**
  1. `GET /void-preview` shows the case result ("Progress 140 → 0 / 200; 2 rewards will be replaced"). For case C, a write-off explanation and an "I understand" checkbox (`acknowledgeSettled`).
  2. Reason.
  3. `POST /void` (IK).

### B-10 Reward redemption

- **Shown as:** dialog.
- **Permission:** `rewards:redeem`.
- **Content:** reward text by type (e.g. "Free service: Gel polish", "20% off — apply at checkout"), customer, expiry, location, optional "Value given (TND)" and note.
- **Action:** `POST /redeem` (IK).
- **Success:** full panel "Reward redeemed — apply {reward text} at checkout".
- **Errors:** `REWARD_EXPIRED` (state updated); `REWARD_NOT_AVAILABLE`; `CUSTOMER_INACTIVE`.

### B-11 Rewards

- **Route:** `/t/:slug/rewards`.
- **Layout:** tabs Available · Redeemed · Expired · Cancelled; filters for expiring soon and reward type. Columns: customer, reward text, issued, expires/redeemed, value given, staff, location.
- **Actions:** Redeem; Cancel (reason).

### B-12 Loyalty program settings [MS]

- **Route:** `/t/:slug/loyalty`.
- **Permission:** `loyalty:read`; edit `loyalty:manage`.
- **Layout:**
  1. Current program summary card with the reward text and "Change rules".
  2. **Rules form** (`ProgramRulesForm`):
     - Earning model picker with three cards ("Per visit — stamp card", "Per service — points per service", "Per amount spent"). Models the plan doesn't include are locked.
     - Model fields: per visit → points per visit; per service → a points column in the eligible-services table; per amount → amount unit + points per unit + cap.
     - Threshold; unit labels (pre-filled; editable singular/plural).
     - Eligible services (table, "all services" switch).
     - Reward type picker (free service → service select; percent; amount; custom) with name and description.
     - Validity (never / N days); cooldown presets.
  3. Live **preview panel** (`/loyalty/program/preview`): a sample visit, "points per typical visit", "visits to reward", the card preview.
  4. Version history.
  5. Status switch (active/paused, confirm).
- **Save dialog:** "These rules apply to progress started from now on. {n} customers keep their current rules until they reach their next reward."
- **Template shortcut:** "Use a {category} template".
- **Errors:** inline (`NO_ELIGIBLE_SERVICES`, `REWARD_SERVICE_INVALID`, `EARNING_MODEL_NOT_IN_PLAN`).

### B-13 Locations

- **Route:** `/t/:slug/settings/locations`.
- **Permission:** `branches:manage`.
- **Fields:** name, address, phone, map pin (→ coordinates for pass relevance), opening hours (optional), status.
- **Errors:** `PLAN_LIMIT_REACHED`, `NAME_TAKEN`.

### B-14 Services [MS]

- **Route:** `/t/:slug/services`.
- **Permission:** `catalog:read`; edit `services:manage`.
- **Layout:** sortable list with name, price (by type: "25.000", "from 40.000", "on quote", "free"), duration (column hidden if no service has one), assigned staff chips (hidden without a roster), attribute badges (e.g. "SUV"), "eligible" and "reward service" badges, status.
- **Editor sheet:** name, description, price type + price, duration (optional), assigned staff (optional), category attribute fields (`AttributeFields`), status.
- **"Add from suggestions":** opens the category template list.
- **Errors:** `NAME_TAKEN`, `ATTRIBUTE_INVALID`, `SERVICE_IN_ACTIVE_REWARD` (archive blocked, with a link to B-12), `PLAN_LIMIT_REACHED`.
- **Empty state:** "Add your first service" + suggestions.

### B-15 Team [MS]

- **Route:** `/t/:slug/team`.
- **Permission:** `staff:read`; actions `staff:manage` / `staff:roles`.
- **Tabs:**
  - **App users:** members table (name, email, role, locations, status, last active), pending invitations, actions (invite with "also add to staff roster" checkbox, resend/revoke, role, locations, extra permissions, suspend, remove).
  - **Staff roster:** people who perform services (name, title, linked account, assigned services, status). Add a person without login; link or unlink an account; deactivate.
- **Activity drawer** (advanced analytics): visits, redemptions and voids per person.
- **Errors:** `LAST_OWNER`, `PLAN_LIMIT_REACHED (seats)`, `ALREADY_MEMBER`, `MEMBERSHIP_ALREADY_LINKED`.
- **Empty roster:** "You don't need a roster if you work alone. Add people to record who performed each service."

### B-16 Subscription and invoices

- As V2: plan card, usage bars (customers, seats, locations, services), allowed earning models, pay / change plan / cancel / resume, invoices and payments tables.
- The return page polls and never trusts the redirect. Banners for `past_due`; dialog for `DOWNGRADE_EXCEEDS_USAGE`, including "your program uses per-amount earning".

### B-17 Business settings

- **Route:** `/t/:slug/settings`.
- **Permission:** `tenant:update` (category: `tenant:category`).
- **Sections:**
  - Profile (name, legal name, tax identifier, contact, website, address).
  - **Business category:** current category, then "Change category" → dialog with the effect summary and the hidden-attributes count, re-auth.
  - Branding (logo, colours with contrast check; card and pass preview).
  - Customer card (show phone, address, opening hours; self sign-up toggle with printable "Join" poster QR).
  - Visit form (require performer; amount entry; default services).
  - Notifications (entitlement-gated).
  - Staff rules (void window).
- **Save:** `PATCH /t/{slug}` per section.

### B-18 Audit history

- **Route:** `/t/:slug/audit`.
- **Permission:** `audit:read`.
- **Layout:** filters (action group, actor, date, target) and a plain-language timeline with expandable diffs.

## 23. Customer application (`card.DOMAIN`)

The card is identical for every category. Business identity, unit labels and reward text come from the API. There are no industry visuals.

### 23.1 Screens

**C-01 Loyalty card (home)**

- **Route:** `/c/:token`.

```text
┌────────────────────────────┐
│ [logo] Atlas Car Care   🚗 │  ← business logo/colours (if entitled) + category icon
│ Hi Sami                     │
│ ┌────────────────────────┐ │
│ │        ▓▓ QR ▓▓         │ │  ← tap → C-02 full screen
│ └────────────────────────┘ │
│ Member K7Q2M9XA             │
│ ●●●●●○○○  5 of 8 washes     │  ← ProgressDisplay: dots (≤ 20) or bar + "140 / 200 points"
│ 3 more washes to: Free Exterior wash │
│ 🎁 1 reward available — Free Exterior wash · until 14 Apr │
│ [ Add to Apple Wallet ]     │  ← platform + entitlement + health
│ Rewards · History · Info    │
│ Updated 10:02 · ⚙ Remove from this device │
└────────────────────────────┘
```

- **Progress text by model:**
  - per visit and per service: "{remaining} more {unitPlural} to: {reward}";
  - per amount: "{remaining} more {unitPlural} to: {reward} · you earn {points per unit} {unit} per {amount unit}".
- **API:** `GET /public/card`.
- **States (kept from V2):** cached card first with "Refreshing…"; offline badge; `CARD_LINK_REPLACED`, `CARD_INACTIVE`, `PROGRAM_ENDED` (each with an explanation and a cache purge); `CARD_NOT_FOUND`.

**C-02 QR full screen**

- Maximum size on a white background, member code below, brightness hint, offline badge when stale.

**C-03 Rewards**

- **Route:** `/c/:token/rewards`.
- Available rewards (typed text, expiry) with "Show your QR at the counter to redeem".
- History of redeemed, expired and cancelled rewards (generic wording).

**C-04 Activity history**

- **Route:** `/c/:token/history`.
- Date, location, services, and points earned (with amount when the program is per amount).
- Voided visits are hidden; manual adjustments appear as "Adjustment by {business}".
- Empty state: "No activity yet".

**C-05 Business information**

- **Route:** `/c/:token/info`.
- Name, category, address with a map link, phone (if enabled), opening hours (if enabled).
- Program rules in plain words, generated from the version, e.g.:
  - "Earn 1 wash per visit. 8 washes = Free Exterior wash. Rewards valid 60 days."
  - "Earn 1 point per 1.000 TND. 200 points = 20.000 TND off."

**C-06 Wallet buttons (component)**

- Official badges. Apple uses a ticket, then navigation to the download; Google uses the save URL.
- Hidden when unavailable. `WALLET_UNAVAILABLE` → "Your card here still works".

**C-07 Consent**

- Toggles per channel the business uses. Saving calls `PUT /public/card/consent`; the current state is shown with its date.

**C-08 Self-registration**

- **Route:** `/j/:tenantSlug`.
- Business header with logo and category icon; first name, phone, consent, Turnstile.
- `201` → open the card and show home-screen guidance. `202` → neutral message. Disabled → "This business doesn't offer online sign-up".

**C-09 Lost card**

- **Route:** `/help/lost-card`.
- v1: "Visit {business} — staff can send you a new card link in seconds. Your progress is safe."
- v2: OTP [DEC-09].

**C-10 Device card list**

- **Route:** `/`.
- Cards saved on this device (business name, logo, category icon) with Open and Remove. This is useful for customers of several businesses.
- Empty: "Open your card from the link the business gave you."

**C-11 Install prompt**

- After the second visit to a card: iOS instructions or the Android install button.

### 23.2 Manifest and home-screen behaviour

- One static `manifest.webmanifest` (name "{PRODUCT}") **without `start_url`**, so each card installs with its own URL.
- iOS: the card page sets `apple-touch-icon` and `apple-mobile-web-app-title` to the business's logo and name.
- Per-business Android icons are [FUTURE].

### 23.3 Offline card and cache rules (kept from V2)

| Topic | Rule |
| --- | --- |
| What is cached | App shell; last successful `GET /public/card` response per card (Cache Storage, key `sha256(cardToken)`); device card list (display data) |
| Not cached | Activity history, reward history, wallet tickets, consent, any `/t/*` data |
| Freshness | Network-first (4-second timeout); cached data labelled "Offline · last updated {time}" |
| Validity | Displayable 7 days; days 8–30 shown with the QR **hidden**; deleted after 30 days [DEC-17] |
| QR protection | Revocation is enforced at the counter (`qr/resolve` is online-only), so a stale cached QR cannot earn or redeem anything |
| Revoked credentials | `410` responses purge the cache entry and list item |
| Reconnect | Refresh on `online` and focus; a changed QR replaces the cached one |
| Shared device | "Remove from this device" deletes cache and list entries; no phone, last name or history offline |
| Lost device | The business rotates the card link; the old copy dies at its next online load |
| Tenant isolation | Entries per card token; no cross-business aggregation |

### 23.4 Customer app performance

- Initial JS ≤ 90 KB gzip.
- LCP < 1.5 s on a mid-range Android over 4G.
- One API call per card.
- System fonts; client-side SVG QR.

## 24. Super Admin application (`admin.DOMAIN`)

All screens require a platform session with TOTP. Destructive actions require TOTP re-authentication and a reason. Every tenant-data view prompts for an access reason (`X-Access-Reason`).

| ID | Screen | Purpose and layout | Main actions → API | Permission | States |
| --- | --- | --- | --- | --- | --- |
| A-01 | Sign in + MFA | Email/password, then TOTP | `/platform/auth/*` | — | Lockout, invalid code |
| A-02 | Platform dashboard | Tenants by status **and by category**, paid tenants, MRR, new subscriptions, cancellations, churn, failed payments, MRR trend, wallet health, trials ending | `GET /overview` | `platform:analytics` (+ revenue) | Revenue hidden for support |
| A-03 | Tenants list | Search (name, slug, owner email, phone); filters: status, plan, **category**, earning model, trial ending | `GET /tenants` | `platform:tenants:read` | Empty search |
| A-04 | Tenant detail | Header (category icon, status, actions); tabs: Overview (owners, usage, onboarding step), Loyalty (program summary, versions, anomaly flags), Subscription, Invoices & payments, Capabilities (effective + overrides), Status history, Wallet health, Data (reason-gated, masked), Audit | `GET /tenants/{id}`, data endpoints, `POST /tenants/{id}/status`, `PUT /tenants/{id}/capabilities/{c}` | read / `tenant_data:read` / `tenants:status` / `categories` | `INVALID_TRANSITION` |
| A-05 | Subscription management | Plan, trial end, overrides with expiry | `PATCH /subscriptions/{id}` | `platform:billing` | Registry validation |
| A-06 | Plans and entitlements | Prices (TND, millimes), trial days, entitlements grid incl. `earning_models`, `seats_limit`, `services_limit` | `/plans*` | `platform:plans` (+ TOTP for prices) | Price-change confirm |
| A-07 | Payments | Pending, failed, needs review, succeeded, refunds; manual payment form; refund wizard | `/payments*`, `/payment-events*` | `platform:billing` | Duplicate reference |
| A-08 | Invoices and credit notes | List, PDF, void, credit note | `/invoices*`, `/credit-notes` | `platform:billing` | Voided keep number |
| A-09 | Platform users | Users, roles, invite, revoke, MFA reset | `/users*` | `platform:users` | Account separation |
| A-10 | Support actions | Guided actions with an identity checklist | `/support/*` | `platform:support_actions` | Audited |
| A-11 | Audit logs | Filters (actor, tenant, category, action, date) | `GET /audit` | `platform:audit` | Scoped |
| A-12 | Wallet health | Provider availability, certificate expiry, issuer status, sync metrics, dead letters with retry | `/wallet-health`, `/jobs/*` | `platform:wallet_health` | Degraded banner |
| A-13 | Platform configuration | Grace/retention durations, trial default, wallet flags, tax rules ([EXT-05] confirmation field), maintenance banner | `/config` | `platform:config` (+ TOTP) | Per-key validation |
| A-14 | Approvals | Two-person approvals (purge) | `/approvals*`, `POST /tenants/{id}/purge` | `platform:approvals` / `purge` | Self-approval blocked |
| A-15 | **Business categories [MS]** | Category list (icon, localized names, status, tenant count). Editor tabs: General (code — immutable after creation — names fr/ar/en, description, icon picker, unit labels, status), Service templates (sortable list), Loyalty templates (same adaptive rules form as B-12 + default flag), Attributes (typed definitions, enum options, retire), Capabilities (default flags; future modules shown as "not available yet"). Preview: "what a new business sees" | `/categories*` | `platform:categories` (+ TOTP to retire) | Retire warning shows tenant count; template validation errors inline |
| A-16 | **Loyalty monitor [MS]** | Distribution of programs by category, earning model and reward type; tenants with draft or paused programs; median days to first reward per category; anomaly list (high override rates, large adjustments, many write-offs) with links to A-04 | `GET /loyalty-monitor` | `platform:analytics` | Empty → "No anomalies" |

**Responsive:** desktop-first; tablet read-only.

## 25. Security threat model

L = likelihood and I = impact before mitigation (H/M/L). Every high-impact threat has at least two independent controls and an automated test (§26).

| Threat | L / I | Controls | Automated verification |
| --- | --- | --- | --- |
| Cross-tenant data leakage | M / H | Membership-derived context; explicit filters; forced fail-closed RLS; composite FKs; per-request membership check | RLS suite, cross-tenant route matrix, pool-reuse test (§26.4) |
| Broken object-level authorization | H / H | Every `{id}` is resolved inside the tenant transaction; `404` for foreign ids; UUIDs | Generated route × foreign-id matrix |
| Privilege escalation inside a tenant | M / H | Permission registry, resource rules (branch, own-visit window, manager → staff members only), last-owner lock, re-auth | Generated RBAC matrix |
| Platform credential misuse | L / H | Separate `admin-api` service holds the only `lp_platform` credentials; MFA; reason header; per-call audit; no loyalty writes by grant; two-person purge | Platform route tests; grant catalog test; approval tests |
| Card-to-staff privilege bleed | M / H | Host-only cookies; public router without session middleware; `credentials: 'omit'`; card bearer token only in a header | Test: a request to `/public/*` carrying a staff cookie is treated as anonymous; the card app sends no cookies (Playwright) |
| CSRF (including from a compromised sibling subdomain) | M / M | SameSite=Strict + CSRF token + exact `Origin` allow-list per surface | Missing or wrong token or Origin → `403` |
| Session hijacking | L / H | 256-bit opaque ids, hashed at rest, `__Host-` cookies, rotation, idle and absolute expiry, HSTS | Cookie attribute assertions; rotation test |
| Password attacks | H / M | Argon2id; breached-list check; lockout; rate limits; Turnstile; uniform errors | Lockout and rate-limit tests |
| QR token theft or replay | M / M | QR only identifies; staff confirmation; cooldown; idempotency; rotation; online-only resolution | Revoked/foreign QR → `404`; replay → one visit |
| Credential confusion (card ↔ QR) | L / M | Distinct prefixes, format validation, domain-separated hashes, kind filter | QR to card endpoint → `422`; card token to resolve → `422` |
| Duplicate visits | H / M | Customer mutex, cooldown, idempotency, one earn entry per visit and cycle, commit-time visit total check | 20-way concurrency test |
| Duplicate redemption | M / H | Conditional update + mutex + terminal-state trigger | 20-way concurrency test |
| Loyalty tampering (direct progress edit) | L / H | No API; ledger immutability; deferred balance trigger; reconciliation | `UPDATE earned_points` without ledger fails at commit |
| SQL injection | L / H | Kysely parameters; `sql.raw` banned outside migrations | Lint; fuzzing of search and filter params |
| XSS | M / H | React escaping; no `dangerouslySetInnerHTML`; strict CSP; tenant branding limited to validated colours and re-encoded images | CSP header tests; branding validator tests |
| Payment webhook spoofing or replay | M / H | Durable raw store with dedupe; signature (if offered) **and** server-side status fetch; amount/currency match; idempotent activation | Forged webhook never activates; replay processed once; mismatch → `needs_review` |
| Wallet signing key compromise | L / H | Secrets only in `api`/`worker`; restricted dashboard access; no logs; rotation runbook | gitleaks; bundle scan for key material |
| Google service-account compromise | L / M | Wallet-issuer-only role; 90-day rotation; unusual-volume alert | gitleaks |
| Unauthorized staff access after removal | M / M | Per-request membership check; immediate `404` after removal | Removed member's next request → `404 TENANT_NOT_FOUND` |
| Data loss | L / H | Managed backups + PITR (production, [DEC-14]); daily encrypted logical dump offsite; no hard deletes | Monthly automated restore test (§26.11) |
| Backup restoration failure | M / H | Scheduled restore into a scratch database with integrity checks | Restore job pass/fail alert |
| Supply chain | M / H | Lockfile, Renovate, `npm audit` gate, pinned Actions by SHA, minimal dependencies | CI gates |
| Enumeration and spam via public endpoints | H / L | Neutral responses, Turnstile, rate limits | Enumeration tests |
| Personal data over-collection or retention | M / M | Minimal fields, retention jobs, anonymization, consent log; legal review [EXT-06] | Retention job tests |

**Baseline controls:**

- `helmet`; TLS everywhere.
- Zod-validated environment at boot.
- PII-redacting logs: tokens, cookies, `Authorization`, phones and emails.
- Request size limits: 100 KB JSON, 1 MB uploads.
- Images re-encoded server-side.
- Encrypted TOTP secrets.
- An external penetration test before paid launch (Phase 13).

**Privacy roles:**

- The business is the data controller for its customers; {PRODUCT} is the processor.
- A tenant DPA template is required.
- INPDP declaration and authorization requirements must be confirmed by a Tunisian lawyer [EXT-06]. GDPR alignment applies if EU residents are served.

---

## 26. Testing strategy

### 26.1 Environment

- **Database:** a real PostgreSQL 17 through Testcontainers (locally) and a GitHub Actions service container.
  - `db/roles.sql` and all migrations are applied.
  - Application code under test connects as `lp_app` (and `lp_platform` for admin-api tests), never as owner.
- **Tools:** Vitest (unit and integration), Supertest (HTTP), fast-check (properties), Playwright (E2E and PWA), k6 (load).
- **Clock:** a controllable test clock is injected (§3.5), so time-based rules are tested deterministically.
- **Factories:** `createTenant({plan, program})` returns owner, manager and staff member sessions, a branch, services and an active program. Each test uses its own tenant, so tests run in parallel safely.
- **External fakes:**
  - APNs: a local HTTP/2 server.
  - Google Wallet: a recorded HTTP fake.
  - Payment gateway: an in-memory fake implementing `PaymentProvider`.
  - Email: a capture adapter.
  - Staging uses the real sandboxes.

### 26.2 Unit tests

| Area | Required cases (assert exact outputs) |
| --- | --- |
| `pointsForVisit` — `per_visit` | Program paused → 0; no eligible line → 0; `allServicesEligible` → `pointsPerVisit`; quantity is ignored |
| `pointsForVisit` — `per_service` | Sum of `points × quantity` over eligible lines; non-eligible lines contribute 0; cap applied and `capped = true` |
| `pointsForVisit` — `per_amount` | `floor(eligible ÷ unit) × perUnit` with boundary amounts (unit − 1, unit, unit + 1 millime); missing amount → `AMOUNT_REQUIRED`; 0 eligible lines → 0; cap applied |
| `allocatePoints` | Exact completion; overflow into the next cycle; overflow completing **several** cycles in one visit (bounded by cap); version change between cycles with a different `required`; never negative |
| `rewardFor` + `formatReward` | Each reward type → snapshot fields; validity null / N days; localized text in fr/ar/en; currency formatting in millimes |
| `classifyVoid` | NC, A (visit only in active cycle), B (visit split across a completed and the active cycle), C (any settled cycle from the earliest touched cycle onward); staff-cancelled reward counts as settled |
| `replayTail` | Determinism; per-visit facts with multi-cycle points; version sequence honoured; fallback version; expired-at-issue rewards; exactly one active cycle at the end |
| Program rules validation | Every model × reward-type combination: required fields present, irrelevant fields rejected, `maxPointsPerVisit ≤ required × 10`, reward service must be active and belong to the tenant |
| Category templates | Template → `ProgramRulesInput` mapping produces valid rules for every seeded category; service templates → valid services |
| Service attributes | Type checks per data type; enum values; required attributes; attributes of a non-current category rejected on write |
| Cooldown | Boundary at exactly `min_minutes`; 0 disables; override permission |
| Money, tokens, entitlements, permissions, settings | As V2: rounding, VAT, proration, token formats and domain separation, entitlement merge (incl. `earning_models`), role bundles, settings schema |

### 26.3 Loyalty property-based tests (model-based)

- **Generator:** each run first draws a random **program configuration** (earning model, points per visit or service or amount unit, required 1–500, cap, reward type, validity, cooldown) and 1–8 services with random eligibility and points. It then draws command sequences of length 1–200 over 1–3 customers:
  - `visit(lines, eligibleAmount, advanceMinutes)`, `void(randomVisit, acknowledgeSettled?)`;
  - `redeem`, `cancel`, `adjust(±n, kind)`;
  - `changeRules(random new configuration, possibly another earning model)`, `pause/activate`;
  - `advanceTime(days)` followed by `runExpiryJob`.
- **Against the pure model:** after every step, assert invariants I1–I12 (§11.5) and replay determinism. 300 runs per PR, 10,000 nightly.
- **Against the real services and database:** the same command sequences, 50 runs per PR and 1,000 nightly. After each step, assert:
  - SQL invariants;
  - equality of database and model state;
  - unchanged settled cycles;
  - Σ earn entries per visit = `visits.points`.
- Shrinking is enabled. Failing seeds are stored as regression fixtures, tagged with their earning model.

### 26.4 PostgreSQL RLS and cross-tenant tests (merge-blocking)

1. **Catalog:** every table with `tenant_id` has RLS enabled and forced, plus a `tenant_isolation` policy; `tenants` has `tenant_self`; no tenant table grants `DELETE` to `lp_app` except `membership_branches` and `wallet_registrations`; `lp_platform` has no write grant on loyalty tables; `lp_app` has no grant on `audit_logs` partitions.
2. **No context:** for every RLS table, as `lp_app`: `select count(*)` = 0, and an insert raises.
3. **Cross context:** seed tenants A and B. With A's context, selects and updates of B's rows by id affect 0 rows; inserts with B's `tenant_id` fail.
4. **Pool reuse:** one physical connection runs a tenant A transaction and then a tenant B transaction. B sees no A rows, and after commit a query with no context returns 0 rows.
5. **Composite FK:** with A's context, insert a visit referencing B's customer id → `foreign_key_violation`.
6. **Resolvers:** `PUBLIC` cannot execute; `proconfig` contains the `search_path`; outputs match their documented columns; `apple_serials_for_device` returns serials across tenants only for that device.
7. **Route matrix (generated from the route registry):** for every tenant route with an `{id}`, call it as A's owner with B's ids → `404`. Assert database row counts and `updated_at` values for B are unchanged.
8. **Worker:** a job with tenant A's payload cannot read or write B's rows, even when a handler bug passes B's id (asserted through an injected faulty handler).

### 26.5 RBAC permission matrix

- Generated from `permissions.ts`: for every role, extra-permission combination and permission-protected route, assert allowed → not `403`, denied → `403 FORBIDDEN`, with no database change on denial.
- Resource rules: staff member outside branch → `403 BRANCH_NOT_ALLOWED`; staff member voiding another member's visit or after the window → `403`; manager inviting a manager → `403`; last owner → `409 LAST_OWNER`.
- Platform matrix: support cannot see revenue, billing admin cannot read tenant data, and no platform role can create a visit (`403`, plus a database grant test).

### 26.6 Concurrency tests (N parallel connections released by a barrier)

| Scenario | Assertion (database state, not just status codes) |
| --- | --- |
| 20 × same visit request, same key | Exactly 1 `visits` row; earn entries sum to `visits.points`; 20 identical responses |
| 20 × visit, different keys, cooldown 240 | 1 point-earning visit; 19 × `409 LOYALTY_COOLDOWN_ACTIVE` |
| 20 × visit, cooldown 0, per-visit program, customer at 9/10 | 20 point-earning visits; exactly 2 completed cycles; exactly 2 rewards; balances hold |
| 10 × per-amount visit, each crossing a threshold, cooldown 0 | Rewards = floor(total points ÷ required) for that customer; no cycle over-filled; every visit's earn entries sum to its points |
| 20 × redeem the same reward | 1 `redeemed`; 19 × `409`; `redeemed_at` set once |
| Void of visit X ∥ void of visit Y (same customer, case B possible) | No deadlock (`40P01` count = 0); invariants hold; results equal some serial order |
| Visit ∥ void ∥ redeem ∥ adjust on one customer, repeated 500 times | Invariants hold; no deadlocks; no `500`s |
| Redeem ∥ expiry job on an expiring reward | Final state `redeemed` xor `expired`; never both audits |
| 2 × customer creation at `customers_limit − 1` | Exactly 1 created; 1 × `402` |
| 5 × invoice issuance concurrently | Numbers consecutive with no gaps or duplicates; one forced rollback in the middle leaves no gap |
| Wallet: two sync jobs for one pass + content change in between | Exactly one provider call at a time (lease); final `delivered_version = content_version`; delivered content equals the latest |

### 26.7 API contract tests

- In test mode, every response is validated against its Zod response schema from `packages/contracts`, and every error against the problem+json schema and the error-code registry. Unknown codes fail the test.
- Idempotency: a replay returns a byte-identical body and status; a different body with the same key → `422`.
- PassKit contract: status codes and bodies per §18.9; `If-Modified-Since` second truncation; `passesUpdatedSince` tags; `401` with a wrong token; cross-tenant serial with a valid token of another pass → `401`.

### 26.8 Wallet provider tests

| Test | Assertion |
| --- | --- |
| `.pkpass` build | ZIP contains `pass.json`, `manifest.json`, `signature`, `icon.png`; manifest SHA-1 hashes match; PKCS#7 signature verifies with the test certificate chain; `pass.json` passes the schema; barcode message = derived QR |
| APNs adapter (fake HTTP/2) | Topic header, empty body, `410` → registration deleted, `429` → retry scheduled |
| Google adapter (fake) | Insert → `409` → patch; `404` on patch → re-insert; JWT claims (`aud`, `typ`, `origins`) and RS256 signature verify |
| Update pipeline | Hash unchanged → no job; QR rotation → new barcode delivered; deactivation → voided / `INACTIVE`; branding change → all passes synced in batches; stale job → `skipped_stale` |
| Health | Expired test certificate → buttons hidden (`wallet.apple = false` in card response) and download → `503 WALLET_UNAVAILABLE` |

### 26.9 Payment webhook and billing tests

- Forged webhook (bad signature, or the status fetch says `pending`) → no activation; event `rejected` or still pending.
- Duplicate webhook → one `payment_events` row, one activation.
- Amount mismatch → `needs_review`; tenant status unchanged.
- Unknown reference → `unmatched` + alert.
- Lost webhook → the reconciliation cron activates.
- Manual payment with a duplicate reference → rejected.
- Trial → `past_due` → `suspended` → manual payment → `active` with a controlled clock, asserting tenant and subscription statuses, invoice numbers and audit rows at each step.
- Refund creates a credit note in the `CN` series and updates payment and invoice amounts.
- Invoice immutability: updating an issued invoice's total fails.

### 26.10 PWA, Playwright E2E and performance

**PWA (Playwright with service worker):**

- Offline after one online load → card displays with the offline badge.
- Clock +8 days → QR hidden.
- Clock +31 days → entry gone.
- Server returns `410` → cache and list entry purged.
- "Remove from this device" purges.
- Network log: no card token in API URLs; no `Cookie` header on API requests.
- Progress renders dots for `required ≤ 20` and a bar otherwise, with the tenant's unit labels.

**E2E journeys, run for three seeded categories** (`barbershop` per visit, `spa_wellness` per amount, `car_wash_detailing` per visit with service attributes). Staging-like stack with fakes; on merge to `main` and nightly:

1. Owner registers → verifies email → chooses a category → accepts suggested services (edits one, adds one) → picks the suggested loyalty template and edits the threshold → starts trial → adds a roster staff member without login → invites a `staff` user → activates.
2. Staff user accepts invitation → registers a customer → handoff link opens the card in a second browser context. The card shows the business name, category icon and the configured unit label.
3. Staff user scans the QR (camera mocked) → records visits:
   - per-visit categories: services picked;
   - per-amount category: amount entered, quote shown before confirm.
   - The reward is unlocked, and its text matches the reward type. Redeem with an optional value; the card shows it redeemed.
4. Void a visit whose points span two cycles → recalculation visible; void in a settled cycle requires acknowledgement.
5. Owner switches the program from per visit to per service → the active cycle keeps the old rules; a new cycle uses the new rules after completion.
6. Wallet (fakes): Apple download returns a valid `.pkpass` with unit labels; Google save URL generated; a visit triggers syncs.
7. Billing: trial expires (clock) → banner → checkout via fake gateway → webhook → `active`. A `starter` plan cannot select `per_amount` (`EARNING_MODEL_NOT_IN_PLAN`).
8. Suspended tenant cannot record visits but can redeem.
9. Arabic locale run of journeys 1–3 with RTL screenshot comparison.
10. Platform admin creates a new category with templates and an enum attribute. A new business in that category sees the templates and the attribute field with **no code change**.

**Performance (k6, staging):**

- 1,000 tenants (mixed categories) × up to 5,000 customers seeded.
- 100 visits/s sustained for 15 minutes across all earning models: p95 `POST /visits` < 300 ms, error rate < 0.1%.
- 300 card loads/s: p95 < 200 ms.
- Analytics p95 < 500 ms on a 50,000-customer tenant.
- The wallet queue drains 10,000 updates in < 10 minutes with fakes.
- `EXPLAIN` checks for the top 20 queries.

### 26.11 Backup and restoration tests

- Monthly automated job: restore the latest logical dump **and** a PITR point (production provider) into a scratch database.
- Run migrations-status, row-count comparisons for key tables, invariant SQL I1–I4 on a sample, and RLS catalog checks.
- Report pass/fail to alerts.
- A manual restore drill with timing, before launch and quarterly. Targets: RPO ≤ 5 minutes with PITR (24 hours without), RTO ≤ 4 hours.

### 26.12 CI gates

| Gate | When | Blocks merge |
| --- | --- | --- |
| Lint (incl. boundaries, `sql.raw`, session `SET` bans), typecheck | Every PR | Yes |
| Unit + property (PR budget) | Every PR | Yes |
| Integration + RLS + RBAC + route matrix + concurrency (fast set) + contract | Every PR | Yes |
| Migrations apply from zero and from the previous release; catalog checks | Every PR | Yes |
| gitleaks, `npm audit` (high/critical), bundle secret scan | Every PR | Yes |
| E2E + PWA | Merge to `main`, nightly | Blocks release |
| Property (nightly budget), concurrency (long) | Nightly | Blocks release if failing |
| k6, restore test | Pre-release / monthly | Blocks launch |

---

## 27. Infrastructure and deployment

### 27.1 Environments

| Environment | Domains | Data | Providers |
| --- | --- | --- | --- |
| Local | `localhost` with a dev proxy that serves the app and API same-origin | Docker Compose Postgres | Fakes |
| Staging | `staging-app.DOMAIN`, `staging-admin.DOMAIN`, `staging-card.DOMAIN`, `staging-api.DOMAIN`, `staging-admin-api.DOMAIN` (subdomains of the real domain, §4.2) | Seeded | Apple dev certificate, Google demo mode, gateway sandbox |
| Production | `app.`, `admin.`, `card.`, `api.`, `admin-api.`, `assets.DOMAIN` | Real | Live (after approvals) |

### 27.2 Services

| Concern | Plan |
| --- | --- |
| Front-ends | Three Vercel projects (root dirs `apps/web`, `apps/admin`, `apps/card`). Only `VITE_API_URL`, `VITE_SENTRY_DSN`, `VITE_TURNSTILE_SITE_KEY` and `VITE_APP_ENV` are exposed. Security headers in `vercel.json` (§4.7). PR previews run against mocks or staging through a same-origin rewrite |
| Backend image | Multi-stage Docker, Node 22 slim, non-root, `tini`; one image for three services |
| `api` | `SURFACE=tenant`; health `/healthz` (process) and `/readyz` (DB + pg-boss); 2+ replicas |
| `admin-api` | `SURFACE=platform`; 1 replica; optional IP allow-list at Railway or Cloudflare |
| `worker` | `node dist/worker.js`; 2 replicas (pg-boss handles concurrent consumers); per-queue concurrency in code |
| Migrations | Railway pre-deploy command `node dist/migrate.js` as `lp_owner` (owner URL available **only** to the pre-deploy step); a failed migration aborts the deploy |
| PostgreSQL | Railway Postgres for staging and the pilot. **Before paid launch:** managed PostgreSQL with PITR and EU region close to Tunisia (Neon, Supabase, Crunchy Bridge, AWS RDS, or Railway if PITR is confirmed [DEC-14], [EXT-09]) |
| Object storage | Cloudflare R2 (or another S3-compatible store): public bucket `assets` (logos, pass images) behind `assets.DOMAIN`; private bucket for exports, invoice PDFs and backups |
| Email | Provider with an EU region, domain authenticated (SPF, DKIM, DMARC) [DEC-13], [EXT-08] |
| Region | EU West for Railway and the database (latency to Tunisia) |

### 27.3 Environment variables

| Variable | `api` | `admin-api` | `worker` | Pre-deploy |
| --- | --- | --- | --- | --- |
| `DATABASE_URL_APP` (lp_app) | ✓ | — | ✓ | — |
| `DATABASE_URL_PLATFORM` (lp_platform) | — | ✓ | — | — |
| `DATABASE_URL_OWNER` (lp_owner) | — | — | — | ✓ |
| `SESSION_COOKIE_NAME`, `APP_ORIGIN`, `CARD_ORIGIN`, `ADMIN_ORIGIN`, `PUBLIC_API_URL`, `ASSETS_BASE_URL` | ✓ | ✓ | ✓ | — |
| `TOKEN_PEPPER_V{n}`, `QR_DERIVATION_KEY_V{n}` | ✓ | — | ✓ | — |
| `APPLE_PASS_AUTH_KEY_V{n}`, `WALLET_TICKET_KEY` | ✓ | — | ✓ | — |
| `MFA_ENCRYPTION_KEY_V{n}` | ✓ | ✓ | — | — |
| `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID`, `APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM`, `APPLE_PASS_KEY_PASSPHRASE`, `APPLE_WWDR_PEM` | ✓ | — | ✓ | — |
| `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SA_JSON` | ✓ | — | ✓ | — |
| `PAYMENT_PROVIDER`, `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET` | ✓ | — | ✓ | — |
| `EMAIL_API_KEY`, `EMAIL_FROM` | — | — | ✓ | — |
| `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_ASSETS`, `S3_BUCKET_PRIVATE` | ✓ | ✓ | ✓ | — |
| `TURNSTILE_SECRET` | ✓ | — | — | — |
| `SENTRY_DSN`, `LOG_LEVEL`, `APP_ENV` | ✓ | ✓ | ✓ | ✓ |

Each service validates its own subset at boot with Zod and exits on missing or malformed values. `.env.example` lists names only, and real values never enter the repository.

### 27.4 Backups, logging, monitoring, CI/CD and rollback

| Concern | Plan |
| --- | --- |
| Backups | Provider backups (+ PITR in production) and a daily `pg_dump -Fc` encrypted with `age` to the private bucket (7 daily / 4 weekly / 12 monthly); monthly automated restore test (§26.11) |
| Logging | pino JSON to stdout → Railway logs; optional drain (Better Stack or Axiom, 30-day retention); request id on every line; redaction paths for tokens, cookies, `Authorization`, phones and emails |
| Monitoring | Uptime checks on `/healthz` and `/readyz` for `api` and `admin-api`; metrics: 5xx rate, p95 latency, pg-boss queue lag, dead letters, deadlock count (must be ~0), wallet health, certificate days remaining, pending payments |
| Alerts | 5xx > 1% for 5 minutes; p95 > 1 s; queue lag > 5 minutes; any deadlock spike; dead letters > 1%/h; certificate < 30 days; unmatched payment event; reconciliation violation; restore test failure |
| Error tracking | Sentry for all services and apps, release-tagged with the commit SHA |
| CI/CD | GitHub Actions gates (§26.12). Merge to `main` → automatic staging deploy (pre-deploy migrations). A production deploy is a version tag + manual approval. Actions are pinned by SHA |
| Rollback | Front-ends: Vercel instant rollback. Backend: redeploy the previous Railway deployment. Schema: expand/contract only, so the previous app version runs on the new schema. Data incidents: restore to a **new** database (PITR or dump), reconcile, never overwrite production blindly |
| Runbooks (`docs/runbooks`) | Incident response; Apple certificate renewal; key rotation (pepper, QR, Apple auth, MFA); tenant purge; restore drill; payment provider outage; wallet provider outage; deadlock investigation |

---

## 28. Development roadmap [MS: reprioritized]

### 28.1 Overview

- **MVP engineering effort:** about **41 person-weeks** (Phases 1–13). This is a rough estimate.
  - It is higher than the barbershop-only plan (32) because of categories, the generic catalog and roster, three earning models, typed rewards and category administration.
- **External waiting time is not included**: Apple, Google, gateway, accountant, lawyer, domain after naming.
- With two developers in parallel after Phase 6, expect roughly 26–30 weeks of engineering calendar time. **No delivery date is promised** until DEC-01–03 and DEC-24 are answered and external timelines are known.
- **Phase order follows the product owner's priorities:**
  1. generic foundation;
  2. categories and tenant configuration;
  3. services and staff;
  4. customers;
  5. configurable loyalty engine;
  6. customer card;
  7. scanning and transactions;
  8. rewards and redemption;
  9. billing;
  10. platform administration;
  11. category extensions.
- Wallets and notifications are optional MVP channels and run in parallel. Extensions are post-MVP.

```mermaid
flowchart LR
  P1["P1 Foundation, spikes,<br/>multi-category UX discovery · 2 wk"] --> P2["P2 Identity, tenancy, RLS · 2.5 wk"]
  P2 --> P3["P3 Categories + business<br/>configuration, plans/trials · 3 wk"]
  P3 --> P4["P4 Services + staff · 2 wk"] --> P5["P5 Customers + credentials · 2 wk"]
  P5 --> P6["P6 Configurable loyalty engine · 4.5 wk"]
  P6 --> P7["P7 Customer card PWA · 3 wk"] --> P8["P8 Scanning, transactions,<br/>rewards + redemption · 4 wk"] --> P13["P13 Hardening + launch · 3 wk"]
  P3 -.->|"models"| P9
  P6 --> P9["P9 Subscriptions + billing · 4.5 wk"] --> P10["P10 Platform administration · 3 wk"] --> P13
  P6 --> P11["P11 Wallet passes (optional)<br/>foundation → Apple ∥ Google · 5.5 wk"] --> P13
  P8 --> P12["P12 Notifications + advanced analytics · 2.5 wk"] --> P13
  P13 --> P14["P14 Category extensions (post-MVP)"]
  U(["Pilot businesses in ≥ 3 categories"]) -.-> P1 & P5 & P8
  E1(["EXT-01/02/03 wallets"]) -.-> P11
  E4(["EXT-04 gateway, EXT-05 tax"]) -.-> P9
```

**Critical path:** P1 → P2 → P3 → P4 → P5 → P6 → P7 → P8 → P13 (about 26 weeks for one lane).

**Parallel lanes after P6:**

- Business (P9 → P10).
- Wallet (P11).
- Messaging and analytics (P12, after P8).

### 28.2 Phases

#### P1 — Foundation, spikes and multi-category UX discovery (2 weeks)

- **Tasks:**
  - Monorepo, TypeScript, lint rules (boundaries, **no category-code conditionals**, `sql.raw` and session `SET` bans), Express 5 skeleton, Zod env.
  - Docker image; three Vite apps; `packages/ui` tokens and neutral identity; i18n with RTL.
  - `db/roles.sql`, migration 0001, `withTenantTx`, retry wrapper, Clock; CI with Postgres; staging on `staging-*.DOMAIN`.
- **Spikes:** pg-boss transactional send; pass signing; camera scanning (iOS/Android); cookie/CSRF across subdomains.
- **UX:**
  - Low-fidelity prototypes of category onboarding, the adaptive visit confirmation (per visit and per amount), the card, and loyalty rules.
  - Tested with ≥ 1 business in each of **3 different categories** [EXT-12].
- **External:** start EXT-01, EXT-02, EXT-04; register the domain after DEC-24; engage an accountant and a lawyer.
- **Acceptance:**
  - [ ] Staging auto-deploys all services and apps; `/readyz` green.
  - [ ] Spike ADRs merged, with fallbacks documented.
  - [ ] Prototype test report covering 3 categories; the visit flow is under 10 s (under 15 s with an amount) in prototype timing.

#### P2 — Identity, tenancy and RLS (2.5 weeks)

- **Scope (kept from V2):**
  - Auth, sessions with `__Host-` cookies, CSRF/Origin, MFA, rate limits, `auth_events`.
  - `resolveTenant`, permissions, status policies, audit; the `admin-api` surface.
  - Migrations 0002 and 0004; RLS helpers, resolvers, `v_member_profiles`.
- **Acceptance:**
  - [ ] §26.4 tests 1–4 green; cookie attributes verified; CSRF/Origin rejections; lockout; password reset revokes sessions.
  - [ ] The worker cannot connect as `lp_platform`.

#### P3 — Business categories and tenant configuration (3 weeks)

- **Backend:**
  - Migrations 0003 (categories, tenants, memberships, locations, invitations, uploads, capability overrides) and 0005 (plans, entitlements, subscriptions, trial grants, settings).
  - Seed of the 8 categories with templates.
  - Onboarding endpoints (category, business, details, plan/trial, activate shell).
  - Tenant profile, branding, settings V2, locations, category change.
  - Capability resolution; permission registry; status machine; entitlements with L1c locks.
- **Frontend:** B-02 steps 1–3, 5 and 8; B-13; B-17; shell with category icon.
- **Acceptance:**
  - [ ] A business can be created in each seeded category, and onboarding reaches `trial`.
  - [ ] **Adding a new category through seed data alone** (no code change) shows it in onboarding with its templates. A test inserts a category in the test database and runs the onboarding API.
  - [ ] Lint fails on a planted category-code conditional (rule test).
  - [ ] RBAC matrix for P3 routes green; second trial → `409`.

#### P4 — Services and staff (2 weeks)

- **Backend:**
  - Services (price types, optional duration, status, order, `services_limit`).
  - Service attributes (typed validation against definitions); service–staff assignment.
  - Roster CRUD; invitations with `create_staff_profile`; members management; `seats_limit`.
- **Frontend:** B-02 steps 4 and 7; B-14; B-15.
- **Acceptance:**
  - [ ] A business with **no roster and no durations** operates without seeing those fields.
  - [ ] Car-wash seed: the `vehicle_class` attribute renders and validates. Other categories show no attribute fields.
  - [ ] Archiving the reward service is blocked once loyalty exists (tested in P6). `seats_limit` is enforced; roster entries are unlimited.

#### P5 — Customers and credentials (2 weeks)

- **Scope (as V2 P4):**
  - Customers CRUD and search; deactivate, reactivate, anonymize; consent events.
  - Credentials with domain-separated hashing (`ct1_` / `LC1.`); `qr/resolve`; card-link resolver; exports.
  - Minimal card (online) and minimal scanner for field tests.
- **Acceptance:**
  - [ ] The same phone is accepted at two businesses and rejected twice in one; cross-format tokens → `422`; rotated QR → `404`.
  - [ ] Field test in 3 categories: scanning works on the pilots' devices.

#### P6 — Configurable loyalty engine (4.5 weeks)

- **Backend:**
  - Migrations 0007–0009.
  - Engine with `per_visit`, `per_service` and `per_amount`, the cap, overflow across cycles, the four reward types and `formatReward`.
  - Program versions with the discriminated-union validation; templates → rules mapping; preview and quote endpoints.
  - T1–T7, including multi-cycle voids, manual adjustments and expiry; idempotency; lock hierarchy.
  - Commit-time triggers (cycle balance, completed-cycle reward, visit total); reconciliation.
- **Frontend:** B-12 rules form and preview; profile cycles and ledger tabs.
- **Acceptance:**
  - [ ] Property tests (§26.3) over random configurations of all three models, including model changes between cycles, with zero invariant violations.
  - [ ] Concurrency tests (§26.6), including multi-threshold spend visits; zero deadlocks.
  - [ ] Expired redemption returns `410` with the expiry committed.
  - [ ] Recalculation cancellations populate all columns.
  - [ ] Every seeded category template produces a valid version, and the worked examples of §11.15 pass as integration tests.
  - [ ] A plan without `per_amount` cannot create such a version.

#### P7 — Customer digital card (3 weeks)

- **Scope:**
  - C-01–C-11 with generic `ProgressDisplay` (dots/bar), unit labels, typed reward text, rules in plain words, and business identity with the category icon.
  - Service worker with offline rules; device list; consent; self sign-up; Arabic RTL.
- **Acceptance:**
  - [ ] LCP < 1.5 s on throttled 4G; offline, 7/30-day and `410` purge tests pass.
  - [ ] **No industry-specific strings** in the card bundle (automated check against a forbidden-terms list).
  - [ ] Visual review in fr/ar for a per-visit and a per-amount business.

#### P8 — QR scanning, transaction processing, rewards and redemption (4 weeks)

- **Frontend:**
  - B-03 dashboard, B-04 scanner, B-05–B-11 complete.
  - Adaptive visit confirmation (services, quantities, amount, performer, quote, cooldown override); void with preview; redemption with optional value; rewards management; B-18 audit.
- **Backend:** basic analytics endpoints; audit query.
- **Pilots:** businesses in ≥ 3 categories run real visits (alpha) under pilot agreements.
- **Acceptance:**
  - [ ] Scan-to-confirm median < 10 s (per visit) and < 15 s (per amount), measured with pilot staff.
  - [ ] Two weeks of pilot use with zero reconciliation violations.
  - [ ] All screens have loading, empty, error and success states per §21.4.

#### P9 — Subscriptions and billing (4.5 weeks)

- **Scope (as V2 P9 + P10 payments):**
  - Invoices with gapless numbering, tax rules with the unconfirmed hard block, PDFs, manual payments, refunds, credit notes.
  - Lifecycle jobs; plan changes and proration; entitlement overrides (incl. `earning_models`).
  - Gateway adapter and webhooks (when EXT-04 allows); billing admin screens A-05–A-08; B-16.
- **Acceptance:** as V2 billing criteria (§26.9), plus downgrade refusal when the program uses a removed earning model.

#### P10 — Platform administration (3 weeks)

- **Scope:**
  - A-02–A-04 and A-09–A-16: **category management** (templates, attributes, capabilities, retire), **loyalty monitor**, tenant detail with loyalty and capability tabs.
  - Approvals and purge; support actions; platform metrics with category dimensions.
- **Acceptance:**
  - [ ] A platform admin creates a new category with templates and an enum attribute, and a new business uses it end to end with **no deployment** (E2E journey 10).
  - [ ] Every tenant-data read is audited before data is returned; purge needs two admins.

#### P11 — Digital wallet passes (optional for launch; 5.5 weeks of effort, about 3.5 calendar weeks)

- **Step 1 — foundation (1.5 weeks):** `PassContent` v2 with unit labels and typed reward text, provider interface, update pipeline, leases, dead letters, reconciliation, health.
- **Step 2 — Apple (2 weeks), in parallel with step 3 — Google (2 weeks):** as V2 adapters.
- **Acceptance:** V2 wallet criteria (physical devices, update within 60 s, voiding, certificate health), plus correct labels for per-visit and per-amount businesses. Production flags stay off until EXT-01/02/03.

#### P12 — Notifications and advanced analytics (2.5 weeks)

- **Scope:** email channel and templates (generic, fr/ar/en) with consent, quiet hours and dedupe; advanced analytics (spend, staff and roster activity, retention, frequency); write-off report.
- **Acceptance:** suppression without consent is recorded; analytics p95 < 500 ms on a large tenant.

#### P13 — Hardening and launch (3 weeks)

- **Scope:**
  - k6 load (mixed categories and models); external penetration test.
  - Backup and PITR restore drill; production database [DEC-14]; alerts and runbooks.
  - Legal pages and INPDP steps [EXT-06]; final product naming applied everywhere [DEC-24].
  - Wallet flags only where approvals are complete; pilot → first paying cohort across categories.
- **Acceptance:** §29.

#### P14 — Category-specific extensions (post-MVP)

- Chosen from pilot evidence [DEC-33], each built to the extension contract (§3.6).

| Candidate | For | Core impact |
| --- | --- | --- |
| `appointments` | Salons, spas, massage, fitness | Own tables (availability, bookings); a booking completes into a visit through the engine input |
| `vehicles` | Car wash / detailing | Own tables (vehicles per customer, plate search); optional `vehicle_id` on visits through an approved additive FK |
| `prepaid_packages` | Fitness, massage | Own tables (packages, balances); consumption records a visit; payments are still outside the platform unless decided |
| `points_catalog` (loyalty, not a category) | Any | Redeemable reward catalog with point burning; new ledger entry type `redemption_burn`; requires an ADR (changes reward semantics) |

## 29. Launch acceptance criteria

**Business-agnostic core**

- [ ] Pilot businesses in **at least three different categories** (including one per-amount program) used the product for ≥ 2 weeks without category-specific code changes.
- [ ] A new category was added by a platform admin (data only) and used end to end.
- [ ] Automated check: no industry-specific terms in shared UI bundles, API error messages or email templates (forbidden-terms list, excluding category seed data).
- [ ] Lint: no category-code conditionals outside `modules/categories` and the admin categories feature.

**Isolation and security**

- [ ] RLS catalog, no-context, cross-context, pool-reuse and composite-FK tests pass; the route matrix shows 0 cross-tenant reads or writes (including staff roster, services, attributes and capability overrides).
- [ ] RBAC matrix passes; `lp_platform` exists only in `admin-api`; platform data reads are audited first.
- [ ] Cookies, CSRF and Origin verified on production domains; the card app sends no cookies.
- [ ] gitleaks clean; no secrets in bundles; external penetration test with no open high or critical findings.

**Loyalty correctness**

- [ ] Each earning model: a configured threshold issues exactly one typed reward per completed cycle; overflow across thresholds is correct.
- [ ] Property and concurrency suites pass nightly at full budget, with zero deadlocks.
- [ ] Rule and model changes leave active cycles unchanged; version history is visible.
- [ ] Void cases NC/A/B/C behave as in §11.9, including multi-cycle visits; settled history is unchanged (I12).
- [ ] Expired rewards can never be redeemed, and the expiry is committed on attempt (`410`).
- [ ] Reconciliation over the pilot period: zero violations.

**Product**

- [ ] Onboarding to an active program in < 15 minutes without help, for owners in 3 categories.
- [ ] Scan-to-confirm median < 10 s (per visit) / < 15 s (per amount).
- [ ] Card LCP < 1.5 s on 4G; offline rules verified; French and Arabic complete and reviewed.

**Wallets** (independent; launch without them if not ready)

- [ ] Apple: EXT-01 done; install and update verified on a physical iPhone, with correct unit labels and reward text.
- [ ] Google: EXT-02 and EXT-03 done and verified; otherwise the flag stays off.

**Billing and operations**

- [ ] EXT-05 confirmations recorded; manual payments verified; gateway verified if EXT-04 is complete.
- [ ] Forged or replayed payment notifications never activate.
- [ ] Restore drill within the last 30 days meets targets; alerts tested; runbooks written.
- [ ] Terms, privacy policy and DPA published; INPDP obligations handled; final product name applied [DEC-24].

## 30. Technical and product risks

| Risk | Likelihood | Impact | Mitigation | Phase |
| --- | --- | --- | --- | --- |
| Generic design becomes too abstract for owners ("which earning model?") | M | H | Category templates pre-fill everything; plain-language previews; the per-visit default; usability tests in 3 categories | P1, P6, P8 |
| Category creep: pressure to add industry features to the core | H | H | Extension contract (§3.6), lint rule, ADR required for core changes, extensions post-MVP | All |
| Spend-based fraud (inflated amounts by staff) | M | M | Per-visit cap; attribution; anomaly flags (loyalty monitor); voids audited; optional manager approval threshold [FUTURE] | P6, P10 |
| Owners misunderstand rule changes | M | M | Explicit "customers keep current rules" dialog; version history; preview | P6 |
| Overflow and multi-cycle edge cases | M | H | Allocation engine tests, property tests over random configs, commit-time visit-total trigger | P6 |
| Product naming delays domain, Apple Pass Type ID and branding | M | M | Neutral technical identifiers (`lp`, `LC1.`); DEC-24 marked blocking; staging on a temporary domain until then | P1 |
| Apple / Google wallet approvals or Tunisian availability | M | M | Optional channels; PWA complete; flags off | P11 |
| Gateway capabilities and Tunisian tax rules | M | H | Manual payments; tax-rule hard block; accountant review | P9 |
| RLS or role misconfiguration | L | H | Forced RLS, catalog tests, separate platform service | P2 |
| Lock-order regressions | L | M | Hierarchy, retry wrapper, deadlock alerts, nightly concurrency | P6+ |
| Camera and PWA quirks on some devices | M | M | zxing fallback, manual search, member codes, early field tests | P5, P7 |
| Railway backups insufficient | M | H | Managed PostgreSQL with PITR before paid launch; restore drills | P13 |
| Small-team bus factor | M | H | ADRs, runbooks, tests, this plan | All |

## 31. Change log (barbershop V2 → multi-service edition)

### 31.1 Product direction

| Area | Barbershop V2 | Multi-service edition | Sections |
| --- | --- | --- | --- |
| Market | Barbershops only | Any service-based business; barbershop is one category | §0, §1 |
| Product name | BARBER CLUB | `{PRODUCT}` placeholder, neutral technical prefixes (`lp_*`, `__Host-lp_*`, `LC1.`, `INV-`) [DEC-24] | §0.2 |
| Business categories | — | Platform-managed categories with localized names, icons, unit labels, service and loyalty templates, typed attribute definitions, capability flags; owner can change category | §1.3, §3.6, §9.3, §14.6, §24 A-15 |
| Extensions | — | Extension-module contract with capability gating; appointments, vehicles, prepaid packages, points catalog listed as [FUTURE] | §3.6, §28 P14 |
| Services | Name, price, order, status | Description, price type (`fixed`/`from`/`variable`/`free`), optional duration, optional staff assignment, typed category attributes, `services_limit` | §9.3, §13.8–13.9 |
| Staff | `barber` role = the person doing the work | Role renamed `staff`; separate **staff roster** (`staff_members`, login optional); visits record an optional performer; `seats_limit` counts app users only | §6, §9.3, §13.10 |
| Loyalty | 1 credit per eligible visit; N visits → 1 "free haircut"-style reward | Integer **points**; earning models `per_visit`, `per_service`, `per_amount` with cap and overflow; configurable unit labels; four typed reward types with snapshots; preview and quote endpoints; plan entitlement `earning_models` | §1.4, §9.7–9.8, §11 |
| Visits | Credits + one cycle | Lines with quantity and price snapshot, optional amount and eligible amount, performer, version used; points may span several cycles (`visits.cycle_id` removed; ledger holds the allocation) | §9.8, §11.7 |
| Rewards | Name/description | Typed (`free_service`, `discount_percent`, `discount_amount`, `custom`), optional value given and note at redemption, shared `formatReward` | §9.8, §11.8, §18.3 |
| Customer card and passes | Barbershop wording and visuals | Generic: business identity + category icon, unit labels, dots or bar, typed reward text, rules in plain words | §18.3, §23 |
| Dashboard and admin | Barbershop screens | Generic adaptive screens (visit form, rules form, services, team with roster); admin category management and loyalty monitor | §20–§24 |
| Roadmap | 11 phases, barbershop pilots | 14 phases in the owner's priority order; pilots in ≥ 3 categories; extensions post-MVP | §28 |

### 31.2 Technical changes

- New tables:
  - `business_categories`, `category_service_templates`, `category_loyalty_templates`, `service_attribute_definitions`, `service_attribute_values`;
  - `tenant_capability_overrides`, `staff_members`, `service_staff`.
  - 56 tables in total.
- `tenants`: `category_id`, `currency`, `contact_email`, `website_url`; onboarding steps extended.
- Locations: `opening_hours`.
- Loyalty schema renamed from credits to points:
  - `required_points`, `earned_points`, `visit_earn`.
  - Cycles, ledger, rewards and recalculations carry `program_id` (future multi-program).
  - The ledger allows one earn entry per (visit, cycle).
  - New commit-time trigger: visit points = Σ earn entries.
- Program versions: earning model fields, unit labels, typed reward fields, cap with `≤ required × 10`; version services carry per-service points.
- Invariant I11 (visit's cycle projection) replaced by the reward-type consistency invariant. I5 is now also enforced at insert by trigger.
- API:
  - New: categories, category change, service attributes and staff assignment, staff roster, loyalty templates/preview, visit quote, admin categories, capability overrides, loyalty monitor.
  - Visits take `lines[]` with quantities and amounts; adjustments use `points`.
  - New error codes (§19.2).
- Permissions: `catalog:read`, `tenant:category`, `platform:categories`; role `staff` replaces `barber`.
- Entitlements: `seats_limit` (replaces `staff_limit`), `services_limit`, `earning_models`, future `ext_*`.
- Settings schema V2 (`staffVoidWindowMinutes`, `visitForm`, `showOpeningHours`).
- Tests: random-configuration property tests across all earning models; multi-threshold concurrency; multi-category E2E; data-only category creation test; forbidden-terms and lint checks.

### 31.3 Preserved from barbershop V2 (unchanged in substance)

- Architecture, services and stack; host-only cookies and the separate `admin-api`.
- Forced fail-closed RLS, composite FKs, resolver functions and roles.
- The ledger as source of truth with commit-time checks; the lock hierarchy and retries; commit-then-reject redemption.
- Void cases NC/A/B/C with the settled write-off rule; idempotency; two-credential QR model; offline card rules.
- Wallet architecture with leases and failure matrix; gapless invoicing and payment verification.
- Threat model, infrastructure, retention.

### 31.4 Removed or renamed

| Item | Replacement |
| --- | --- |
| `barber` role | `staff` |
| "credits" | "points" (with configurable display labels) |
| `staff_limit` entitlement | `seats_limit` |
| `barberVoidWindowMinutes` | `staffVoidWindowMinutes` |
| `BC1.` QR prefix, `bc_*` roles, `__Host-bc_*` cookies, `BC-` invoice prefix | `LC1.`, `lp_*`, `__Host-lp_*`, `INV-` |
| `visits.cycle_id` | Derived from ledger entries |
| Default "Haircut" service and "Free haircut" program at tenant creation | Category templates chosen during onboarding |

## 32. Unresolved decisions (require product owner approval)

| ID | Decision | Default used until decided | Needed by |
| --- | --- | --- | --- |
| DEC-01 | Does any other codebase exist? | No (greenfield) | **P1 (blocking)** |
| DEC-02 | Production domain | Placeholder `DOMAIN` | **P1 (blocking)** |
| DEC-03 | Legal entity | — | **P1 (blocking)** |
| **DEC-24** | **Product name and brand** (replaces "BARBER CLUB") | `{PRODUCT}`; neutral technical identifiers | **P1 (blocking)** |
| **DEC-25** | Include `per_amount` (spend-based) earning in MVP | Yes (shared engine; about 1 week extra). Fallback: per-visit and per-service first, per-amount in a follow-up | P6 |
| **DEC-26** | May owners change their business category themselves? | Yes, with re-auth; data unchanged; old attribute values hidden | P3 |
| **DEC-27** | Same plans and prices for all categories? | Yes; category-specific pricing later if data justifies it | P9 |
| **DEC-28** | Which categories are visible at launch? | All 8 seeded; `other` included | P3 |
| **DEC-29** | Single currency (TND) per tenant at launch? | Yes; `tenants.currency` exists for future markets | P3 |
| **DEC-30** | Universal word "visit" in the UI vs category-specific terms ("wash", "session") | "Visit" in staff UI; progress unit labels configurable per program | P7 |
| **DEC-31** | Staff roster in MVP | Yes (optional per business) | P4 |
| **DEC-32** | Priority of a points-balance reward catalog (choose and burn points) after MVP | After the first extension; requires an ADR | Post-MVP |
| **DEC-33** | First category extension module | Chosen from pilot data (candidates: appointments, vehicles) | Post-MVP |
| **DEC-34** | Multiple loyalty programs per business | Post-MVP (schema ready) | Post-MVP |
| DEC-04 | Self sign-up | Per-business toggle, default off | P5 |
| DEC-05 | Default cooldown | From the category template (0–12 h); editable | P6 |
| DEC-06 | Settled-cycle void policy | Write-off + optional explicit negative adjustment | P6 |
| DEC-07 | Staff self-void window | 15 minutes, own visits | P6 |
| DEC-08 | (Superseded) weighted services | Covered by `per_service` points | — |
| DEC-09 | OTP card recovery and SMS/WhatsApp provider | v2 | P12+ |
| DEC-10 | Earning models and wallets per plan | Starter: per visit only; Pro/Business: all; wallets Pro+ | P9 |
| DEC-11 | Plans, prices, trial length | Example seed; 14-day trial | P9 |
| DEC-12 | Payment gateway | Spike two candidates | P9 |
| DEC-13 | Email provider | EU region, authenticated domain | P2 |
| DEC-14 | Production PostgreSQL with PITR | Managed provider | P13 |
| DEC-15 | Separate `admin-api` | Yes | P2 |
| DEC-16 | Upgrade effective timing | On payment | P9 |
| DEC-17 | Offline card windows | 7 / 30 days | P7 |
| DEC-18 | i18n library | `i18next` | P1 |
| DEC-19 | Manual adjustments for managers | Owner only; grantable | P6 |
| DEC-20 | Retention durations | 24 months inactive anonymization; audit 2/5 years | P13 |
| DEC-21 | Customer phone mandatory | Required except an explicit "no phone" option | P5 |
| DEC-22 | Platform staff account separation | Enforced | P2 |
| DEC-23 | Pilot data on production infrastructure | Yes, with backups and pilot agreements | P8 |

## 33. External prerequisites

| ID | Prerequisite | Owner | Needed for | Evidence |
| --- | --- | --- | --- | --- |
| EXT-01 | Apple Developer Program organization enrollment, Pass Type ID (after DEC-24), certificate | Business + engineering | P11 production | Test pass installs |
| EXT-02 | Google Wallet issuer, service account, publishing access | Business + engineering | P11 production | Non-test account can save |
| EXT-03 | Google Wallet usable by Tunisian users | QA | P11 enablement | Verified on ≥ 2 Android devices |
| EXT-04 | Payment gateway merchant account, documentation, sandbox, capabilities | Business | P9 gateway | Spike ADR, contract |
| EXT-05 | Tunisian accountant: VAT, stamp duty, invoice mentions, numbering, credit notes, rounding, retention | Business | First real invoice | Written confirmation; tax rules marked confirmed |
| EXT-06 | Legal: INPDP, privacy policy, terms, DPA, messaging consent | Business | Launch | Lawyer sign-off |
| EXT-07 | Domain registration and DNS (after DEC-24) | Business | Staging, production | DNS live |
| EXT-08 | Email provider, SPF/DKIM/DMARC | Engineering | P2 | Deliverability test |
| EXT-09 | Production PostgreSQL with PITR | Engineering | P13 | Restore test |
| EXT-10 | SMS/WhatsApp provider; Meta verification | Business | Deferred | — |
| EXT-11 | Cloudflare Turnstile | Engineering | P2, P5 | Keys configured |
| EXT-12 | **Pilot businesses in ≥ 3 categories** (e.g. a barbershop or salon, a spa with spend-based loyalty, a car wash) | Business | P1, P5, P8 | Pilot agreements |
| EXT-13 | Native Arabic reviewer | Business | P7 | Sign-off |
| EXT-14 | Category content review: names, service templates and loyalty templates per category, in fr/ar/en, checked by someone familiar with each industry in Tunisia | Business | P3 seed, P10 | Reviewed seed data |

Approval waiting times for EXT-01, EXT-02 and EXT-04 are not estimated. They are outside engineering control and are tracked from P1.

## 34. Implementation-readiness checklist

| Area | Item | Status |
| --- | --- | --- |
| Product | Scope, MVP vs future, categories, earning models, reward types (§1) | Ready, pending approval of DEC-24–DEC-34 defaults |
| Product | Blocking decisions DEC-01–03 and DEC-24 | **Blocked — needs answers** |
| Architecture | Services, surfaces, core vs extensions (§3) | Ready |
| Security | Cookies, CSRF, CORS, bearer handling (§4) | Ready (verify in P1 spike) |
| Tenancy | Roles, RLS, policy catalog incl. new tables, resolvers (§5) | Ready |
| Data | Complete DDL (56 tables) with constraints and indexes (§9) | Ready |
| Data | Category seed content | **Needs EXT-14 review** (structure ready) |
| Concurrency | Lock hierarchy and retries (§10) | Ready |
| Loyalty | Earning models, rewards, engine API, T1–T7, invariants, worked examples (§11) | Ready |
| Catalog | Services, attributes, roster (§13) | Ready |
| Jobs | pg-boss transactional enqueue | **Spike in P1** (fallback defined) |
| Wallet | Foundation and adapters (§18) | Ready for development; production **blocked by EXT-01/02/03** |
| Billing | Numbering, payments, entitlements (§15) | Ready for development; real invoices **blocked by EXT-05**; gateway **blocked by EXT-04 / DEC-12** |
| API | Endpoints, error and job registries (§18.6, §19) | Ready |
| Frontend | Generic, adaptive screen specifications (§20–§24) | Ready; prototypes validated in P1 with 3 categories |
| Testing | Executable strategy incl. multi-model property tests (§26) | Ready |
| Infrastructure | Environments, env vars, runbooks (§27) | Ready for staging; production DB **blocked by DEC-14 / EXT-09** |
| Legal | Privacy, DPA, INPDP | **Blocked by EXT-06** (launch only) |

**Consistency audit performed for this edition:**

- Section references resolve.
- Tables in the catalog, DDL, policy catalog and grants match.
- Every API error code is in the registry.
- Permissions used in §19 exist in §6.
- Roadmap phase numbers used in §9, §18 and §25–§29 match §28.
- A term scan confirms that barbershop-specific words ("barber", "haircut", "shop") appear only in:
  - the `barbershop` category code and its seed templates (§1.3);
  - lists of example categories (§0.1, §1, §26.10, §28 P14, §33 EXT-12);
  - the terminology map (§1.2);
  - historical references to the superseded documents (header, §0.2, §28.1, §31, §32 DEC-24).
- No shared core table, column, API route, permission, UI component, card or pass text, or test fixture name is barbershop-specific.

**Conclusion:**

- Engineering can start P1 when DEC-01–03 and DEC-24 are answered.
- P1–P8 have no open technical contradictions in this plan.
- The platform is **not production-ready** until the blocked items are resolved and §29 is fully checked.

## 35. Recommended development sequence

1. **Week 1, before code:**
   - Answer DEC-01–03 and **DEC-24 (product name)**, then register the domain.
   - Submit Apple enrollment, the Google issuer application and gateway inquiries.
   - Engage an accountant and a lawyer.
   - Recruit pilot businesses in **at least three categories**.
   - Commission category content review (EXT-14).
2. **P1:** skeleton, CI, staging on real subdomains, technical spikes, multi-category low-fidelity UX tests.
3. **P2:** identity, sessions, `admin-api`, RLS with its full test suite (ADR freezing the tenancy pattern).
4. **P3:** categories and seed, business configuration, onboarding shell, plans and trials, RBAC. Prove "new category = data only".
5. **P4:** services (generic, attributes) and team (members + roster).
6. **P5:** customers and credentials; minimal scanner and card; **field test in 3 categories**.
7. **P6:** configurable loyalty engine with all MVP earning models and reward types; property and concurrency tests. Freeze the `wallet.customer_changed` contract and the `PassContent` v2 shape.
8. **P7 → P8:** customer card, then staff transaction workflows; **alpha pilots in 3 categories**.
9. **In parallel after P6:**
   - Lane B: P9 billing, then P10 administration.
   - Lane C: P11 wallets (as approvals allow).
   - After P8: P12 notifications and advanced analytics.
10. **P13:** hardening, restore drill, penetration test, legal pages, final naming. Launch with manual payments if the gateway is not ready, and with wallet flags only where approved.
11. **Post-MVP (P14):**
    - The first extension module chosen from pilot evidence [DEC-33].
    - Then the points catalog [DEC-32] and multiple programs [DEC-34].
    - v1.1 items: bulk import, OTP recovery, SMS/WhatsApp, pass strip images, per-business Android icons.

