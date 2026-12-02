# BARBER CLUB — Technical Development Plan

**Version:** 2.0
**Revision date:** 2026-12-02
**Supersedes:** `plan.md` (Version 1, 2026-12-02). V1 is kept unchanged for reference; this document is complete on its own.
**Status:** Implementation-ready for Phases 1–6 once the three blocking decisions in §0.6 are answered. **Not production-ready:** external approvals (Apple, Google, payment gateway), Tunisian tax/legal confirmations and several product decisions are still open (§32–§33).

---

## 0. Document overview

### 0.1 Purpose

This document is the implementation blueprint for BARBER CLUB, a multi-tenant SaaS loyalty platform for barbershops. Another engineering team or coding agent should be able to build the system phase by phase from it, without needing the V1 plan or a redesign of the architecture, database, security model or integrations.

V2 keeps V1's product vision, architecture and terminology. It corrects technical defects found in V1 and completes the database, API, UI and testing specifications. Every change is listed in the change log (§31).

### 0.2 How to read requirement labels

| Label | Meaning |
| --- | --- |
| **[REQ]** | Confirmed requirement from the product brief. Not negotiable without a product decision. |
| **[REC]** | Engineering recommendation adopted by this plan. Can be changed by an explicit decision recorded as an ADR. |
| **[DEC-nn]** | Unresolved decision. A default is given so work is not blocked; the default is used until someone decides (§32). |
| **[EXT-nn]** | External prerequisite outside engineering control: provider approval, legal or tax confirmation, accounts (§33). |
| **[V2]** | New or corrected in Version 2 (detailed in §31). |

### 0.3 Repository status

The workspace `barber/` contains only planning documents (`plan.md` and this file). No application code, configuration, schema or deployment setup exists. Every component below is **proposed**, not existing. **[DEC-01]**: someone must still confirm that no BARBER CLUB code exists elsewhere (another folder, repository or hosted project).

### 0.4 Architecture summary

- **Shape:** a TypeScript modular monolith (Node.js 22 LTS, Express 5) deployed from one Docker image as three Railway services, plus three Vite + React 19 static front-ends on Vercel:
  - `api`: tenant and public HTTP
  - `admin-api`: platform HTTP **[V2]**
  - `worker`: background jobs
- **Data:** one PostgreSQL (17+) database with shared tables, a mandatory `tenant_id` on every tenant-owned row, composite tenant foreign keys, and `ENABLE` + `FORCE ROW LEVEL SECURITY` that fails closed. Five database roles separate migrations, tenant access, platform access, narrow resolvers and maintenance.
- **Loyalty:** a deterministic engine built on an **immutable loyalty ledger** (authoritative) **[V2]**.
  - Cycle counters are projections, verified at commit by a deferred constraint trigger.
  - All loyalty mutations for one customer are serialized by one customer row lock under a single documented lock hierarchy.
- **Customer access:** a browser/PWA card opened by a secret card link (no account). A separate staff-scannable QR token is resolvable only by authenticated staff of the same tenant.
- **Wallets:** Apple Wallet and Google Wallet adapters behind one provider interface. They are fed by asynchronous jobs and are optional. The PWA card is fully functional without them.
- **Billing:** provider-independent and invoice-based, built for Tunisia:
  - Amounts in TND millimes.
  - Gapless invoice numbering through a locked counter row.
  - Manual payments first; a local gateway behind an adapter.
  - Activation only from server-verified payment status.

### 0.5 Key decisions

| ID | Decision | Label |
| --- | --- | --- |
| D-01 | Modular monolith; no microservices | [REC] |
| D-02 | Shared database, shared tables, `tenant_id` + composite FKs + forced RLS | [REC] |
| D-03 | Tenant identity is resolved from the authenticated membership, never from client input | [REQ] |
| D-04 | Host-only `__Host-` session cookies; staff sessions on `api.DOMAIN`, platform sessions on `admin-api.DOMAIN`; customer card uses a bearer token, never a cookie **[V2]** | [REC] |
| D-05 | Platform (super-admin) endpoints run in a separate `admin-api` service that alone holds the `bc_platform` database credentials **[V2]** | [REC] |
| D-06 | Loyalty ledger is the source of truth; `loyalty_cycles.earned_credits` is a projection checked at commit **[V2]** | [REC] |
| D-07 | One lock hierarchy for all transactions; customer row lock (`FOR NO KEY UPDATE`) is the per-customer mutex **[V2]** | [REC] |
| D-08 | Final business rejections that change state (e.g. reward found expired at redemption) commit, then return an error status ("commit-then-reject") **[V2]** | [REC] |
| D-09 | Settled history (redeemed/expired rewards) is never rewritten; voids affecting it are recorded as explicit write-offs **[V2]** | [REC] |
| D-10 | Card link token and QR token are separate, domain-separated credentials stored only as keyed hashes | [REQ] + [REC] |
| D-11 | QR scanning never records a visit; staff confirm every visit | [REQ] |
| D-12 | pg-boss on PostgreSQL for jobs; no Redis in v1 | [REC] |
| D-13 | Wallet updates never block or roll back loyalty writes | [REQ] |
| D-14 | Invoice-based billing in TND millimes; payment activation only from server-side verification | [REQ] + [REC] |
| D-15 | Plans, prices and entitlements are database data, editable by super admins | [REQ] |
| D-16 | Plans and trial subscriptions exist from Phase 3 (onboarding needs them); invoicing and payments follow in Phases 9–10 **[V2]** | [REC] |
| D-17 | French and Arabic (full RTL) from day one | [REC] |

### 0.6 Blocking decisions before Phase 1

1. **[DEC-01]** Confirm that no other BARBER CLUB codebase exists.
2. **[DEC-02]** The production domain name. The plan uses the placeholder `DOMAIN`.
3. **[DEC-03]** The legal entity that will hold the Apple, Google and payment-gateway contracts and issue invoices.

### 0.7 Remaining external dependencies (summary; full list in §33)

| ID | Dependency | Blocks |
| --- | --- | --- |
| EXT-01 | Apple Developer Program organization enrollment, Pass Type ID and certificate | Apple Wallet in production (not the PWA) |
| EXT-02 | Google Wallet issuer account and **publishing access** | Google Wallet for non-test users |
| EXT-03 | Verification that Google Wallet works for users in Tunisia | Marketing Google Wallet as a feature |
| EXT-04 | Payment gateway merchant account, API and webhook documentation | Online payments (manual payments still work) |
| EXT-05 | Tunisian accountant: VAT, stamp duty, invoice mentions, numbering, credit notes, rounding, retention | First real invoice |
| EXT-06 | Legal review: INPDP obligations, privacy policy, tenant DPA, messaging consent | Production launch |
| EXT-07 | Domain registration and DNS | Production deployment |
| EXT-08 | Transactional email provider with SPF/DKIM/DMARC | Staff email verification (Phase 2) |
| EXT-09 | Production PostgreSQL hosting with point-in-time recovery | Paid launch |

---

## 1. Scope and requirements

### 1.1 Confirmed requirements [REQ]

1. Barbershops register, create an isolated workspace (tenant), invite employees and run a visit-based loyalty program.
2. Strict data isolation between tenants. A user of tenant A can never access tenant B's data.
3. Customers have no password. They access their card through a secure customer-specific link and a unique QR code.
4. Visits are earned when customers use services. A configurable number of eligible visits unlocks a reward (initial example: 10 visits = 1 free haircut).
5. QR codes are cryptographically random, contain no personal data, are stored only as hashes, never auto-register a visit, and are invalidated on regeneration.
6. The loyalty engine is backend-only and deterministic. It uses dedicated loyalty cycles, exactly one reward per completed cycle, rewards that survive new cycles, rule changes that never silently alter existing cycles, audited corrections and preserved history.
7. Customers can add cards to Apple Wallet and Google Wallet. Passes update automatically after visits and reward changes.
8. A tenant dashboard covers customers, visits, rewards, loyalty settings, staff, branches, services, subscription and analytics.
9. A super-admin application covers tenants, subscriptions, plans, entitlements, payments, invoices, analytics, support, platform users, audit and configuration.
10. Billing is provider-independent, with database-driven entitlements, monthly and annual billing, trials, manual and online payments, renewals, refunds, cancellation, grace periods and suspension. It targets Tunisia first.
11. Tenant statuses are `pending`, `trial`, `active`, `past_due`, `suspended`, `cancelled` and `archived`.
12. The stack is Node.js + Express, React 19 + Vite and PostgreSQL, deployed to Vercel + Railway.

### 1.2 Out of scope for v1

- Appointments and booking.
- Point of sale.
- Marketing campaigns.
- A cross-shop customer identity.
- Tenant-defined roles.
- Support impersonation.
- SMS/WhatsApp messaging (the architecture is ready; the providers are deferred, [DEC-09]).
- Weighted service credits ([DEC-08]).
- Self-service OTP card recovery (v2, [DEC-09]).

### 1.3 Assumptions

- Expected scale for the first 12–18 months: up to 500 tenants, 2,000 customers per tenant, about 50 visits per tenant per day.
- Each tenant has one loyalty program at a time (v1).
- All business time is stored in UTC and displayed in the tenant timezone (default `Africa/Tunis`).

---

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
  API["api service · Railway<br/>api.DOMAIN<br/>tenant + public + PassKit + webhooks<br/>DB role: bc_app"]
  AAPI["admin-api service · Railway<br/>admin-api.DOMAIN<br/>platform endpoints only<br/>DB role: bc_platform"]
  WRK["worker service · Railway<br/>no public port<br/>pg-boss jobs + cron<br/>DB role: bc_app"]
  DB[("PostgreSQL 17+<br/>forced RLS, composite tenant FKs<br/>ledger, pg-boss schema")]
  OBJ[("Object storage<br/>assets.DOMAIN<br/>logos, pass images, exports")]
  subgraph EXT["External services"]
    APNS["APNs"]
    GW["Google Wallet API"]
    PAY["Payment gateway"]
    MAIL["Email provider"]
  end
  WEB -->|"cookie __Host-bc_staff"| API
  CARD -->|"Authorization: Card token, no cookies"| API
  WAL -->|"PassKit web service"| API
  ADM -->|"cookie __Host-bc_admin"| AAPI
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
| `api` | Railway | `api.DOMAIN` | `bc_app` | Tenant, public card, PassKit web service, payment webhooks |
| `admin-api` **[V2]** | Railway | `admin-api.DOMAIN` | `bc_platform` only (it holds grants on the identity tables, §5.5) | Platform endpoints only; same image, started with `SURFACE=platform` |
| `worker` | Railway | none | `bc_app` | pg-boss consumers and cron. Never holds `bc_platform` credentials |
| PostgreSQL 17+ | Railway (v1) / managed with PITR before paid launch [DEC-14] | private network | — | §9 |
| Object storage | S3-compatible (Cloudflare R2 recommended) | `assets.DOMAIN` (public, logos only); exports in a private bucket | — | Signed URLs for private objects |

**Why a separate `admin-api` [V2]:**

- In V1 the platform pool lived inside the same process that serves public and tenant traffic.
- A request-routing bug could therefore reach `BYPASSRLS` credentials.
- Separating the service means the internet-facing `api` and `worker` **cannot** connect as `bc_platform`, because they do not hold the credentials.
- The cost is one extra Railway service from the same image [DEC-15].

### 3.2 Monorepo layout

```text
barber-club/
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
  migrate.ts                Runs migrations as bc_owner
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
    auth/  onboarding/  tenants/  memberships/  branches/  services/  customers/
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

### 3.5 Clock [V2]

All business-time comparisons use a `Clock`.

- In production it reads `now()` from PostgreSQL once at the start of each transaction, so application server clock skew never matters.
- In tests it is a controllable fixed clock passed to services, used for expiry, trials, grace periods and renewals.
- SQL in this plan writes `:now` for that value.
- `now()` appears only in column defaults such as `created_at`.

---

## 4. Domains, authentication and sessions [V2]

V1 used one cookie scoped to `.DOMAIN` that every subdomain received, including `card.DOMAIN`. It also served platform and tenant endpoints from the same host. V2 isolates each surface with host-only cookies, per-surface origin checks and a separate platform service.

### 4.1 Surfaces and trust boundaries

| Surface | Origin (browser) | API host | Credential | Can reach |
| --- | --- | --- | --- | --- |
| Tenant staff | `https://app.DOMAIN` | `api.DOMAIN` | Cookie `__Host-bc_staff` + CSRF token | `/api/v1/auth/*`, `/api/v1/t/{slug}/*`, `/api/v1/me/*` |
| Platform staff | `https://admin.DOMAIN` | `admin-api.DOMAIN` | Cookie `__Host-bc_admin` + CSRF token + TOTP | `/api/v1/platform/*` only |
| Customer | `https://card.DOMAIN` | `api.DOMAIN` | `Authorization: Card <token>` header; **no cookies** | `/api/v1/public/card/*`, `/api/v1/public/join/*` |
| Apple devices | — | `api.DOMAIN` | `Authorization: ApplePass <token>` | `/api/v1/wallet/apple/v1/*` (Apple's contract) |
| Payment provider | — | `api.DOMAIN` | Provider verification (§15.6) | `/api/v1/webhooks/payments/{provider}` |

### 4.2 Cookies

| Property | `__Host-bc_staff` (set by `api.DOMAIN`) | `__Host-bc_admin` (set by `admin-api.DOMAIN`) |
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

- The card page URL is `https://card.DOMAIN/c/{cardToken}`. A path token is required for bookmarks, home-screen launch and sharing by the shop.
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
create role bc_owner       login;               -- owns all objects; runs migrations
create role bc_app         login;               -- api + worker; subject to RLS; never owner
create role bc_platform    login bypassrls;     -- admin-api only
create role bc_resolver    nologin bypassrls;   -- owns narrow SECURITY DEFINER lookups
create role bc_maintenance nologin bypassrls;   -- owns retention/purge functions; data backfills
grant bc_resolver, bc_maintenance to bc_owner;  -- lets migrations ALTER OWNER / SET ROLE
revoke all on schema public from public;
grant usage on schema public to bc_app, bc_platform, bc_resolver, bc_maintenance;
alter default privileges for role bc_owner revoke execute on functions from public;
```

**Rules:**

- No application process connects as `bc_owner`.
- Because tables are owned by `bc_owner` and RLS is **forced**, even the owner sees zero rows of tenant tables. Data backfills in migrations therefore run under `SET LOCAL ROLE bc_maintenance` inside the migration transaction.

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
- `withPlatformTx` (admin-api only) uses the `bc_platform` pool. It writes the access audit row as the first statement when a target tenant is involved (§5.9).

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
    'create policy tenant_isolation on %s as permissive for all to bc_app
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
| Role other than `bc_app` (e.g. `bc_owner`) | The policy applies `to bc_app` only; with FORCE RLS and no applicable policy, other non-bypass roles see zero rows |

**Root `tenants` table [V2]:**

```sql
alter table tenants enable row level security;
alter table tenants force row level security;
create policy tenant_self on tenants for all to bc_app
  using (id = app_current_tenant())
  with check (id = app_current_tenant());
grant select, insert, update on tenants to bc_app;   -- no DELETE
```

**Tenant creation under RLS:**

1. The onboarding service generates the new tenant id in the application.
2. It opens `withTenantTx({tenantId: newId, …})`.
3. It inserts `tenants`, then `tenant_memberships`, the default branch and other rows. `WITH CHECK` passes because the context equals the new id.
4. No `SECURITY DEFINER` function is needed, and the user can only ever create rows for the id in their own context.

**`audit_logs` [V2]:**

- In V1, platform and auth events with `tenant_id NULL` could not be written by `bc_app` under RLS. In V2:
  - `audit_logs` uses `enable_tenant_rls`, so `bc_app` writes and reads only rows of the current tenant.
  - Platform events (`tenant_id` NULL or any tenant) are written by `admin-api` as `bc_platform`.
  - Authentication events go to the separate global, insert-only `auth_events` table.
- `audit_logs` is partitioned. RLS is enforced through the parent, and `bc_app` has **no** privileges on individual partitions.

### 5.5 Table policy catalog

**Kinds:**

- **T** = `tenant_isolation` policy via `enable_tenant_rls`.
- **R** = root policy on `tenants.id`.
- **G** = global table without RLS. Access is limited by grants and by the module that owns it.
- **Q** = pg-boss schema.

| Table | Kind | `bc_app` | `bc_platform` | Notes |
| --- | --- | --- | --- | --- |
| `users` | G | S I U (auth module only) | S U | Global identity; other modules read names through `v_member_profiles` |
| `sessions`, `auth_tokens` | G | S I U | S I U | Auth module only |
| `auth_events` | G | I | S I | Insert-only |
| `rate_limit_counters` | G | S I U D | — | UNLOGGED |
| `platform_role_assignments` | G | S | S I U | `bc_app` reads only to enforce account separation (§4.5) |
| `trial_grants` | G | S I | S I | Hashed email/phone only |
| `tenants` | R | S I U | S U | |
| `tenant_memberships`, `membership_branches`, `invitations`, `branches`, `services`, `uploads` | T | S I U (+D on `membership_branches`) | S (U on `tenant_memberships` for support MFA/owner fixes, audited) | |
| `customers`, `customer_credentials`, `customer_consent_events`, `customer_exports` | T | S I U (consent events: I only) | S | |
| `loyalty_programs`, `loyalty_program_versions`, `loyalty_program_version_services`, `loyalty_cycles`, `visits`, `visit_services`, `loyalty_ledger_entries`, `loyalty_recalculations`, `rewards`, `idempotency_keys` | T | S I U (versions, ledger, recalculations, version services: S I only) | S | Platform has **no** write access to loyalty data |
| `wallet_provider_objects`, `wallet_passes`, `wallet_registrations`, `wallet_update_logs` | T | S I U D (D only on registrations) | S | |
| `wallet_devices` | G | S I U D | S | Reached only through the PassKit module |
| `plans`, `plan_entitlements`, `platform_settings` | G | S | S I U | |
| `subscriptions`, `invoices`, `invoice_lines`, `payments`, `refunds`, `usage_records` | T | S I U | S I U | Platform billing admins record manual payments and refunds |
| `invoice_number_series` | G | S U | S U | Locked counter row (§15.3) |
| `payment_events` | G | S I U | S | Raw webhooks before tenant resolution |
| `notifications` | T | S I U | S | |
| `platform_approvals`, `platform_daily_metrics` | G | — | S I U | |
| `audit_logs` (partitioned) | T | S I | S I | Append-only; no U/D for anyone except `bc_maintenance` retention |
| `pgboss.*` | Q | full (pg-boss) | — | Payloads carry ids only, no personal data |

Column-level `UPDATE` grants restrict mutable columns where practical. For example:

- `bc_app` may not update `loyalty_program_versions` or the ledger at all (immutability triggers back this up).
- `bc_app` may update only `status`, `paid_at`, `amount_paid_minor`, `amount_credited_minor` and `voided_*` on issued invoices; a trigger enforces this.

**Member profile view (no RLS on `users` needed):**

```sql
create view v_member_profiles with (security_invoker = on) as
  select m.tenant_id, m.id as membership_id, m.user_id, m.role, m.status, m.extra_permissions,
         coalesce(m.display_name, u.full_name) as display_name, u.email
  from tenant_memberships m join users u on u.id = m.user_id;
grant select on v_member_profiles to bc_app;
```

With `security_invoker`, RLS on `tenant_memberships` applies, so the view returns only members of the current tenant.

### 5.6 Resolver functions (narrow `SECURITY DEFINER`)

Public and pre-context entry points (login membership lists, card links, invitations, PassKit, payment references, job fan-out) cannot have a tenant context yet. They call these functions.

Every resolver:

- is owned by `bc_resolver` (BYPASSRLS, column-level `SELECT` only on what it reads);
- sets `search_path = pg_catalog, public, pg_temp`, with `pg_temp` explicitly **last**, because otherwise it is searched first;
- uses schema-qualified names;
- has `EXECUTE` revoked from `PUBLIC` and granted only to `bc_app`;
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
alter function resolve_card_link(bytea) owner to bc_resolver;
revoke all on function resolve_card_link(bytea) from public;
grant execute on function resolve_card_link(bytea) to bc_app;

grant select (id, tenant_id, customer_id, kind, token_hash, status, revoked_reason)
  on customer_credentials to bc_resolver;
grant select (tenant_id, id, status) on customers to bc_resolver;
grant select (id, status, slug, name) on tenants to bc_resolver;
```

| Function | Returns | Caller |
| --- | --- | --- |
| `resolve_memberships_for_user(p_user uuid)` | tenant id, slug, name, status, membership id, role (active memberships) | `GET /auth/me`, login |
| `resolve_membership(p_user uuid, p_slug citext)` | one row: tenant id, status, membership id, role, extra permissions, branch ids | Every tenant request |
| `resolve_card_link(p_hash bytea)` | see above (includes revoked rows so the API can answer `410`) | Card endpoints |
| `resolve_invitation(p_hash bytea)` | tenant id, invitation id, email, role, status, expires at | Invitation acceptance |
| `resolve_wallet_pass(p_provider text, p_serial text)` | tenant id, pass id, customer id, status, auth token hash | PassKit endpoints, Google callbacks |
| `apple_serials_for_device(p_device text, p_pass_type text, p_since timestamptz)` **[V2]** | serial numbers and max `last_updated_at` across **all** tenants for this device | Apple "serials changed" endpoint (a device can hold passes of many shops; a tenant-scoped query would miss them) |
| `resolve_payment_reference(p_provider text, p_ref text)` | tenant id, payment id, invoice id | Payment event processing |
| `list_tenant_ids_for_job(p_job text)` | `setof uuid` of tenants eligible for a cron job (e.g. not `pending`/`archived`) | Cron fan-out |

Maintenance functions are owned by `bc_maintenance` and executable by `bc_app` only where listed:

| Function | Purpose | Executable by |
| --- | --- | --- |
| `purge_expired_rows()` | Deletes expired sessions, auth tokens, idempotency keys, rate-limit windows, old wallet logs, ready exports past expiry | `bc_app` (worker cron) |
| `create_audit_partitions(p_months int)` | Creates future monthly partitions and revokes `bc_app` on them | `bc_app` (worker cron) |
| `drop_audit_partitions_before(p_date date)` | Retention | `bc_app` (worker cron) |
| `purge_tenant_operational_data(p_tenant uuid, p_approval uuid)` | Deletes a tenant's operational data after an approved two-person request (§8) | `bc_platform` only |

### 5.7 Composite foreign keys

- Every tenant-owned table declares `unique (tenant_id, id)`, and every reference to another tenant-owned row is `foreign key (tenant_id, x_id) references x (tenant_id, id)`.
- PostgreSQL referential-integrity checks run **without** RLS. Without composite keys, a buggy insert in tenant A could point at a customer of tenant B. With them, that insert fails.
- References to global rows (e.g. `users`, `plans`) are plain foreign keys.

### 5.8 Background-worker isolation

- Every job payload is validated by its Zod schema from the job registry (§18.6) and includes `tenantId` (UUID).
- The runner verifies the tenant exists, then opens `withTenantTx({tenantId, userId: null, actorType: 'system'})`. Handlers receive only the transaction and the tenant-scoped repositories.
- Cron jobs never query across tenants directly. They call `list_tenant_ids_for_job()` and enqueue one job per tenant.
- The worker process has **no** `bc_platform` credentials (§3.1).
- Payloads contain ids only. Handlers re-read current state, so retries never act on stale or cross-tenant data.

### 5.9 Platform access isolation

- Only `admin-api` holds `DATABASE_URL_PLATFORM`. It mounts only `/api/v1/platform/*`, and every route requires a `platform` session with TOTP verified in the session.
- Any request that reads a specific tenant's operational data:
  - requires the header `X-Access-Reason` (10–500 characters);
  - writes an `audit_logs` row (`actor_type='platform'`, `tenant_id` = target) **in the same transaction, before returning data**.
- `bc_platform` has `SELECT` on tenant tables but **no** write grants on loyalty tables. "No platform writes to visits and rewards" is therefore enforced by the database, not just by code.

### 5.10 Isolation tests (merge-blocking; details in §26)

1. **Catalog test:** every table with a `tenant_id` column has `relrowsecurity` and `relforcerowsecurity` true, and a policy named `tenant_isolation`. `tenants` has `tenant_self`.
2. **No-context test:** as `bc_app` with no context, `select count(*)` returns 0 for every RLS table, and inserts fail.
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
| `owner` | Tenant (at least one per tenant) | Password; TOTP optional, recommended |
| `manager` | Tenant | Password |
| `barber` | Tenant | Password |
| Customer | One card | Possession of the card link token |

Roles are fixed bundles of permission keys defined in `packages/contracts/permissions.ts`. **[V2]** A membership can additionally receive *grantable* permissions through `tenant_memberships.extra_permissions`, which only an owner can set and only from the grantable set. V1 mentioned "grantable" without a mechanism.

### 6.2 Tenant permission matrix

✓ = allowed. — = denied. *G* = grantable to a manager by an owner. *branch* = limited to the member's branches (an empty branch list means all branches).

| Permission key | Feature | Owner | Manager | Barber |
| --- | --- | --- | --- | --- |
| `analytics:read` | Dashboard KPIs and trends | ✓ | ✓ | — (own visits today only, from `visits:read`) |
| `analytics:staff` | Per-staff activity | ✓ | ✓ | — |
| `customers:read` | Search, profiles, histories, rewards | ✓ | ✓ | ✓ |
| `customers:create` | Register customers | ✓ | ✓ | ✓ |
| `customers:update` | Edit details | ✓ | ✓ | ✓ (audited) |
| `customers:deactivate` | Deactivate / reactivate | ✓ | ✓ | — |
| `customers:anonymize` | Irreversible erasure | ✓ (re-auth) | — | — |
| `customers:export` | CSV export | ✓ | *G* | — |
| `customers:rotate_credentials` | Regenerate QR / card link | ✓ | ✓ | ✓ (audited) |
| `qr:resolve` | Scan / identify | ✓ | ✓ | ✓ |
| `visits:create` | Confirm visits | ✓ | ✓ | ✓ *branch* |
| `visits:read` | Visit log | ✓ | ✓ | ✓ |
| `visits:void` | Void visits (cases A/B, §11.8) | ✓ | ✓ | own visit within the void window only [DEC-07] |
| `visits:void_settled` **[V2]** | Void affecting a settled cycle (case C write-off) | ✓ | ✓ | — |
| `rewards:redeem` | Redeem | ✓ | ✓ | ✓ *branch* |
| `rewards:cancel` | Cancel an available reward | ✓ | ✓ | — |
| `loyalty:read` | View program and versions | ✓ | ✓ | ✓ |
| `loyalty:manage` | Change rules, activate, pause | ✓ | *G* | — |
| `loyalty:adjust` **[V2]** | Manual credit adjustments (§11.9) | ✓ | *G* | — |
| `services:manage` | Service catalog | ✓ | ✓ | — |
| `branches:manage` | Branches | ✓ | — | — |
| `tenant:update` | Business info, branding, settings, notification settings | ✓ | — | — |
| `staff:read` | Staff list | ✓ | ✓ | — |
| `staff:manage` | Invite, suspend, remove | ✓ | ✓ (barbers only) | — |
| `staff:roles` | Change roles, grant extra permissions | ✓ | — | — |
| `wallet:resync` **[V2]** | Force a pass update | ✓ | ✓ | — |
| `audit:read` | Tenant audit log | ✓ | ✓ | — |
| `billing:read` | Subscription, invoices, payments | ✓ | — | — |
| `billing:manage` | Checkout, change plan, cancel, resume | ✓ (re-auth for cancel) | — | — |

**Changes from V1 [V2]:**

- `tenant:delete` is removed. A tenant ends through cancellation (`billing:manage`) and data export (`customers:export`); archiving and purging are platform actions.
- Wallet resync previously reused `customers:update`.

### 6.3 Platform permission matrix

| Permission key | Feature | Super Admin | Support | Billing Admin |
| --- | --- | --- | --- | --- |
| `platform:analytics` | Overview (revenue figures only with `platform:revenue`) | ✓ | ✓ | ✓ |
| `platform:revenue` | MRR, revenue analytics | ✓ | — | ✓ |
| `platform:tenants:read` | Tenant list and detail | ✓ | ✓ | ✓ |
| `platform:tenant_data:read` | Customers and visits of a tenant (reason required, masked phones) | ✓ | ✓ | — |
| `platform:tenants:status` | Suspend, reactivate, cancel, archive | ✓ | — | ✓ (billing reasons only) |
| `platform:approvals` | Request or approve two-person actions | ✓ | — | — |
| `platform:tenants:purge` | Execute an approved purge | ✓ | — | — |
| `platform:plans` | Plans and entitlements | ✓ | — | — |
| `platform:billing` | Subscriptions, invoices, manual payments, refunds, credit notes | ✓ | — | ✓ |
| `platform:support_actions` | Resend invitations, reset owner MFA (checklist), unlock accounts | ✓ | ✓ | — |
| `platform:users` | Platform users and roles | ✓ | — | — |
| `platform:audit` | Platform audit (support: tenant-scoped views; billing admin: billing actions) | ✓ | ✓ (scoped) | ✓ (scoped) |
| `platform:wallet_health` **[V2]** | Wallet health, dead-letter retry | ✓ | ✓ | — |
| `platform:config` | Platform settings, feature flags, certificate status | ✓ | — | — |

### 6.4 Enforcement rules

1. A permission check happens in route middleware. Services re-check resource-level rules: barber branch scope, the "own visit within window" rule for voids, and "manager may manage barbers only".
2. **Re-authentication** within 10 minutes is required for:
   - `customers:anonymize`, cancelling the subscription, changing roles to or from owner, granting extra permissions, and disabling MFA;
   - on `admin-api`: purge, refunds, role changes and plan price changes (TOTP).
3. **Last-owner rule:** changing or removing an owner takes the tenant row `FOR UPDATE` (L1, §10) and fails with `409 LAST_OWNER` if no other active owner would remain.
4. Tests generate the full role × permission matrix from `permissions.ts` and assert every cell against the API (§26).
5. **Support impersonation is not available in v1 [REQ-adjacent, V1 decision kept]:** platform staff never act as tenant users.

---

## 7. Database conventions and table catalog

### 7.1 Conventions

| Topic | Rule |
| --- | --- |
| Engine | PostgreSQL 17+ (16 acceptable; then UUIDv7 generated in the application) |
| Primary keys | `uuid`, UUIDv7 generated by the application (time-ordered, index-friendly); `uuidv7()` may be used on PostgreSQL 18 |
| Tenant keys | Every tenant-owned table has `tenant_id uuid not null`, `unique (tenant_id, id)`, composite FKs (§5.7) |
| Time | `timestamptz`, UTC. `created_at timestamptz not null default now()` on every table. `updated_at timestamptz not null default now()` on every **mutable** table, maintained by trigger `set_updated_at` |
| Append-only tables | No `updated_at`; trigger `reject_mutation` blocks UPDATE/DELETE (`bc_maintenance` retention functions disable the check through role membership, §9.1) |
| Money | `bigint` minor units with explicit `currency char(3)`. TND has 3 decimals: 1 TND = 1000 millimes. Never floating point |
| Text identifiers | `citext` for emails and slugs; E.164 for phones |
| Status columns | `text` + `check (status in (…))`; transitions validated in services |
| Deletion | Business records are never deleted by the application (no `DELETE` grant). Corrections are voids and cancellations. Retention deletes are done only by `bc_maintenance` functions (§8) |
| JSON | `jsonb` only for validated, schema-versioned blobs (`branding`, `settings`, `address`, snapshots); never for queried relational data |
| Naming | snake_case tables and columns; API uses camelCase; enums identical in both |

### 7.2 Table catalog (48 tables)

| # | Table | Category | RLS | Purpose |
| --- | --- | --- | --- | --- |
| 1 | `users` | Identity | G | Staff and platform login identities |
| 2 | `sessions` | Identity | G | Opaque, revocable sessions per surface |
| 3 | `auth_tokens` | Identity | G | Hashed single-use email-verification, password-reset and MFA-reset tokens |
| 4 | `platform_role_assignments` | Identity | G | Platform roles |
| 5 | `auth_events` **[V2]** | Identity / audit | G | Login, lockout, MFA and password events (no tenant) |
| 6 | `rate_limit_counters` **[V2]** | Infrastructure | G | Fixed-window rate limiting (V1 mentioned a Postgres limiter but no table) |
| 7 | `trial_grants` **[V2]** | Billing / abuse | G | One trial per owner email and per phone (hashed) |
| 8 | `tenants` | Tenant root | R | Barbershop: profile, status, branding, settings |
| 9 | `tenant_memberships` | Tenant | T | User ↔ tenant with role, status, extra permissions |
| 10 | `membership_branches` **[V2 DDL]** | Tenant | T | Branch scope for members |
| 11 | `invitations` **[V2 DDL]** | Tenant | T | Pending staff invitations |
| 12 | `branches` | Tenant | T | Locations (with coordinates for Apple pass relevance) |
| 13 | `services` | Tenant | T | Service catalog |
| 14 | `uploads` **[V2]** | Tenant | T | Uploaded logo objects and their validation state |
| 15 | `customers` | Tenant | T | Tenant-specific customer profile |
| 16 | `customer_credentials` | Tenant | T | Hashed card-link and QR credentials |
| 17 | `customer_consent_events` **[V2]** | Tenant | T | Append-only marketing consent history |
| 18 | `customer_exports` **[V2]** | Tenant | T | Async CSV export jobs (V1 referenced `/exports/:id` without a table) |
| 19 | `loyalty_programs` | Tenant | T | One program per tenant, pointing to its current version |
| 20 | `loyalty_program_versions` | Tenant | T | Immutable rule snapshots |
| 21 | `loyalty_program_version_services` | Tenant | T | Eligible services per version |
| 22 | `loyalty_cycles` | Tenant | T | Progress runs toward a reward (projection of the ledger) |
| 23 | `visits` | Tenant | T | Confirmed visits; voidable, never deleted |
| 24 | `visit_services` | Tenant | T | Services performed per visit |
| 25 | `loyalty_ledger_entries` **[V2]** | Tenant | T | Authoritative, immutable credit movements |
| 26 | `loyalty_recalculations` **[V2]** | Tenant | T | One row per tail replay (groups ledger entries and reward changes) |
| 27 | `rewards` | Tenant | T | One per completed cycle |
| 28 | `idempotency_keys` | Tenant | T | Replayable responses for mutating requests |
| 29 | `wallet_provider_objects` | Wallet | T | Per-tenant provider resources (Google Loyalty Class) |
| 30 | `wallet_passes` | Wallet | T | One pass per customer per provider |
| 31 | `wallet_devices` | Wallet | G | Apple devices and push tokens |
| 32 | `wallet_registrations` | Wallet | T | Device ↔ pass |
| 33 | `wallet_update_logs` | Wallet | T | Append-only log of provider update attempts |
| 34 | `plans` | Billing | G | Sellable plans and prices |
| 35 | `plan_entitlements` | Billing | G | Entitlement values per plan |
| 36 | `subscriptions` | Billing | T | Tenant plan, period, status |
| 37 | `invoice_number_series` **[V2]** | Billing | G | Gapless numbering counters |
| 38 | `invoices` | Billing | T | Invoices and credit notes |
| 39 | `invoice_lines` **[V2 DDL]** | Billing | T | Line items |
| 40 | `payments` | Billing | T | Manual and gateway payments |
| 41 | `refunds` **[V2]** | Billing | T | Refunds linked to credit notes |
| 42 | `payment_events` | Billing | G | Raw provider notifications |
| 43 | `usage_records` | Billing | T | Daily usage snapshots |
| 44 | `notifications` **[V2 DDL]** | Messaging | T | Outbound message log with consent result |
| 45 | `platform_settings` **[V2]** | Platform | G | Configuration and feature flags |
| 46 | `platform_approvals` **[V2]** | Platform | G | Two-person approvals (purge) |
| 47 | `platform_daily_metrics` **[V2]** | Platform | G | Daily MRR, churn and count snapshots |
| 48 | `audit_logs` | Audit | T | Append-only security and money audit trail |

Deliberately **not** included in v1: a cross-shop "person" table, per-tenant role tables, an analytics warehouse, and an outbox table (pg-boss transactional enqueue is used; outbox is the fallback if the Phase 1 spike fails, §18.6).

---

## 8. Data retention, deletion and anonymization

| Data | Retention | Mechanism |
| --- | --- | --- |
| Active tenant data | Life of the subscription | — |
| Cancelled tenant | Read-only 30 days → `archived` | Status job (§14) |
| Archived tenant | 90 days, then operational data purged after two-person approval | `purge_tenant_operational_data` (owned by `bc_maintenance`, executable by `bc_platform`): deletes customers, credentials, loyalty, wallet, notifications, uploads, exports, memberships, branches and services in dependency order, and sets `tenants.purged_at`. Keeps the `tenants` row with name/legal name, plus invoices, invoice lines, payments, refunds, subscriptions and audit logs (accounting) |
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

-- Append-only guard. Retention deletes run as bc_maintenance, which is exempt.
create function reject_mutation() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_has_role(current_user, 'bc_maintenance', 'USAGE') then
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

### 9.3 `0003_tenancy.sql`

```sql
create table tenants (
  id                uuid primary key,
  slug              citext not null unique check (slug ~ '^[a-z0-9](-?[a-z0-9]){2,39}$'),
  name              text not null check (length(name) between 2 and 80),
  legal_name        text check (length(legal_name) <= 160),
  tax_identifier    text check (length(tax_identifier) <= 40),     -- matricule fiscal [EXT-05]
  billing_email     citext,
  status            text not null default 'pending'
                    check (status in ('pending','trial','active','past_due','suspended','cancelled','archived')),
  status_changed_at timestamptz not null default now(),
  trial_ends_at     timestamptz,
  grace_ends_at     timestamptz,
  cancelled_at      timestamptz,
  archived_at       timestamptz,
  purged_at         timestamptz,
  country_code      char(2) not null default 'TN',
  timezone          text not null default 'Africa/Tunis',
  locale            text not null default 'fr' check (locale in ('fr','ar','en')),
  phone_e164        text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  address           jsonb,                                         -- {line1, line2, city, postalCode, governorate}
  branding          jsonb not null default '{}'::jsonb,            -- {logoUploadId, primaryColor, foregroundColor, labelColor}
  settings          jsonb not null default '{}'::jsonb,            -- §14.5, Zod-validated, schemaVersion field
  onboarding_step   text not null default 'business_details'
                    check (onboarding_step in ('business_details','plan','loyalty_rules','staff','activate','done')),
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
create index tenants_status on tenants (status);

create table tenant_memberships (
  id                uuid primary key,
  tenant_id         uuid not null references tenants(id),
  user_id           uuid not null references users(id),
  role              text not null check (role in ('owner','manager','barber')),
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

create table branches (
  id         uuid primary key,
  tenant_id  uuid not null references tenants(id),
  name       text not null check (length(name) between 1 and 80),
  address    jsonb,
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  latitude   numeric(9,6) check (latitude  between -90  and 90),
  longitude  numeric(9,6) check (longitude between -180 and 180),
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
  role                     text not null check (role in ('owner','manager','barber')),
  branch_ids               uuid[] not null default '{}',   -- validated at acceptance via membership_branches FKs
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

create table services (
  id            uuid primary key,
  tenant_id     uuid not null references tenants(id),
  name          text not null check (length(name) between 1 and 80),
  price_minor   bigint check (price_minor >= 0),            -- display only, tenant currency
  display_order int not null default 0,
  status        text not null default 'active' check (status in ('active','archived')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
select enable_tenant_rls('services'); select attach_updated_at('services');

create table uploads (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  purpose                  text not null check (purpose in ('tenant_logo')),
  object_key               text not null unique,
  content_type             text not null check (content_type in ('image/png','image/jpeg','image/webp')),
  size_bytes               int  not null check (size_bytes between 1 and 1048576),
  status                   text not null default 'pending' check (status in ('pending','ready','rejected')),
  rejection_reason         text,
  processed_object_key     text,                             -- re-encoded PNG variants
  created_by_membership_id uuid not null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'rejected') = (rejection_reason is not null))
);
select enable_tenant_rls('uploads'); select attach_updated_at('uploads');

-- v_member_profiles: §5.5; resolve_membership(s), resolve_invitation: §5.6
```

### 9.4 `0004_audit.sql`

```sql
create table audit_logs (
  id                  uuid not null,
  tenant_id           uuid,                                    -- null only for platform-wide events (bc_platform)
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
-- partitions: create_audit_partitions(3) here and monthly by cron; bc_app has no grants on partitions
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

### 9.6 `0006_customers.sql` (Phase 4)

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

### 9.7 `0007_loyalty_programs.sql` (Phase 5)

```sql
create table loyalty_programs (
  id                 uuid primary key,
  tenant_id          uuid not null unique references tenants(id),        -- one program per tenant (v1)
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

create table loyalty_program_versions (
  id                         uuid primary key,
  tenant_id                  uuid not null,
  program_id                 uuid not null,
  version_no                 int  not null check (version_no >= 1),
  required_credits           int  not null check (required_credits between 1 and 100),
  reward_name                text not null check (length(reward_name) between 1 and 80),
  reward_description         text check (length(reward_description) <= 500),
  reward_validity_days       int  check (reward_validity_days between 1 and 730),     -- null = never expires
  min_minutes_between_visits int  not null default 240 check (min_minutes_between_visits between 0 and 10080),
  all_services_eligible      boolean not null default false,
  created_by_membership_id   uuid not null,
  created_at                 timestamptz not null default now(),
  unique (tenant_id, id),
  unique (program_id, version_no),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('loyalty_program_versions'); select make_append_only('loyalty_program_versions');

alter table loyalty_programs add foreign key (tenant_id, current_version_id)
  references loyalty_program_versions (tenant_id, id) deferrable initially deferred;

create table loyalty_program_version_services (
  tenant_id          uuid not null,
  program_version_id uuid not null,
  service_id         uuid not null,
  credits            int  not null default 1 check (credits = 1),   -- weights > 1 reserved [DEC-08]
  created_at         timestamptz not null default now(),
  primary key (program_version_id, service_id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);
select enable_tenant_rls('loyalty_program_version_services'); select make_append_only('loyalty_program_version_services');
```

### 9.8 `0008_loyalty_core.sql` (Phase 5) [V2: ledger, corrected constraints]

```sql
create table loyalty_recalculations (
  id                    uuid primary key,
  tenant_id             uuid not null,
  customer_id           uuid not null,
  trigger_type          text not null check (trigger_type in ('visit_void')),
  trigger_visit_id      uuid not null,
  actor_membership_id   uuid not null,
  cycles_superseded     int  not null check (cycles_superseded >= 1),
  rewards_cancelled     int  not null check (rewards_cancelled >= 0),
  rewards_issued        int  not null check (rewards_issued >= 0),
  created_at            timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id)
  -- trigger_visit_id FK added after visits exists (below)
);
select enable_tenant_rls('loyalty_recalculations'); select make_append_only('loyalty_recalculations');

create table loyalty_cycles (
  id                             uuid primary key,
  tenant_id                      uuid not null,
  customer_id                    uuid not null,
  program_version_id             uuid not null,
  sequence_no                    int  not null check (sequence_no >= 1),
  required_credits               int  not null check (required_credits between 1 and 100),   -- snapshot of version
  earned_credits                 int  not null default 0 check (earned_credits >= 0),         -- PROJECTION of ledger
  status                         text not null default 'active' check (status in ('active','completed','superseded')),
  started_at                     timestamptz not null,
  completed_at                   timestamptz,
  superseded_at                  timestamptz,
  superseded_by_recalculation_id uuid,
  replaces_cycle_id              uuid,                                    -- rebuilt cycle → superseded original
  created_at                     timestamptz not null default now(),
  updated_at                     timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, superseded_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, replaces_cycle_id) references loyalty_cycles (tenant_id, id),
  check (status <> 'active'     or (completed_at is null and earned_credits < required_credits)),
  check (status <> 'completed'  or (completed_at is not null and earned_credits = required_credits)),
  check ((status = 'superseded') = (superseded_at is not null and superseded_by_recalculation_id is not null)),
  check (status <> 'superseded' or earned_credits = 0)
);
select enable_tenant_rls('loyalty_cycles'); select attach_updated_at('loyalty_cycles');
create unique index cycles_one_active on loyalty_cycles (tenant_id, customer_id) where status = 'active';
create unique index cycles_live_seq   on loyalty_cycles (tenant_id, customer_id, sequence_no) where status <> 'superseded';
create index cycles_customer          on loyalty_cycles (tenant_id, customer_id, sequence_no);

create table visits (
  id                        uuid primary key,
  tenant_id                 uuid not null,
  customer_id               uuid not null,
  cycle_id                  uuid,               -- current assignment (projection; changes only on recalculation)
  branch_id                 uuid not null,
  recorded_by_membership_id uuid not null,
  credits                   int  not null check (credits in (0,1)),
  source                    text not null check (source in ('qr_scan','manual_search')),
  occurred_at               timestamptz not null,
  status                    text not null default 'confirmed' check (status in ('confirmed','voided')),
  void_effect               text check (void_effect in ('no_credit','reversed','recalculated','written_off_settled')),
  voided_at                 timestamptz,
  voided_by_membership_id   uuid,
  void_reason               text check (length(void_reason) between 3 and 500),
  cooldown_overridden       boolean not null default false,
  cooldown_override_reason  text check (length(cooldown_override_reason) between 3 and 500),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, recorded_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, voided_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'voided') = (voided_at is not null and voided_by_membership_id is not null
                                and void_reason is not null and void_effect is not null)),
  check (cycle_id is not null or credits = 0),
  check (void_effect <> 'no_credit' or credits = 0),
  check (cooldown_overridden = (cooldown_override_reason is not null))
);
select enable_tenant_rls('visits'); select attach_updated_at('visits');
create index visits_customer on visits (tenant_id, customer_id, occurred_at desc);
create index visits_timeline on visits (tenant_id, occurred_at desc);
create index visits_cycle    on visits (tenant_id, cycle_id) where status = 'confirmed';
create index visits_staff    on visits (tenant_id, recorded_by_membership_id, occurred_at desc);
create index visits_branch   on visits (tenant_id, branch_id, occurred_at desc);

alter table loyalty_recalculations add foreign key (tenant_id, trigger_visit_id) references visits (tenant_id, id);

create table visit_services (
  tenant_id  uuid not null,
  visit_id   uuid not null,
  service_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (visit_id, service_id),
  foreign key (tenant_id, visit_id)   references visits (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);
select enable_tenant_rls('visit_services'); select make_append_only('visit_services');
create index visit_services_service on visit_services (tenant_id, service_id);

create table loyalty_ledger_entries (
  id                   uuid primary key,
  tenant_id            uuid not null,
  customer_id          uuid not null,
  cycle_id             uuid not null,
  entry_type           text not null check (entry_type in
                         ('visit_credit','visit_reversal','manual_adjustment','recalc_reversal','recalc_rebook')),
  credits              int  not null check (credits <> 0 and credits between -100 and 100),
  visit_id             uuid,                 -- source visit (visit_* and recalc_* of a visit)
  origin_entry_id      uuid,                 -- entry being reversed / rebooked (null for visit_credit, manual_adjustment)
  source_adjustment_id uuid,                 -- original manual_adjustment entry for recalc_* of an adjustment
  adjustment_group_id  uuid,                 -- groups split manual adjustments
  adjustment_kind      text check (adjustment_kind in ('goodwill','correction','migration')),
  recalculation_id     uuid,
  reason               text check (length(reason) <= 500),
  actor_type           text not null check (actor_type in ('user','system')),
  actor_membership_id  uuid,
  effective_at         timestamptz not null,  -- business time used for replay ordering
  created_at           timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, visit_id) references visits (tenant_id, id),
  foreign key (tenant_id, origin_entry_id) references loyalty_ledger_entries (tenant_id, id),
  foreign key (tenant_id, source_adjustment_id) references loyalty_ledger_entries (tenant_id, id),
  foreign key (tenant_id, recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id),
  check (entry_type <> 'visit_credit'      or (visit_id is not null and credits > 0 and origin_entry_id is null and recalculation_id is null)),
  check (entry_type <> 'visit_reversal'    or (visit_id is not null and credits < 0 and origin_entry_id is not null)),
  check (entry_type <> 'manual_adjustment' or (visit_id is null and origin_entry_id is null and adjustment_kind is not null
                                               and adjustment_group_id is not null and length(reason) >= 10
                                               and actor_type = 'user' and actor_membership_id is not null)),
  check (entry_type not in ('recalc_reversal','recalc_rebook') or (recalculation_id is not null and origin_entry_id is not null
                                               and (visit_id is not null) <> (source_adjustment_id is not null))),
  check (entry_type <> 'recalc_reversal' or credits < 0),
  check (entry_type <> 'recalc_rebook'   or credits > 0),
  check (actor_type <> 'user' or actor_membership_id is not null)
);
select enable_tenant_rls('loyalty_ledger_entries'); select make_append_only('loyalty_ledger_entries');
create unique index ledger_one_credit_per_visit   on loyalty_ledger_entries (visit_id) where entry_type = 'visit_credit';
create unique index ledger_one_reversal_per_visit on loyalty_ledger_entries (visit_id) where entry_type = 'visit_reversal';
create index ledger_cycle    on loyalty_ledger_entries (tenant_id, cycle_id);
create index ledger_customer on loyalty_ledger_entries (tenant_id, customer_id, created_at);

create table rewards (
  id                             uuid primary key,
  tenant_id                      uuid not null,
  customer_id                    uuid not null,
  cycle_id                       uuid not null unique,       -- exactly one reward per cycle
  program_version_id             uuid not null,
  name                           text not null,              -- snapshot
  description                    text,
  status                         text not null default 'available'
                                 check (status in ('available','redeemed','expired','cancelled')),
  issued_at                      timestamptz not null,       -- business time of cycle completion
  expires_at                     timestamptz,
  issued_by_recalculation_id     uuid,
  redeemed_at                    timestamptz,
  redeemed_by_membership_id      uuid,
  redeemed_branch_id             uuid,
  expired_at                     timestamptz,
  cancelled_at                   timestamptz,
  cancel_kind                    text check (cancel_kind in ('staff','recalculation')),
  cancel_reason                  text check (length(cancel_reason) between 3 and 500),
  cancelled_by_membership_id     uuid,
  cancelled_by_recalculation_id  uuid,
  created_at                     timestamptz not null default now(),
  updated_at                     timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, cycle_id) references loyalty_cycles (tenant_id, id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, redeemed_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, redeemed_branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, cancelled_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, issued_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
  foreign key (tenant_id, cancelled_by_recalculation_id) references loyalty_recalculations (tenant_id, id),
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
  endpoint        text  not null,                 -- 'POST /visits'
  request_hash    bytea not null,                 -- sha256(endpoint + canonical JSON body + path params)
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

**Database-enforced loyalty invariants [V2]:**

```sql
-- 1. A cycle's earned_credits always equals the sum of its ledger entries (checked at COMMIT).
create function assert_cycle_balanced() returns trigger language plpgsql as $$
declare v_cycle uuid; v_earned int; v_sum int;
begin
  v_cycle := case when tg_table_name = 'loyalty_cycles' then new.id else new.cycle_id end;
  select earned_credits into v_earned from loyalty_cycles where tenant_id = new.tenant_id and id = v_cycle;
  select coalesce(sum(credits), 0) into v_sum
    from loyalty_ledger_entries where tenant_id = new.tenant_id and cycle_id = v_cycle;
  if v_earned is distinct from v_sum then
    raise exception 'cycle % unbalanced: earned=% ledger=%', v_cycle, v_earned, v_sum using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger cycles_balanced after insert or update of earned_credits on loyalty_cycles
  deferrable initially deferred for each row execute function assert_cycle_balanced();
create constraint trigger ledger_balanced after insert on loyalty_ledger_entries
  deferrable initially deferred for each row execute function assert_cycle_balanced();

-- 2. Every completed cycle has exactly one reward (checked at COMMIT).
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
```

These triggers run as the invoking role (`bc_app`) under the same tenant context, so RLS does not hide the rows they check. Displayed progress therefore **cannot** be edited directly: any `UPDATE loyalty_cycles SET earned_credits` without matching ledger entries fails at commit.

### 9.9 `0009_jobs.sql`

pg-boss creates and migrates its own schema (`pgboss`) on first start. This migration creates the schema owned by `bc_owner` and grants `bc_app` the privileges pg-boss requires. It also grants `bc_platform` the privileges needed to **send** jobs, plus to consume the `platform.*` queues that `admin-api` processes. pg-boss runs with `migrate: false` in application processes; its schema migrations run in the pre-deploy step as `bc_owner`.

### 9.10 `0010_wallet.sql` (Phase 7)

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
  metric      text not null check (metric in ('customers','staff','branches','visits','wallet_passes')),
  value       int  not null check (value >= 0),
  recorded_on date not null,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, metric, recorded_on)
);
select enable_tenant_rls('usage_records');

-- resolve_payment_reference: §5.6
```

### 9.12 `0012_notifications_platform.sql` (Phases 9–10)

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

## 11. Loyalty engine and ledger

### 11.1 Terminology

| Term | Definition |
| --- | --- |
| Credit | One unit of loyalty progress. In v1 an eligible visit earns exactly 1 credit [DEC-08] |
| Program version | Immutable rule snapshot: required credits, reward, validity, cooldown, eligible services |
| Cycle | One run toward a reward, pinned to the program version current when it opened. Status `active` → `completed`, or `superseded` by a recalculation |
| Settled cycle | A completed cycle whose reward is `redeemed`, `expired`, or `cancelled` with `cancel_kind = 'staff'`. Settled history is never rewritten |
| Ledger entry | Immutable row that adds or removes credits on one cycle: `visit_credit`, `visit_reversal`, `manual_adjustment`, `recalc_reversal`, `recalc_rebook` |
| Recalculation | Deterministic replay of the unsettled tail of cycles after a visit void (case B) |
| Write-off | Voiding a visit whose credit was consumed by settled history. The visit is voided, the credit stays and is explicitly marked `written_off_settled` |

### 11.2 Source of truth [V2]

- **`loyalty_ledger_entries` is the only authoritative record of credits.** It is append-only.
- `loyalty_cycles.earned_credits` and `visits.cycle_id` are **projections** maintained by the engine in the same transaction as the ledger entries.
- The deferred constraint trigger (§9.8) makes a mismatched projection impossible to commit.
- There is no API, service method or permission that sets displayed progress directly. Progress changes only through ledger entries: visits, voids, recalculations and manual adjustments.

### 11.3 Binding rules

1. Rule changes create program version *n+1*. A cycle keeps the version it opened with until it completes or is superseded.
2. A customer has at most one active cycle. The first cycle opens at the customer's first credit. When a cycle completes, the next cycle opens **immediately** with the program's current version at that moment.
3. A confirmed visit earns `credits = 1` if the program is `active` and at least one of its services is eligible under the **active cycle's** version. Otherwise it earns `credits = 0`, has no `cycle_id` and no ledger entry, but is still recorded.
4. A cycle completes exactly when `earned_credits = required_credits`. It issues exactly one reward, with name, description and validity snapshotted from the cycle's version. `issued_at` is the completion business time and `expires_at = issued_at + reward_validity_days` (NULL = never expires).
5. Rewards are independent of cycle progress. A customer may hold several available rewards while progressing.
6. **Cooldown:** a second *credited* visit within `min_minutes_between_visits` (from the current program version) of the last credited, confirmed visit is rejected. Owners and managers may override with a reason (`cooldown_overridden`).
7. Visits, rewards and ledger entries are never deleted. Corrections are voids, cancellations and adjustments, each with an actor, a reason and an audit row.
8. A paused program still records visits (`credits = 0`), still allows redemption of existing rewards, and keeps the active cycle unchanged.

### 11.4 Invariants

| # | Invariant | Enforced by |
| --- | --- | --- |
| I1 | For every cycle: `earned_credits = Σ ledger.credits` of that cycle | Deferred constraint trigger (commit-time) |
| I2 | At most one `active` cycle per customer | Partial unique index |
| I3 | Every `completed` cycle has exactly one reward; no cycle has two | `rewards.cycle_id` unique + deferred trigger |
| I4 | `active`: 0 ≤ earned < required; `completed`: earned = required; `superseded`: earned = 0 | Check constraints |
| I5 | For every credited visit: Σ ledger.credits referencing it = `credits` if `status = 'confirmed'` or `void_effect = 'written_off_settled'`, else 0 | Nightly reconciliation + property tests |
| I6 | For every manual adjustment entry *e*: credits(*e*) + Σ `recalc_*` entries with `source_adjustment_id = e.id` ∈ {0, credits(*e*)}, and = credits(*e*) iff its last rebook is in a non-superseded cycle | Reconciliation + property tests |
| I7 | For every customer: Σ ledger.credits = Σ earned over non-superseded cycles | Follows from I1 + I4 |
| I8 | Rewards of superseded cycles are `cancelled` with `cancel_kind = 'recalculation'` or were already settled (impossible by case rules) | Reconciliation |
| I9 | Reward transitions are only `available` → `redeemed`, `expired` or `cancelled`; terminal states never change | Trigger `rewards_guard_transition` + service |
| I10 | Live (non-superseded) cycle sequence numbers per customer are exactly 1..n | Partial unique index + reconciliation |
| I11 | `visits.cycle_id` equals the cycle of the latest positive ledger entry for that visit (credited visits) | Reconciliation |
| I12 | No settled cycle's ledger, counters or reward ever change after it became settled | Case rules (§11.8) + property tests |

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

### 11.5 Pure engine API

```ts
// modules/loyalty/engine.ts — pure, no I/O, 100% unit-tested
interface VersionRules { id: string; requiredCredits: number; rewardName: string; rewardDescription?: string;
  rewardValidityDays: number | null; minMinutesBetweenVisits: number;
  allServicesEligible: boolean; eligibleServiceIds: ReadonlySet<string>; }
interface CycleState { id: string; sequenceNo: number; versionId: string; required: number; earned: number;
  status: 'active' | 'completed' | 'superseded'; startedAt: Date; }
interface CreditFact { sourceKind: 'visit' | 'adjustment'; sourceId: string; originEntryId: string;
  credits: number; effectiveAt: Date; }

creditsForVisit(programActive: boolean, cycleVersion: VersionRules, serviceIds: string[]): 0 | 1;
cooldownUntil(lastCreditedAt: Date | null, current: VersionRules): Date | null;
allocateCredits(cycle: CycleState, credits: number, next: () => VersionRules, at: Date): AllocationPlan;
  // splits credits across the active cycle and newly opened cycles; returns entries, completions, rewards
rewardFor(cycle: CycleState, version: VersionRules, completedAt: Date): RewardDraft;  // expiresAt computed
classifyVoid(visit, liveCycles, rewardsByCycle): 'no_credit' | 'A' | 'B' | 'C';
replayTail(facts: CreditFact[], versions: VersionRules[], fallback: VersionRules,
           firstSequenceNo: number, firstStartedAt: Date, now: Date): ReplayPlan;
checkInvariants(snapshot: CustomerLoyaltySnapshot): InvariantViolation[];   // used by tests + reconciliation
```

### 11.6 T1 — Record visit

```text
recordVisit(ctx, {customerId, branchId, serviceIds[], source, cooldownOverride?}, idemKey):
  withTenantTx(ctx):
    claimIdempotency(…)                                                  -- L0
    tenant = SELECT status FROM tenants WHERE id = :tenant FOR KEY SHARE  -- L1
    if tenant.status not in ('trial','active','past_due'):  return rejected 403 TENANT_STATUS_BLOCKED
    cust = SELECT … FROM customers WHERE id = :customerId FOR NO KEY UPDATE   -- L2
    if cust is null:                       return rejected 404 CUSTOMER_NOT_FOUND
    if cust.status <> 'active':            return rejected 409 CUSTOMER_INACTIVE
    validate branch active; if role = barber and member has branches: branch ∈ member branches
                                           else rejected 403 BRANCH_NOT_ALLOWED
    services = SELECT id FROM services WHERE id = ANY(:serviceIds) AND status = 'active'
    if count != count(distinct serviceIds): return rejected 422 SERVICE_INVALID
    program = SELECT status, current_version_id FROM loyalty_programs           -- no lock (versions immutable)
    current = load version(program.current_version_id)
    cycle   = SELECT … FROM loyalty_cycles WHERE customer AND status='active' FOR NO KEY UPDATE   -- L3
    cycleVersion = cycle ? load version(cycle.program_version_id) : current
    credits = engine.creditsForVisit(program.status = 'active', cycleVersion, serviceIds)
    if credits > 0:
      last = SELECT max(occurred_at) FROM visits WHERE customer AND status='confirmed' AND credits > 0
      until = engine.cooldownUntil(last, current)
      if until > :now and not cooldownOverride:  return rejected 409 LOYALTY_COOLDOWN_ACTIVE {until}
      if cooldownOverride and role = barber:       return rejected 403 FORBIDDEN
      if cycle is null: cycle = INSERT loyalty_cycles(seq = 1 + max live seq, version = current, required, earned 0,
                                                       status 'active', started_at :now)
    visit = INSERT visits(cycle_id = credits > 0 ? cycle.id : null, credits, occurred_at :now, cooldown fields…)
    INSERT visit_services(…)
    if credits > 0:
      plan = engine.allocateCredits(cycle, 1, next = () => current, :now)
      INSERT loyalty_ledger_entries(visit_credit, +1, cycle, visit, effective_at :now, actor user)
      UPDATE loyalty_cycles SET earned_credits = earned_credits + 1 [, status='completed', completed_at=:now]
      if plan.completed:
        reward = INSERT rewards(engine.rewardFor(cycle, cycleVersion, :now))           -- L5 (new row)
        INSERT loyalty_cycles(next seq, version = current, status 'active', started_at :now)
    UPDATE customers SET last_visit_at = :now
    audit('visit.created' [, 'visit.cooldown_overridden'] [, 'reward.issued'])
    enqueue('wallet.customer_changed', {tenantId, customerId}) ; if reward: enqueue('notify.reward_unlocked', {tenantId, rewardId})
    return ok 201 {visit, progress {earned, required, cycleId}, rewardIssued?, nextCycle?}   -- saved as idempotent response
```

### 11.7 T2 — Redeem reward (commit-then-reject) [V2]

V1 updated the reward to `expired` and then raised an exception in the same transaction. That rolled back the update, so the reward stayed `available` and every retry repeated the work. V2 returns an `Outcome` and commits.

```text
redeemReward(ctx, rewardId, {branchId}, idemKey):
  withTenantTx(ctx):
    claimIdempotency(…)                                                     -- L0
    tenant FOR KEY SHARE; if status not in ('trial','active','past_due','suspended'): rejected 403 TENANT_STATUS_BLOCKED
    r0 = SELECT customer_id FROM rewards WHERE id = :rewardId                -- no lock; RLS hides other tenants
    if r0 is null: return rejected 404 REWARD_NOT_FOUND
    cust = SELECT status FROM customers WHERE id = r0.customer_id FOR NO KEY UPDATE   -- L2
    if cust.status <> 'active': return rejected 409 CUSTOMER_INACTIVE
    validate branch (as T1)
    r = UPDATE rewards SET status='redeemed', redeemed_at=:now, redeemed_by_membership_id=:me, redeemed_branch_id=:branch
        WHERE id=:rewardId AND status='available' AND (expires_at IS NULL OR expires_at > :now)
        RETURNING *                                                          -- L5
    if r:
      audit('reward.redeemed'); enqueue('wallet.customer_changed')
      return ok 200 {reward}
    cur = SELECT status, expires_at FROM rewards WHERE id=:rewardId FOR NO KEY UPDATE
    if cur.status = 'available' and cur.expires_at <= :now:
      UPDATE rewards SET status='expired', expired_at=:now WHERE id=:rewardId AND status='available'
      audit('reward.expired', {trigger: 'redemption_attempt'}); enqueue('wallet.customer_changed')
      return rejected 410 REWARD_EXPIRED {expiredAt: :now, expiresAt: cur.expires_at}   -- transaction COMMITS
    return rejected 409 REWARD_NOT_AVAILABLE {status: cur.status}
```

| Situation | DB effect (committed) | HTTP response | Replay with same key |
| --- | --- | --- | --- |
| Available, not expired | `redeemed` | `200` reward | Same `200` |
| Available but past `expires_at` | `expired`, `expired_at` set, wallet job queued | `410 REWARD_EXPIRED` | Same `410`, no further writes |
| Already redeemed/expired/cancelled | None | `409 REWARD_NOT_AVAILABLE {status}` | Same `409` |
| Two concurrent redemptions | One `redeemed` | `200` and `409` | — |

### 11.8 T3 — Void visit and deterministic correction [V2]

**Case classification** (computed under the L2/L3/L4/L5 locks):

| Case | Condition | Effect | `void_effect` | Permission |
| --- | --- | --- | --- | --- |
| NC | `visit.credits = 0` | Visit voided; nothing else | `no_credit` | `visits:void` |
| A | Visit's cycle is `active` | `visit_reversal` (−1) on that cycle; earned −1 | `reversed` | `visits:void` |
| B | Visit's cycle is `completed`, and **no** live cycle from it onward is settled | Recalculation of the tail (below); at most one available reward disappears | `recalculated` | `visits:void` |
| C | Visit's cycle, or any later live cycle, is settled | Visit voided; **no ledger change**; counters and rewards unchanged; credit explicitly written off | `written_off_settled` | `visits:void_settled` **and** `acknowledgeSettled: true` |

The request field is `acknowledgeSettled` everywhere: API, DTO, service and audit. The rejection code is `409 VOID_AFFECTS_SETTLED_CYCLE`. V1 mixed `acknowledgeRedeemed`, `acknowledgeSettled` and `REWARD_ALREADY_REDEEMED_IN_CYCLE`.

**Why case C writes off instead of rewriting:**

- The settled reward was already consumed or expired. Changing its cycle would silently rewrite settled business history (rule 7, D-09).
- The ledger therefore keeps the original credit. The visit records `void_effect = 'written_off_settled'`, and invariant I5 explicitly counts that credit.
- The owner sees write-offs in the reconciliation report (§11.13).
- If the owner wants the customer to "repay" the credit, they post a separate, explicit negative manual adjustment (§11.9). The engine never does it silently [DEC-06].

```text
voidVisit(ctx, visitId, {reason, acknowledgeSettled = false}, idemKey):
  withTenantTx(ctx):
    claimIdempotency(…)                                              -- L0
    tenant FOR KEY SHARE; policy 'operate' (trial/active/past_due)   -- L1
    v0 = SELECT customer_id FROM visits WHERE id = :visitId          -- NO lock
    if v0 is null: return rejected 404 VISIT_NOT_FOUND
    SELECT 1 FROM customers WHERE id = v0.customer_id FOR NO KEY UPDATE           -- L2 customer mutex
    live = SELECT * FROM loyalty_cycles WHERE customer AND status <> 'superseded'
           ORDER BY sequence_no FOR NO KEY UPDATE                                 -- L3
    v = SELECT * FROM visits WHERE id = :visitId FOR NO KEY UPDATE                -- L4 (re-validate under mutex)
    if v.status = 'voided': return rejected 409 VISIT_ALREADY_VOIDED
    if role = barber and (v.recorded_by <> me or :now - v.created_at > voidWindow): return rejected 403 FORBIDDEN
    rewards = SELECT * FROM rewards WHERE cycle_id = ANY(live ids) ORDER BY id FOR NO KEY UPDATE   -- L5
    case = engine.classifyVoid(v, live, rewards)
    if case = 'C':
      if not has('visits:void_settled'): return rejected 403 FORBIDDEN
      if not acknowledgeSettled: return rejected 409 VOID_AFFECTS_SETTLED_CYCLE {settledRewardIds}   -- nothing written
    UPDATE visits SET status='voided', voided_at=:now, voided_by_membership_id=:me, void_reason=:reason,
                      void_effect = {NC:'no_credit', A:'reversed', B:'recalculated', C:'written_off_settled'}[case]
    case A:
      e = latest positive ledger entry of v (visit_credit or recalc_rebook) in v.cycle_id
      INSERT ledger(visit_reversal, −v.credits, cycle v.cycle_id, visit v, origin e, effective_at :now)
      UPDATE loyalty_cycles SET earned_credits = earned_credits − v.credits WHERE id = v.cycle_id
    case B: recalculate(…) (below)
    audit('visit.voided', {case, reason, cyclesSuperseded?, rewardsCancelled?, rewardsIssued?})
    if case in (A, B): enqueue('wallet.customer_changed')
    return ok 200 {visit, effect, progress, recalculation?}
```

**Recalculation (case B):**

```text
recalculate(tx, customer, v, live, rewards):
  K    = live cycle with id = v.cycle_id
  tail = live cycles with sequence_no >= K.sequence_no (ascending), all unsettled by classification
  -- 0. read the tail's ledger facts and compute the replay plan IN MEMORY first (steps 3 and 5 below are pure),
  --    so the append-only recalculation row can be inserted with final counts before any entry references it
  rc   = INSERT loyalty_recalculations(trigger visit v, actor me, cycles_superseded, rewards_cancelled, rewards_issued)
  -- 1. reverse the voided visit's credit
  INSERT ledger(visit_reversal, −v.credits, cycle K, visit v, origin = v's latest positive entry, recalculation rc)
  -- 2. cancel the tail's available rewards (ALL required columns)                      [V2 fix for V1 defect A]
  UPDATE rewards SET status='cancelled', cancelled_at=:now, cancel_kind='recalculation',
                     cancel_reason='Recalculated after visit void', cancelled_by_membership_id=:me,
                     cancelled_by_recalculation_id=rc.id
   WHERE tenant_id=:tenant AND cycle_id = ANY(tail ids) AND status='available'
  -- 3. collect remaining positive balances per source in the tail
  facts = SELECT source (visit_id | source_adjustment or own id), sum(credits) AS net, min(effective_at)
            FROM ledger WHERE cycle_id = ANY(tail ids) GROUP BY source HAVING sum(credits) > 0
           ORDER BY effective_at, source_id
  -- 4. zero the tail
  for each tail cycle C, for each source with net > 0 in C:
      INSERT ledger(recalc_reversal, −net, cycle C, source ref, origin = latest positive entry of source in C, recalculation rc)
  UPDATE loyalty_cycles SET status='superseded', superseded_at=:now, superseded_by_recalculation_id=rc.id, earned_credits=0
   WHERE id = ANY(tail ids)
  -- 5. rebuild deterministically
  plan = engine.replayTail(facts, versions = [version of each tail cycle in order],
                           fallback = current program version, firstSequenceNo = K.sequence_no,
                           firstStartedAt = K.started_at, now = :now)
  for each planned cycle P (ascending sequence):
      INSERT loyalty_cycles(P.seq, P.version, P.required, P.earned, P.status, P.startedAt, P.completedAt,
                            replaces_cycle_id = superseded cycle with the same sequence_no, if any)
      for each allocation in P: INSERT ledger(recalc_rebook, +n, cycle P, source ref, origin = source's original entry, rc)
                                if source is a visit: UPDATE visits SET cycle_id = P.id
      if P.completed:
          reward = engine.rewardFor(P, P.version, P.completedAt)       -- issued_at = completing fact's effective_at
          INSERT rewards(…, issued_by_recalculation_id = rc.id,
                         status = reward.expiresAt <= :now ? 'expired' : 'available',
                         expired_at = reward.expiresAt <= :now ? :now : null)
  -- the plan always ends with exactly one active cycle (opened with the current version if the last one completed)
```

**Determinism:**

- Facts are ordered by `(effective_at, source_id)`. Versions are taken in the superseded cycles' order, and extra cycles use the current version.
- The same database state therefore always yields the same plan. Property tests verify this by running `replayTail` twice and comparing the results.

### 11.9 T4 — Manual credit adjustment [V2]

- **Endpoint:** `POST /t/{slug}/customers/{customerId}/loyalty-adjustments`.
- **Permission:** `loyalty:adjust` (owner; grantable to managers).
- **Input:**
  - `credits`: a non-zero integer with `|credits| ≤ required credits of the active cycle's version`.
  - `kind`: `goodwill` (positive only), `correction` (±) or `migration` (positive only; opening balances when a shop moves from paper cards).
  - `reason`: 10–500 characters.
- Requires re-authentication within 10 minutes for `|credits| > 3`.

```text
adjustCredits(ctx, customerId, {credits: n, kind, reason}, idemKey):
  withTenantTx(ctx):
    claim (L0); tenant FOR KEY SHARE (L1; trial/active/past_due only); customer FOR NO KEY UPDATE (L2, must be active)
    cycle = active cycle FOR NO KEY UPDATE (L3); if none: open with current version
    group = new uuid
    if n < 0:
      if cycle.earned + n < 0: return rejected 409 ADJUSTMENT_EXCEEDS_PROGRESS {available: cycle.earned}
      INSERT ledger(manual_adjustment, n, cycle, kind, reason, group, effective_at :now); earned += n
    else:
      plan = engine.allocateCredits(cycle, n, next = () => current version, :now)
      for each allocation: INSERT ledger(manual_adjustment, part, cycle_i, kind, reason, group)
      apply completions: complete cycle, INSERT reward, open next cycle (same as T1)
    audit('loyalty.adjusted', {credits: n, kind, reason, before, after, rewardsIssued})
    enqueue('wallet.customer_changed')
    return ok 201 {entries, progress, rewardsIssued}
```

- Negative adjustments never reach into completed cycles. To undo a specific visit, use void (T3).
- Adjustments do not affect the cooldown.
- Platform staff cannot adjust (no grants, §5.9).

### 11.10 T5 — Cancel reward (staff)

- **Endpoint:** `POST /t/{slug}/rewards/{rewardId}/cancel` with `{reason}` (3–500 characters).
- **Permission:** `rewards:cancel`.
- **Locks:** L0, then L1 KEY SHARE, L2 customer, L5 reward.
- **Update:**
  ```sql
  UPDATE rewards SET status='cancelled', cancelled_at=:now, cancel_kind='staff', cancel_reason=:reason,
                     cancelled_by_membership_id=:me
   WHERE id=:id AND status='available'
  ```
- Zero rows → `409 REWARD_NOT_AVAILABLE {status}`.
- The cycle becomes **settled**, so later voids of its visits are case C.
- Audit `reward.cancelled`; enqueue a wallet update.

### 11.11 T6 — Program changes

```text
updateProgram(ctx, rules, idemKey):                  permission loyalty:manage
  withTenantTx: claim (L0); SELECT … FROM loyalty_programs FOR UPDATE (L1b)
    validate: ≥ 1 eligible service unless allServicesEligible; services active
    v = INSERT loyalty_program_versions(version_no = max + 1, rules…)
    INSERT loyalty_program_version_services(…)
    UPDATE loyalty_programs SET current_version_id = v.id
    activeCycles = SELECT count(*) FROM loyalty_cycles WHERE status='active'
    audit('loyalty.program_changed', {fromVersion, toVersion, diff})
    return ok 200 {version: v, activeCyclesKeepPreviousRules: activeCycles}
activate / pause: same lock; status change; audit; enqueue('wallet.tenant_changed') (pass shows "program paused")
```

The response tells the owner how many active cycles keep the previous rules. No silent migration of active cycles. An explicit "apply to active cycles" action is out of scope for v1.

### 11.12 T7 — Reward expiry and reminders

- **Cron `loyalty.expire_rewards` (hourly):** fans out one `loyalty.expire_rewards_tenant` job per tenant (§18.6). The tenant job selects customers with `status='available' AND expires_at <= :now` and processes **one customer per transaction**:
  - lock the customer (L2) and the rewards (L5);
  - `UPDATE … SET status='expired', expired_at=:now`;
  - audit `reward.expired` (system);
  - enqueue a wallet update.
- **Redemption safety:** redemption checks `expires_at` itself (T2), so a delayed job never allows a late redemption.
- **Cron `loyalty.reward_expiring_reminders` (daily 10:00 tenant time):** rewards expiring within 7 days → `notify.reward_expiring`, deduplicated by `reward_expiring:{rewardId}` (only with consent, tenant setting and entitlement, §16).

### 11.13 Reconciliation

- A nightly `loyalty.reconcile_tenant` job per tenant runs `engine.checkInvariants` over all customers changed in the last 48 hours, plus a rotating 5% sample of the others.
- Violations of I5, I6, I8, I10 or I11 (I1–I4 cannot be committed) do the following:
  - create a `loyalty.reconciliation_violation` audit entry;
  - fire an alert;
  - are **never auto-corrected**. A fix is an explicit engineering action with its own audit.
- The tenant-facing report lists write-offs (case C) per month with visit, staff member and reason.

### 11.14 Concurrency analysis

| Scenario | Protection | Result |
| --- | --- | --- |
| Double tap / network retry | Same `Idempotency-Key` | One visit; identical replayed response |
| Two staff confirm the same customer (different keys) | L2 mutex serializes; cooldown | Second gets `409 LOYALTY_COOLDOWN_ACTIVE` (with cooldown 0, both count by design) |
| Two voids of different visits of the same customer | L2 before any visit lock | Serialized; no deadlock |
| Void and visit at the same time | Both take L2 first | Serialized |
| Simultaneous redemptions | L2 + conditional update | One `200`, others `409` |
| Redemption racing expiry job | Both take L2 | Serialized; redemption after expiry sees `409`, before it sees `200` |
| Rule change during a visit | Visit uses immutable version rows; program lock not needed | Deterministic |
| FK insert (notification, wallet pass) during loyalty transaction | `FOR NO KEY UPDATE` does not block `KEY SHARE` | No blocking |
| Crash after commit, before the wallet job runs | Job enqueued inside the transaction | Runs after restart |
| Projection tampering or bug | Deferred balance trigger | Transaction fails at commit |

### 11.15 Worked example

Program v1: 10 visits → free haircut, 90-day validity.

1. Visits 1–10 credit cycle #1 → completed; reward R1 `available`; cycle #2 opens (0/10).
2. Two visits credit cycle #2 (2/10).
3. **Void visit 4 (case B):**
   - R1 is cancelled (`recalculation`); cycles #1 and #2 are superseded.
   - 11 remaining credits are replayed: new cycle #1 completes with 10, new R1′ is issued with `issued_at` = time of the 11th credit; new cycle #2 holds 1/10.
   - The customer now has one reward and 1/10, instead of one reward and 2/10.
4. R1′ is redeemed (cycle #1′ is now settled).
5. **Void visit 7 (case C):** requires `visits:void_settled` + `acknowledgeSettled`. Visit 7 is voided as `written_off_settled`; the ledger is unchanged; progress stays 1/10. The write-off appears in the monthly report.

---

## 12. QR and credential security

### 12.1 Two non-interchangeable credentials [REQ + V2]

| | Card link token | QR scan token |
| --- | --- | --- |
| Purpose | Opens the customer's own card (`card.DOMAIN/c/{token}`) | Identifies the customer to staff at the counter |
| Format | `ct1_` + base64url(32 random bytes) | `BC1.` + base64url(HMAC-SHA256(`QR_DERIVATION_KEY_v{n}`, `"qr:" ‖ credential_id`)) |
| Entropy | 256 bits | 256 bits |
| Stored | `HMAC-SHA256(TOKEN_PEPPER_v{n}, "card_link:" ‖ token)` | `HMAC-SHA256(TOKEN_PEPPER_v{n}, "qr:" ‖ token)` |
| Re-displayable by the server | **No.** Shown once at issue or rotation | **Yes.** Re-derived from `credential_id` and a key held outside the database (needed for the card page and every wallet pass rebuild) |
| Resolved by | `resolve_card_link` (public, bearer) | Tenant-scoped query under RLS by authenticated staff (`qr:resolve`) |
| Accepted by | `Authorization: Card …` on `/public/card/*` only | `POST /t/{slug}/qr/resolve` body only |
| Expiry | None; rotated on loss or request | None (wallet passes need a stable barcode); rotated on regeneration |
| Contains personal data | No | No |

**Why they cannot be used interchangeably:**

1. Different prefixes. Each endpoint validates the exact format (`^ct1_[A-Za-z0-9_-]{43}$`, `^BC1\.[A-Za-z0-9_-]{43}$`) and returns `422` before any database lookup.
2. Domain-separated hashing. The kind is part of the HMAC input, so a QR token can never produce the hash of a card link.
3. Each lookup also filters on `kind`.
4. A QR token resolves only inside the staff member's own tenant transaction. A QR from another shop is simply not found (`404 QR_NOT_FOUND`, identical for unknown, revoked and foreign codes).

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
  - Anything that is not the `BC1.` format returns `422 QR_MALFORMED`. If a customer shows their card *link* QR by mistake, the dashboard explains "This is a card link, not a member code. Ask the customer to open their card."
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
  4. After 180 days, card links still on `V{n}` are reported to their shops for rotation, and `V{n}` is removed.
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

## 13. Customer management

### 13.1 Registration

| Path | Who | Required fields | Notes |
| --- | --- | --- | --- |
| Staff registration | `customers:create` | First name, phone (unless "no phone" is ticked [DEC-21]), consent choice | Default path; handoff QR shown |
| Self sign-up (`card.DOMAIN/j/{tenantSlug}`) | Public, if `settings.selfSignupEnabled` [DEC-04] | First name, phone, consent, Turnstile | New phone → card link returned. Existing phone → same neutral response ("Ask the staff to show your card"); no enumeration |
| Bulk import | Deferred to v1.1 | — | `source='import'` is reserved. Paper-card balances are migrated with `migration` adjustments (§11.9) |

- **Member code:** 8 characters from an unambiguous alphabet (`A-H J-N P-Z 2-9`), random, unique per tenant (retry on conflict). It is shown on the card and the passes and can be typed for search. It is not a credential.
- **Phone:**
  - Normalized to E.164 with `libphonenumber-js`, default region = tenant country.
  - Unique per tenant among non-anonymized customers. A duplicate returns `409 PHONE_EXISTS {customerId, status}`, so staff can open or reactivate the existing profile.
  - The same phone in another tenant is unrelated and invisible (tenant-specific profiles [REQ]).
- **Entitlements:** creation checks `customers_limit` under the L1c advisory lock (§15.8).

### 13.2 Search

- `q` with digits (≥ 3) matches the phone suffix; a `q` of 8 code characters matches `member_code` exactly; otherwise trigram name search.
- Filters: `status`, `hasAvailableReward`, `inactiveDays`, `branchId` (home branch).
- Cursor pagination, maximum 50 per page. Results show the phone masked as `+216 •• ••• 123`.

### 13.3 Profile

Profile contents:

- Details.
- Progress (active cycle).
- Available rewards.
- Cycle history (with superseded cycles collapsed under "recalculated").
- Visit history (with void markers and effect).
- Reward history.
- Credential status (active since, last used; never the token).
- Wallet pass status.
- Consent history.
- Audit excerpt.

### 13.4 Edit

- Editable fields: first name, last name, phone, email, home branch, preferred language.
- Every change writes an audit row with field-level before/after values (phones masked in the audit metadata).

### 13.5 Deactivate and reactivate

- **Deactivate** (`customers:deactivate`, reason required). Locks: L2 → L6.
  - Status becomes `deactivated`.
  - Both credentials are revoked (`customer_deactivated`).
  - Active wallet passes are revoked (`revoked_reason='customer_deactivated'`; Apple: voided pass pushed; Google: `INACTIVE`).
  - Rewards stay but cannot be redeemed while the customer is inactive.
- **Reactivate:** status becomes `active` and new credentials are issued (new handoff QR). The customer must add wallet passes again; previous passes stay voided.

### 13.6 Anonymize (erasure)

- Requires `customers:anonymize`, an owner re-authentication, and typing the customer's first name to confirm. It is irreversible.
- In one transaction:
  - Set `first_name='Anonymized'`, and set `last_name`, `phone_e164` and `email` to NULL.
  - Clear consent, with a consent event `source='anonymization'`.
  - Set status `anonymized` and `anonymized_at`.
  - Revoke credentials and passes.
  - Clear destination fields in `notifications`.
- Visits, ledger and rewards remain as anonymous history, so analytics stay correct.

### 13.7 Export

- `POST /customers/exports` creates a job that writes a CSV to the private bucket.
- `GET /exports/{id}` returns a 10-minute signed URL. The file is deleted after 24 hours.
- Columns: member code, names, phone, email, status, created date, last visit, progress, available rewards, consent.
- Requires `customers:export` and the `export` entitlement. The export is audited with its row count.

---

## 14. Onboarding and tenant lifecycle

### 14.1 Onboarding flow

1. **Register:** `POST /auth/register`.
2. **Verify email:** link valid 24 hours, single use, resend limited to 3 per hour [EXT-08].
3. **Create barbershop:** `POST /onboarding/tenants` with name, slug, phone, city, timezone and language. One transaction under the new tenant's context (§5.4) creates:
   - the tenant (`pending`, step `business_details`);
   - the owner membership;
   - a default branch "Main";
   - a default service "Haircut";
   - a draft loyalty program with version 1 (10 visits → "Free haircut", no expiry, cooldown 240 minutes, all services eligible = false, Haircut eligible);
   - an audit row.
4. **Business details:** address, logo, colours (applied only if entitled; a preview is always shown), services. Step becomes `plan`.
5. **Plan and trial:** `POST /t/{slug}/onboarding/start-trial {planCode}`.
   - Checks `trial_grants` (email hash, phone hash).
   - Creates a `subscriptions` row (`trialing`, `trial_ends_at = now + plan.trial_days`) and sets the tenant to `trial`.
   - If a trial was already used, `409 TRIAL_ALREADY_USED`; the owner can then pay (Phase 9+) or contact support.
6. **Loyalty rules:** `PUT /loyalty/program` (creates version 2 if changed), with a live card preview.
7. **Invite staff** (optional).
8. **Activate:** `POST /t/{slug}/onboarding/activate-program`. It validates rules and an eligible service, sets the program to `active` and the onboarding step to `done`. The app opens on the scanner with a "Register your first customer" prompt.

**Abuse guards:**

- At most 3 `pending` tenants per user.
- Pending tenants with no activity for 30 days are archived.
- One trial per owner email and per phone (`trial_grants`, hashed).

### 14.2 Status lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: shop created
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

Only a verified payment moves a tenant back to `active`. All transitions go through `tenants.service.transition(from, to, reason, actor)`:

- It takes L1 `FOR UPDATE`.
- It validates the table above, sets the status timestamps, and writes the audit row.
- It enqueues side effects: emails, wallet voiding for archive, `wallet.tenant_changed` for status display.

Platform staff may force `suspended` (abuse), `cancelled` or `archived` with a reason.

### 14.3 What each status allows

`requireTenantStatus(policy)` uses these policies:

| Policy | Allowed statuses | Used by |
| --- | --- | --- |
| `onboarding` | `pending` | Onboarding steps 4–8 |
| `operate` | `trial`, `active`, `past_due` | Customer create/edit, visits, voids, adjustments, credential rotation, program changes, staff invitations |
| `redeem` | `trial`, `active`, `past_due`, `suspended` | Reward redemption and staff cancellation of rewards (customers already earned them) |
| `read` | `trial`, `active`, `past_due`, `suspended`, `cancelled` | All reads and exports |
| `billing` | `pending`, `trial`, `active`, `past_due`, `suspended`, `cancelled` | Subscription and payment pages |

| Status | Staff app | Customer card | Wallet passes |
| --- | --- | --- | --- |
| `pending` | Onboarding only | Not issued | Not issued |
| `trial`, `active` | Full | Full | Updated |
| `past_due` | Full + banner "Payment due by {grace_ends_at}" | Full | Updated |
| `suspended` | Read-only + redemption + billing; banner | Readable; shows rewards | Valid; updated (only redemptions and expiries can change them) |
| `cancelled` | Read-only + export + billing (resubscribe), 30 days | "This program has ended"; QR hidden | Updated once to show "program ended"; voided / `INACTIVE` only at `archived` (so a resubscribing shop keeps its customers' passes) |
| `archived` | No access (owner may request an export through support) | `410 PROGRAM_ENDED` | Revoked |

### 14.4 Lifecycle jobs (daily, per tenant)

| Job | Condition | Action |
| --- | --- | --- |
| `billing.trial_ending` | `trial_ends_at - 3 d` | Email owner; issue first invoice (§15.4) |
| `billing.trial_expired` | `trial_ends_at <= now` and unpaid | `trial → past_due`, `grace_ends_at = now + grace_days` |
| `billing.renewal_invoices` | `current_period_end - 7 d` | Issue the renewal invoice and email it |
| `billing.period_end` | `current_period_end <= now` | Paid → roll the period. Unpaid → `past_due` with grace. `cancel_at_period_end` → `cancelled` |
| `billing.grace_expired` | `grace_ends_at <= now` | `past_due → suspended` |
| `lifecycle.suspended_timeout` | 30 days suspended | `suspended → cancelled` |
| `lifecycle.cancelled_timeout` | 30 days cancelled | `cancelled → archived`; revoke credentials and passes per customer (one transaction each) |
| `lifecycle.pending_timeout` | 30 days idle | `pending → archived` |

Owners receive email at each transition and 3 days before each deadline.

### 14.5 Tenant settings (`tenants.settings`, Zod schema version 1)

```ts
interface TenantSettingsV1 {
  schemaVersion: 1;
  selfSignupEnabled: boolean;            // default false [DEC-04]
  barberVoidWindowMinutes: number;       // default 15, 0–60 [DEC-07]
  inactiveCustomerDays: number;          // default 45, analytics + win-back list
  notifications: {                       // effective only with entitlement 'notifications' (§16)
    rewardUnlocked: { email: boolean; sms: boolean; whatsapp: boolean };
    rewardExpiring: { email: boolean; sms: boolean; whatsapp: boolean };
  };
  cardDisplay: { showShopPhone: boolean; showAddress: boolean };
}
```

---

## 15. Subscriptions and billing

### 15.1 Market constraints and design consequences

| Constraint | Consequence |
| --- | --- |
| Stripe does not support Tunisian merchants, and TND is not freely convertible | A provider-neutral `PaymentProvider` interface, a local gateway adapter, and manual payment methods as first-class |
| TND has 3 decimals | `bigint` millimes everywhere; formatting `Intl.NumberFormat('fr-TN', {style: 'currency', currency: 'TND'})` |
| Small shops often pay by bank transfer or cash | `manual_transfer`, `manual_cash` and `manual_cheque` are recorded by billing admins |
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
values (:series, :docType, :year, :prefix)                -- e.g. 'INV-2027', 'invoice', 2027, 'BC-2027-'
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
| `staff_limit` | int or `null` | Invitation creation and acceptance |
| `branches_limit` | int or `null` | Branch creation |
| `custom_branding` | bool | Branding applied to card and passes (otherwise platform palette) |
| `apple_wallet` / `google_wallet` | bool | Wallet endpoints and card buttons (also require the platform flags `wallet.apple.enabled` / `wallet.google.enabled`) |
| `analytics_advanced` | bool | Retention, frequency and staff analytics |
| `notifications` | bool | Automatic customer messages |
| `export` | bool | Customer CSV export |

- **Effective entitlements:** the plan's entitlements, overlaid with `subscriptions.entitlement_overrides` while `overrides_expire_at` is NULL or in the future. They are resolved once per request.
- **Limit checks** happen **inside** the creating transaction, after acquiring the L1c advisory lock for that metric. Two concurrent creations at `limit − 1` therefore cannot both pass.
- **Over-limit after a downgrade or override expiry:** existing data stays and new creations are blocked with `402 PLAN_LIMIT_REACHED {key, limit, current}`. Downgrades are refused up front when current usage exceeds the target plan (`409 DOWNGRADE_EXCEEDS_USAGE`).

**Example plan seed** (data, not decided pricing [DEC-11]):

| Plan | Customers | Staff | Branches | Wallets | Branding | Advanced analytics | Notifications | Export |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `starter` | 500 | 2 | 1 | — | — | — | — | ✓ |
| `pro` | 2,000 | 6 | 2 | Apple + Google | ✓ | ✓ | ✓ | ✓ |
| `business` | unlimited | 15 | 5 | Apple + Google | ✓ | ✓ | ✓ | ✓ |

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

All metrics come from SQL over operational tables, filtered by `tenant_id` and a time range computed in the tenant timezone (`at time zone tenants.timezone`). A nightly rollup table is added **only** if analytics p95 exceeds 500 ms at a seeded 50,000-customer tenant.

| Metric | Definition | Main index |
| --- | --- | --- |
| Total / new customers | Non-anonymized customers; created in the period | `customers_recent` |
| Active customers | ≥ 1 confirmed visit in the last 60 days | `visits_customer` |
| Returning customers | ≥ 2 confirmed visits in the period | `visits_customer` |
| Visits today / this month / trend | Confirmed visits per bucket, by branch and service | `visits_timeline`, `visits_branch`, `visit_services_service` |
| Visit frequency | Median days between consecutive confirmed visits per customer (last 180 days) | `visits_customer` |
| Rewards available / generated / redeemed | Status counts; issued and redeemed in the period | `rewards_customer`, `rewards_redeemed` |
| Redemption rate | Redeemed ÷ (redeemed + expired) for rewards whose outcome is known | `rewards_customer` |
| Cycle completion | Completed ÷ started, for non-superseded cycles started ≥ 90 days ago | `cycles_customer` |
| Inactive customers | Active customers with no visit for `settings.inactiveCustomerDays` | `customers_inactive` |
| 90-day retention | Of customers with a visit 91–180 days ago, the share with a visit in the last 90 days | `visits_customer` |
| Staff activity | Visits, redemptions and voids per member | `visits_staff` |
| Write-offs | Case C voids per month | `visits_customer` (filter `void_effect`) |

- Basic metrics are available to all plans. Retention, frequency and staff activity require `analytics_advanced`.
- **Platform metrics** (admin-api): tenants by status, paid tenants, MRR (monthly-normalized live paid subscriptions, annual ÷ 12, excluding trials and 100% overrides), new subscriptions, cancellations, logo churn, revenue churn and failed payments. They are snapshotted nightly into `platform_daily_metrics`, so history survives later changes.

---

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

**Build order [V2]:** concerns 1, 2, 5, 7 and 8 form the **wallet foundation** (Phase 7), tested with a fake provider. The Apple (3, 6) and Google (4) adapters are then built in parallel (Phase 8A/8B).

### 18.3 Provider-neutral content

```ts
interface PassContent {
  schemaVersion: 1;
  tenant:   { id: string; name: string; logoUrl: string | null; colors: { bg: string; fg: string; label: string } | null;
              address: string | null; phone: string | null; locations: { lat: number; lng: number }[] };
  customer: { firstName: string; memberCode: string; memberSince: string /* ISO date */ };
  program:  { status: 'active' | 'paused' | 'ended'; rewardName: string };
  progress: { earned: number; required: number };
  rewards:  { available: number; nextExpiry: string | null; headline: string /* localized */ };
  qrValue:  string;                     // BC1.… derived (§12.1); never stored
  state:    'active' | 'voided';
  locale:   'fr' | 'ar' | 'en';
}
```

- `buildPassContent(tx, customerId)` reads the tenant, customer, active cycle, rewards and active QR credential under the tenant context. Colours are `null` unless the tenant has `custom_branding`.
- `contentHash = sha256(canonicalJson(content))`. The QR value is included, so QR rotation changes the hash.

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
| `organizationName`, `logoText`, `description` | Shop name; "Loyalty card — {shop}" |
| `backgroundColor`, `foregroundColor`, `labelColor` | `PassContent.tenant.colors` or the platform palette |
| `headerFields` | Progress "7 / 10" with `changeMessage` "Progress: %@" |
| `primaryFields` | `rewards.headline` with `changeMessage` "%@" (e.g. "Free haircut available") |
| `secondaryFields` | First name; member code |
| `auxiliaryFields` | Available rewards; next expiry date |
| `backFields` | Address, phone, program terms, "Powered by BARBER CLUB" |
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
- **[V2] correction:** V1 asserted that token-based (`.p8`) authentication is not used for passes. Do not depend on either assumption beyond the documented certificate method. The Phase 8A spike verifies the exact current header requirements against Apple's PassKit documentation.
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
| LoyaltyClass (per tenant) | `{issuerId}.tenant_{tenantUuidHex}` | `programName` (shop name), `issuerName`, `programLogo`, `hexBackgroundColor` (if entitled), `locations`, `reviewStatus` per Google's rules (verify in spike) |
| LoyaltyObject (per pass) | `{issuerId}.pass_{serialHex}` | `classId`, `state` (`ACTIVE`/`INACTIVE`), `accountName` (first name), `accountId` (member code), `loyaltyPoints` (label "Visits", string balance "7 / 10"), `secondaryLoyaltyPoints` (available rewards), `barcode` `{type: QR_CODE, value: qrValue, alternateText: memberCode}`, `textModulesData` (reward details, expiry) |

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
- A device registers per pass. Registrations are tenant-scoped rows; devices are global because one phone can hold passes of many shops.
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
| Auth | **Staff** = `__Host-bc_staff` + `X-CSRF-Token` (non-GET); **Platform** = `__Host-bc_admin` + CSRF + MFA; **Card** = `Authorization: Card <token>`; **ApplePass** = Apple header; **Provider** = webhook verification (§15.6) |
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
| `BRANCH_NOT_ALLOWED` | 403 | Barber outside branch scope |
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

### 19.4 Onboarding, tenant, staff, branches, services

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /onboarding/tenants` | Staff, verified email; ≤ 3 pending | `name`, `slug`, `phone`, `city`, `timezone`, `locale` | `201 {tenant}` | `SLUG_TAKEN` |
| `GET /t/{slug}/onboarding` | owner · any | — | `200 {step, checklist}` | — |
| `POST /t/{slug}/onboarding/start-trial` | owner · onboarding | `planCode` | `200 {tenant, subscription}` | `TRIAL_ALREADY_USED`, `404 PLAN_NOT_FOUND` |
| `POST /t/{slug}/onboarding/activate-program` | owner · onboarding/operate | — | `200` | `PROGRAM_INCOMPLETE` |
| `GET /t/{slug}` | member · read | — | `200 {tenant, entitlements, usage, settings}` | — |
| `PATCH /t/{slug}` | `tenant:update` · operate | `name?`, `legalName?`, `taxIdentifier?`, `phone?`, `address?`, `branding?`, `settings?` | `200`; `wallet.tenant_changed` if displayed fields changed | `FEATURE_NOT_IN_PLAN` (branding colours) |
| `POST /t/{slug}/uploads` | `tenant:update` | `purpose`, `contentType`, `sizeBytes` | `201 {uploadId, url, fields}` (presigned POST, 10 min) | `400` |
| `POST /t/{slug}/uploads/{id}/complete` | `tenant:update` | — | `200 {status}` (server re-encodes, validates dimensions, strips metadata) | `422` rejected |
| `GET /t/{slug}/members` | `staff:read` | — | `200 {items}` | — |
| `PATCH /t/{slug}/members/{id}` | `staff:roles` (role, extra permissions; re-auth) / `staff:manage` (status, branches) | `role?`, `status?`, `branchIds?`, `extraPermissions?` | `200` | `LAST_OWNER`, `FORBIDDEN` |
| `POST /t/{slug}/members/{id}/remove` | `staff:manage` | — | `200` | `LAST_OWNER` |
| `GET /t/{slug}/invitations` · `POST` · `POST /{id}/revoke` · `POST /{id}/resend` | `staff:manage` (managers: barbers only) · operate | `email`, `role`, `branchIds[]` | `201/200` | `PLAN_LIMIT_REACHED`, `ALREADY_MEMBER` |
| `GET /t/{slug}/branches` · `POST` · `PATCH /{id}` | read: member; write: `branches:manage` · operate | `name`, `address`, `phone`, `latitude`, `longitude`, `status` | `200/201` | `PLAN_LIMIT_REACHED`, `NAME_TAKEN` |
| `GET /t/{slug}/services` · `POST` · `PATCH /{id}` | read: member; write: `services:manage` · operate | `name`, `priceMinor?`, `displayOrder?`, `status?` | `200/201` | `NAME_TAKEN` |

### 19.5 Customers, credentials, QR, exports

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}/customers` | `customers:read` · read | `q?`, `status?`, `hasAvailableReward?`, `inactiveDays?`, `cursor`, `limit` | `200 {items[{id, firstName, lastName, phoneMasked, memberCode, progress, availableRewards, lastVisitAt, status}]}` | — |
| `POST /t/{slug}/customers` **IK** | `customers:create` · operate | `firstName`, `lastName?`, `phone?`, `email?`, `homeBranchId?`, `preferredLocale?`, `marketingConsent {granted, channels[]}` | `201 {customer, cardLinkUrl, handoffQr}` (link shown once) | `PHONE_EXISTS {customerId, status}`, `PLAN_LIMIT_REACHED` |
| `GET /t/{slug}/customers/{id}` | `customers:read` | — | `200 {customer, progress, availableRewards, credentials{qr, cardLink}{activeSince, lastUsedAt}, wallet}` | `CUSTOMER_NOT_FOUND` |
| `PATCH /t/{slug}/customers/{id}` | `customers:update` · operate | profile fields | `200` | `PHONE_EXISTS` |
| `POST /t/{slug}/customers/{id}/deactivate` · `/reactivate` | `customers:deactivate` · operate | `reason` | `200` (reactivate returns `cardLinkUrl`, `handoffQr`) | `PLAN_LIMIT_REACHED` (reactivate) |
| `POST /t/{slug}/customers/{id}/anonymize` | `customers:anonymize` + re-auth | `confirmFirstName` | `200` | `REAUTH_REQUIRED`, `422` |
| `GET /t/{slug}/customers/{id}/visits` · `/rewards` · `/cycles` · `/ledger` · `/consent-history` | `customers:read` (ledger: + `loyalty:read`) | cursor | `200 {items}` | — |
| `POST /t/{slug}/customers/{id}/credentials/rotate` **IK** | `customers:rotate_credentials` · operate | `kinds: ('qr'\|'card_link')[]`, `reason` | `200 {cardLinkUrl?, handoffQr?}` | `CUSTOMER_INACTIVE` |
| `POST /t/{slug}/customers/{id}/loyalty-adjustments` **IK** | `loyalty:adjust` (+ re-auth if \|credits\| > 3) · operate | `credits`, `kind`, `reason` | `201 {entries, progress, rewardsIssued}` | `ADJUSTMENT_EXCEEDS_PROGRESS`, `CUSTOMER_INACTIVE`, `PROGRAM_NOT_ACTIVE` (positive while draft) |
| `GET /t/{slug}/customers/{id}/wallet` · `POST …/wallet/resync` | `customers:read` / `wallet:resync` | — | `200` / `202` | — |
| `POST /t/{slug}/customers/exports` | `customers:export` + entitlement `export` · read | `filters?` | `202 {exportId}` | `FEATURE_NOT_IN_PLAN` |
| `GET /t/{slug}/exports/{id}` | `customers:export` | — | `200 {status, downloadUrl?}` (10-min signed URL) | — |
| `POST /t/{slug}/qr/resolve` | `qr:resolve` · read; 60/min/member | `payload` (raw scanned string) | `200 {customer{id, firstName, lastName, memberCode, status}, progress, availableRewards[], cooldownUntil}` | `QR_MALFORMED`, `QR_NOT_FOUND`, `RATE_LIMITED` |

### 19.6 Loyalty, visits, rewards

| Endpoint | Permission · policy | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /t/{slug}/loyalty/program` | `loyalty:read` | — | `200 {status, version, eligibleServices}` | — |
| `PUT /t/{slug}/loyalty/program` | `loyalty:manage` · operate | `requiredVisits` 1–100, `rewardName`, `rewardDescription?`, `rewardValidityDays?` 1–730 \| null, `minMinutesBetweenVisits` 0–10080, `allServicesEligible`, `eligibleServiceIds[]` | `200 {version, activeCyclesKeepPreviousRules}` | `NO_ELIGIBLE_SERVICES`, `SERVICE_INVALID` |
| `POST /t/{slug}/loyalty/program/activate` · `/pause` | `loyalty:manage` · operate | — | `200` | `PROGRAM_INCOMPLETE` |
| `GET /t/{slug}/loyalty/program/versions` | `loyalty:read` | — | `200 {items}` | — |
| `GET /t/{slug}/cycles/{id}` | `customers:read` | — | `200 {cycle, ledgerEntries, visits, reward}` | `CYCLE_NOT_FOUND` |
| `POST /t/{slug}/visits` **IK** | `visits:create` (branch scope) · operate | `customerId`, `branchId`, `serviceIds[]` (≥ 1), `source`, `cooldownOverride? {reason}` (owner/manager) | `201 {visit, progress, rewardIssued?, nextCycle?}` | `CUSTOMER_NOT_FOUND`, `CUSTOMER_INACTIVE`, `LOYALTY_COOLDOWN_ACTIVE`, `SERVICE_INVALID`, `BRANCH_NOT_ALLOWED`, `TENANT_STATUS_BLOCKED` |
| `GET /t/{slug}/visits` | `visits:read` (barbers: all, read-only) | `from`, `to`, `branchId?`, `memberId?`, `customerId?`, `status?`, `voidEffect?` | `200 {items}` | — |
| `GET /t/{slug}/visits/{id}` | `visits:read` | — | `200 {visit, services, ledgerEntries}` | `VISIT_NOT_FOUND` |
| `POST /t/{slug}/visits/{id}/void` **IK** | `visits:void` (+ `visits:void_settled` for case C) · operate | `reason` (3–500), `acknowledgeSettled?: boolean` | `200 {visit, effect, progress, recalculation?{cyclesSuperseded, rewardsCancelled, rewardsIssued}}` | `VISIT_ALREADY_VOIDED`, `VOID_AFFECTS_SETTLED_CYCLE`, `FORBIDDEN` |
| `GET /t/{slug}/visits/{id}/void-preview` | `visits:void` | — | `200 {case, effect, progressAfter, rewardsAffected}` (read-only dry run) | — |
| `GET /t/{slug}/rewards` | `customers:read` | `status?`, `expiringWithinDays?`, `customerId?` | `200 {items}` | — |
| `POST /t/{slug}/rewards/{id}/redeem` **IK** | `rewards:redeem` (branch scope) · redeem | `branchId` | `200 {reward}` | `REWARD_NOT_FOUND`, `REWARD_NOT_AVAILABLE`, `REWARD_EXPIRED` (committed), `CUSTOMER_INACTIVE` |
| `POST /t/{slug}/rewards/{id}/cancel` **IK** | `rewards:cancel` · redeem | `reason` | `200 {reward}` | `REWARD_NOT_AVAILABLE` |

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
| `GET /public/card` | — | `200 {shop{name, logoUrl, colors, address?, phone?}, customer{firstName, memberCode}, program{status, rewardName}, qrValue, progress{earned, required}, rewards{available[], recent[]}, wallet{apple, google}, fetchedAt}` | `CARD_NOT_FOUND`, `CARD_LINK_REPLACED`, `CARD_INACTIVE`, `PROGRAM_ENDED`, `RATE_LIMITED` |
| `GET /public/card/visits` | cursor | `200 {items[{date, branchName, services[]}]}` | as above |
| `GET /public/card/rewards` | cursor | `200 {items[{name, status, issuedAt, expiresAt, redeemedAt}]}` | as above |
| `PUT /public/card/consent` | `granted`, `channels[]` | `204` (consent event logged) | as above |
| `POST /public/card/wallet/apple/ticket` | — | `200 {downloadUrl}` (60-second signed ticket) | `FEATURE_NOT_IN_PLAN`, `WALLET_UNAVAILABLE` |
| `GET /public/wallet/apple/download/{ticket}` (no header) | — | `200 application/vnd.apple.pkpass` | `410` expired ticket |
| `POST /public/card/wallet/google` | — | `200 {saveUrl}` | `FEATURE_NOT_IN_PLAN`, `WALLET_UNAVAILABLE` |
| `GET /public/join/{tenantSlug}` (public) | — | `200 {shop}` | `404` if self sign-up disabled |
| `POST /public/join/{tenantSlug}` (public, Turnstile, 5/h/IP) | `firstName`, `phone`, `consent`, `turnstileToken` | `201 {cardLinkUrl}` or `202 {message}` (existing phone; no enumeration) | `PLAN_LIMIT_REACHED` → `202` neutral message to the customer, alert to the owner |

### 19.10 Apple PassKit web service

Endpoints and behaviour are as in §18.9, under `/wallet/apple/v1/…`.

### 19.11 Platform (`admin-api.DOMAIN/api/v1/platform`, platform session + MFA)

| Endpoint | Permission | Request | Success / notes |
| --- | --- | --- | --- |
| `POST /auth/login` · `/auth/logout` · `GET /auth/me` · `POST /auth/reauthenticate` | — | `email`, `password`, `totp` | `__Host-bc_admin` cookie |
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
| `GET/PUT /config` | `platform:config` (+ TOTP) | key/value (validated per key) | Audited |

---

## 20. Frontend architecture

| App | Host | Users | Initial JS budget (gzip) | API client mode | PWA |
| --- | --- | --- | --- | --- | --- |
| `apps/web` | `app.DOMAIN` | Owner, manager, barber | ≤ 250 KB; lazy route chunks | `credentials: 'include'` + CSRF header | Installable (counter tablet), **no offline writes** |
| `apps/admin` | `admin.DOMAIN` | Platform staff | ≤ 300 KB | `credentials: 'include'` + CSRF, `admin-api` host | No |
| `apps/card` | `card.DOMAIN` | Customers | ≤ 90 KB | `credentials: 'omit'`, `Authorization: Card` | Yes, with offline card (§23.3) |

**Shared rules:**

- **Server state:** TanStack Query.
  - Query keys always start with the tenant slug (web) or a card-credential fingerprint (card), so switching tenants or cards can never show another tenant's cached data.
  - Switching tenant clears the query cache.
- **Mutations:**
  - Every `IK` mutation creates its `Idempotency-Key` when the confirmation UI opens (`crypto.randomUUID()` without dashes, 32 characters). It is reused for automatic retries, which happen on network errors and `503 TRANSIENT_CONFLICT`, up to 2 times.
  - The submit button is disabled while a request is in flight.
- **Errors:**
  - `packages/api-client` maps problem+json to typed errors.
  - The UI maps `code` to a localized message (§19.2 registry), always shows the `requestId` in error details, and never shows raw server text.
  - `401` redirects to sign-in, preserving the return path. `402` opens the upgrade prompt. `403 TENANT_STATUS_BLOCKED` shows the status banner.
- **Forms:** React Hook Form + the same Zod schemas from `packages/contracts`, with server-side errors mapped to fields by `path`.
- **i18n:**
  - `fr` (default), `ar` (RTL), `en`.
  - `dir` is set on `<html>`.
  - Only logical CSS properties are used (`ms-*`, `me-*`, `start`, `end`); directional icons are mirrored in RTL.
  - Numbers use Western digits; dates use `Intl.DateTimeFormat` with the tenant timezone.
- **Sentry:** PII scrubbing. The card app also strips path tokens.

```text
apps/web/src/
  app/            providers, router, shell (sidebar / bottom bar), tenant switcher, status banners
  auth/           sign-in, register, verify, reset, accept-invite, MFA
  onboarding/     wizard steps
  features/
    dashboard/ scanner/ customers/ visits/ rewards/ loyalty/ branches/ services/
    staff/ billing/ settings/ audit/
  lib/            api client, query keys, i18n, money/date formatters, permissions hook (usePermission)
apps/card/src/
  routes: /  (device card list) · /c/:token · /c/:token/rewards · /c/:token/history · /c/:token/shop
          /j/:tenantSlug (self sign-up) · /help/lost-card
  sw.ts   service worker (§23.3)
apps/admin/src/
  features: overview, tenants, subscriptions, plans, payments, invoices, users, support, audit,
            wallet-health, jobs, config, approvals
```

---

## 21. UX foundations

### 21.1 Principles

1. **Counter-first.**
   - A barber confirms a scanned visit in **under 10 seconds** with one hand.
   - The scanner is one tap away from anywhere.
   - Touch targets are ≥ 48 px, and primary actions sit at thumb height on phones.
2. **Customer-first card.** The QR is visible within 2 seconds of opening the link (LCP < 1.5 s on 4G).
3. **Plain status language:** "7 of 10 visits", "Reward available until 14 March"; errors say what to do next.
4. **Identity:**
   - The staff app and admin console use the BARBER CLUB design system (neutral palette, one brand accent).
   - Tenant colours and logo appear **only** on the customer card and wallet passes, and only with `custom_branding`.
   - No visual redesign is introduced beyond V1's direction.
5. **Safe destructive actions:**
   - Void, cancel, deactivate, anonymize, rotate and adjust all need a reason, plus a dialog stating the exact consequence, taken from the server's preview where available (e.g. "This removes 1 visit; progress becomes 6 of 10").
   - Irreversible actions require typing a confirmation word.
6. **Accessibility:** WCAG 2.2 AA.
   - Contrast ≥ 4.5:1 (the branding editor rejects tenant colour pairs below this).
   - Visible focus, full keyboard operation on desktop.
   - Screen-reader labels (QR: "Your member QR code, member code …"); `prefers-reduced-motion` respected.
7. **Bilingual parity:** every screen is designed and reviewed in French and Arabic (RTL). Arabic copy is reviewed by a native speaker [EXT-13].

### 21.2 Layout and breakpoints

| Breakpoint | Staff app | Card app |
| --- | --- | --- |
| Phone < 640 px | Bottom bar: Scanner (center, prominent) · Customers · Rewards · More | Single column |
| Tablet 640–1024 px | Collapsible sidebar; scanner and panel side by side in landscape | Centered column, max 480 px |
| Desktop > 1024 px | Fixed sidebar: Dashboard · Scanner · Customers · Visits · Rewards · Loyalty · Staff · Settings · Subscription · Audit | Same as tablet |

### 21.3 Design system (`packages/ui`)

| Layer | Content |
| --- | --- |
| Tokens | Colours (neutral scale, brand accent, success/warning/danger/info), 4 px spacing scale, radius (8), type scale (12/14/16/20/24/32), elevation (2 levels), motion durations; CSS variables, light and dark |
| Primitives (Radix) | Dialog, Sheet, Popover, Dropdown, Tabs, Toast, Tooltip, Checkbox, Switch, RadioGroup |
| Components | Button, IconButton, Input, PhoneInput (+216 default), Select, Combobox, DateRangePicker, DataTable (virtualized, sticky header, cursor pagination), StatCard, ProgressDots/ProgressRing, QRCode, MemberCode, Badge, Banner, EmptyState, ErrorState (with requestId), Skeleton, ConfirmWithReasonDialog, TypeToConfirmDialog, UpgradePrompt, CameraViewport |
| Patterns | Search-as-you-type list; master/detail profile; wizard; confirm-with-preview; status banners; optimistic UI **never** used for loyalty mutations (server result only) |

### 21.4 Standard states

| State | Pattern |
| --- | --- |
| Loading | Skeletons matching the final layout. Spinner only inside buttons. Never block the whole screen over 300 ms without a skeleton |
| Empty | Illustration-free EmptyState: one sentence, one primary action (e.g. "No customers yet — Register first customer") |
| Error | Inline ErrorState with localized message, "Try again", and expandable details (`code`, `requestId`). Form errors next to fields |
| Success | Toast (4 s) for routine actions. Full-panel success for visit confirmation and reward redemption |
| Offline (staff app) | Top banner "You're offline — actions are disabled"; mutations disabled; cached reads may display with a stale timestamp |
| Tenant status | `past_due`: amber banner with "Pay now". `suspended`: red banner; write actions hidden. `cancelled`: read-only banner with export link |

---

## 22. Barbershop application screens (`app.DOMAIN`)

Each screen lists its purpose, route, permission, layout, components, actions with their APIs, states, and responsive behaviour. "All" means every tenant role.

### B-00 App shell

- **Purpose:** navigation, tenant switch and global status.
- **Layout:**
  - Sidebar (desktop) or bottom bar (phone).
  - Header with shop name, branch selector (members with more than one branch; persisted per device), user menu (profile, language, sign out).
  - Status banner slot.
- **Tenant switcher:** shown when the user has more than one membership. It lists shops with their role, and switching clears the cache.
- **APIs:** `GET /auth/me`, `GET /t/{slug}`.
- **States:** boot skeleton; `401` → sign-in; no memberships → "Create your barbershop" or "Ask your owner for an invitation".

### B-01 Authentication

- **Screens:** Sign in · Register · Verify email (pending + link landing) · Forgot password · Reset password · Accept invitation · MFA challenge · MFA setup (profile).
- **Layout:** centered card (max 420 px), language switch at top.
- **Actions → API:**
  - `/auth/login`, `/auth/register`, `/auth/verify-email` (+ `/resend`), `/auth/password/forgot`, `/auth/password/reset`, `/invitations/accept`;
  - `/auth/mfa/*`.
- **States:**
  - Loading: button spinner.
  - Errors: `INVALID_CREDENTIALS` ("Email or password is incorrect"); `ACCOUNT_LOCKED` (with unlock time); `EMAIL_NOT_VERIFIED` (with resend); Turnstile after 3 failures.
  - Success: redirect to the last tenant, or onboarding.
- **Accept invitation:** shows shop name and role. Signed in with a different email → `EMAIL_MISMATCH` with "Sign out and continue". Otherwise the user sets a name and password.

### B-02 Onboarding wizard

- **Purpose:** take a new owner from account to a live program.
- **Route:** `/onboarding/*`.
- **Permission:** owner of a `pending` tenant.
- **Layout:** stepper (desktop: left rail; phone: "Step 2 of 6" header). The live card preview pane is shown at ≥ 1024 px and as a "Preview" button on phones.

| Step | Fields | API |
| --- | --- | --- |
| 1 Create shop | Name, slug (auto, editable, availability check on blur), phone, city, language | `POST /onboarding/tenants` |
| 2 Business details | Address, logo upload (drag/drop or camera), colours (locked with an upgrade hint if not entitled), services list | `PATCH /t/{slug}`, uploads, services |
| 3 Plan | Plan cards (from `GET /plans`); "Start free trial" | `POST …/onboarding/start-trial` |
| 4 Loyalty rules | Required visits (stepper 1–100), reward name/description, validity (never / N days), eligible services (checklist), cooldown (preset: none, 1 h, 4 h, 24 h) | `PUT /loyalty/program` |
| 5 Invite staff | Email + role rows (optional; "Skip") | `POST /invitations` |
| 6 Activate | Summary + "Activate program" | `POST …/onboarding/activate-program` |

- **States:** resume at `onboarding_step`; `SLUG_TAKEN` inline; `TRIAL_ALREADY_USED` → explanation and pay option (Phase 9+) or "Contact support"; success → scanner with a first-customer prompt.

### B-03 Dashboard

- **Purpose:** daily overview for owners and managers. Barbers land on the scanner instead.
- **Route:** `/t/:slug`.
- **Permission:** `analytics:read`.
- **Wireframe (desktop):**

```text
┌ Today ─────────┬ This month ────┬ Customers ─────┬ Rewards ───────┐
│ Visits  23     │ Visits  412    │ Total 1,240    │ Available  38  │
│ ▲ 4 vs last wk │                │ New (30d) 61   │ Redeemed (30d) 22│
└────────────────┴────────────────┴────────────────┴────────────────┘
┌ Visits, last 30 days (bar chart, by day; branch filter) ─────────────┐
└──────────────────────────────────────────────────────────────────────┘
┌ Recent activity ───────────────────┐┌ Needs attention ─────────────────┐
│ 10:02 Karim B. visit · Haircut (Ali)││ 5 rewards expire within 7 days  │
│ 09:51 Reward redeemed · Sami (Ali) ││ 2 visits voided today            │
│ …                                  ││ 14 customers inactive > 45 days │
└────────────────────────────────────┘└──────────────────────────────────┘
90-day retention 64%  (advanced analytics; upgrade prompt otherwise)
```

- **APIs:** `analytics/overview`, `analytics/visits`, `audit?action=…` (recent activity), `rewards?expiringWithinDays=7`.
- **States:**
  - Loading: tile skeletons.
  - Empty (new shop): "Register your first customer" + "Open scanner".
  - Error per tile, with retry isolated per tile.
- **Responsive:** phone shows tiles in a 2×2 grid, the chart as a 7-day sparkline, and activity below.

### B-04 QR scanner

- **Purpose:** identify a customer in seconds.
- **Route:** `/t/:slug/scan`.
- **Permission:** `qr:resolve`.
- **Wireframe (phone):**

```text
┌──────────────────────────────┐
│ ▣ Branch: Main ▾      ⚡ torch│
│ ┌──────────────────────────┐ │
│ │      camera viewport      │ │
│ │     [ framing square ]    │ │
│ └──────────────────────────┘ │
│  Point at the customer's QR  │
│ [ 🔍 Search by name/phone ]  │
└──────────────────────────────┘
        ↓ on successful scan: bottom sheet (B-08)
```

- **Components:** CameraViewport (BarcodeDetector, or zxing fallback), torch toggle where supported, haptic feedback and a short sound (configurable), manual search button.
- **Actions:** scan → `POST /qr/resolve` → open B-08. Search → B-05 in picker mode.
- **States:**
  - Camera permission: a prompt explains why; if denied, an instruction to re-enable plus manual search.
  - Errors: `QR_MALFORMED` ("This isn't a BARBER CLUB member code"; a card-link QR gets a specific hint); `QR_NOT_FOUND` ("Code not recognised — search by phone"); `RATE_LIMITED`.
  - The scanner keeps running after errors and debounces the same code for 3 seconds.
- **Responsive:** tablet landscape shows the camera left and the panel right; desktop without a camera defaults to search with a "Use camera" toggle.

### B-05 Customer search and list

- **Purpose:** find customers.
- **Route:** `/t/:slug/customers`.
- **Permission:** `customers:read`.
- **Layout:** search field (autofocus; digits → phone; 8-character code → member code), filter chips (Active, Has reward, Inactive > N days, Deactivated), DataTable with columns name, phone (masked), member code, progress dots, rewards, last visit. Phone layout is a list of cards.
- **Actions:** open profile (B-07), "Register customer" (B-06), export (owner: `POST /customers/exports` → toast with a download link when ready).
- **States:** empty with no customers → register CTA; no results → "No match — register a new customer with this phone?" (pre-fills B-06).

### B-06 Customer registration

- **Purpose:** register a customer at the counter.
- **Route:** sheet/dialog from the scanner or customers list.
- **Permission:** `customers:create`.
- **Fields:** first name*, last name, phone* (PhoneInput +216; "Customer has no phone" checkbox per [DEC-21]), email, home branch, language, marketing consent (unticked by default; channels).
- **Action:** `POST /customers` (IK).
- **Success:**
  - A full-panel **handoff QR** with "Ask the customer to scan this with their phone camera to open their card", plus "Copy link" and "Done".
  - The QR auto-hides after 2 minutes.
  - Then "Record a visit now?" → B-08.
- **Errors:**
  - `PHONE_EXISTS` → "This phone belongs to {name}" with "Open profile" (and "Reactivate" if deactivated).
  - `PLAN_LIMIT_REACHED` → upgrade prompt (owner) or "Ask the owner" (others).

### B-07 Customer profile

- **Purpose:** everything about one customer.
- **Route:** `/t/:slug/customers/:id`.
- **Permission:** `customers:read`; actions per permission.
- **Wireframe (desktop):**

```text
┌ Karim Ben Ali · Member K7Q2M9XA · Active ─────────────── [Record visit] [⋯] ┐
│ +216 •• ••• 123 · Home: Main · Since 12 Jan 2027 · Language: Français          │
├ Progress ───────────────────────┬ Rewards ─────────────────────────────────────┤
│ ●●●●●●●○○○  7 of 10             │ Free haircut · available · until 14 Apr  [Redeem] │
│ Rules: v2 (10 visits)           │ Free haircut · redeemed 2 Feb (Ali)              │
├ Tabs: Visits | Rewards | Cycles | Ledger | Wallet | Consent | Audit ────────────┤
│ 03 Mar 10:02 Haircut, Beard · Main · Ali     [Void]                              │
│ 24 Feb 16:40 Haircut · Main · Sami  (voided: wrong customer, reversed)           │
└─────────────────────────────────────────────────────────────────────────────────┘
⋯ menu: Edit · Rotate QR / card link · Adjust credits · Resync wallet · Deactivate · Anonymize
```

- **APIs:** `GET /customers/{id}`, plus `/visits`, `/rewards`, `/cycles`, `/ledger`, `/wallet`, `/consent-history`, `audit?targetId=`.
- **Actions:**
  - Record visit → B-08.
  - Redeem → B-10.
  - Void → B-09 dialog.
  - Rotate → reason dialog → new handoff QR.
  - Adjust credits (`loyalty:adjust`) → dialog: ± stepper, kind, reason (≥ 10 characters), preview "Progress becomes 8 of 10", re-auth if |n| > 3.
  - Deactivate (reason) and Anonymize (type the first name, re-auth).
- **States:** deactivated → grey header, actions limited to Reactivate; anonymized → read-only "Anonymized customer"; the Cycles tab collapses superseded cycles under "Recalculated on {date}".
- **Responsive:** phone uses a single column with progress and rewards first and tabs as a segmented control.

### B-08 Visit confirmation

- **Purpose:** confirm a completed visit; the only path that records visits.
- **Shown as:** bottom sheet (phone) or side panel (tablet/desktop) after scan or selection.
- **Permission:** `visits:create`.

```text
┌──────────────────────────────────────┐
│ Karim Ben Ali          K7Q2M9XA      │
│ ●●●●●●●○○○  7 of 10 → 8 after visit  │
│ 🎁 1 reward available  [Redeem]       │
│ Services: [✓ Haircut] [ Beard ] [ … ] │
│ Branch: Main                          │
│ ⚠ Last visit 12 min ago (cooldown)    │
│ [      Confirm visit      ]           │
└──────────────────────────────────────┘
```

- **Behaviour:**
  - Services default to the last-used service of this member.
  - Non-eligible services are shown with a "no credit" hint.
  - The Idempotency-Key is created when the sheet opens.
- **Actions:** `POST /visits`.
  - Cooldown warning from `cooldownUntil`: barbers see the button disabled with the remaining time; owners and managers see "Override" (reason).
- **Success:**
  - Full-panel animation "Visit recorded — 8 of 10".
  - If a reward was issued: "🎉 Reward unlocked: Free haircut", with "Redeem now" and "Later".
  - Auto-return to the scanner after 4 seconds (configurable).
- **Errors:** `LOYALTY_COOLDOWN_ACTIVE`, `CUSTOMER_INACTIVE`, `BRANCH_NOT_ALLOWED`, `TENANT_STATUS_BLOCKED`, `TRANSIENT_CONFLICT` (auto-retry with the same key, then "Try again").

### B-09 Visit history and void

- **Purpose:** review visits and correct mistakes.
- **Route:** `/t/:slug/visits`.
- **Permission:** `visits:read`; void per §6.
- **Layout:** filters (date range, branch, staff, status, void effect), DataTable (time, customer, services, branch, staff, credits, status/effect).
- **Void dialog:**
  1. Calls `GET /visits/{id}/void-preview` and shows the case result: "Progress 7 → 6", "Recalculation: reward R will be replaced", or, for case C, the settled warning "This visit counted toward a reward that was already redeemed. Voiding records a write-off; the customer keeps the reward."
  2. Reason (required). Case C requires a checkbox "I understand" → `acknowledgeSettled: true`.
  3. `POST /visits/{id}/void` (IK).
- **States:** empty period → "No visits in this period"; success toast with the new progress; `VISIT_ALREADY_VOIDED` refreshes the row.

### B-10 Reward redemption

- **Shown as:** confirm dialog from B-07, B-08 or B-11.
- **Permission:** `rewards:redeem`.
- **Content:** reward name, customer, expiry, branch. The single action "Redeem" calls `POST /rewards/{id}/redeem` (IK).
- **Success:** full panel "Reward redeemed".
- **Errors:**
  - `REWARD_EXPIRED` → "This reward expired on {date}" (state updated; list refreshes).
  - `REWARD_NOT_AVAILABLE` → "Already {status}".
  - `CUSTOMER_INACTIVE`.

### B-11 Reward management

- **Route:** `/t/:slug/rewards`.
- **Permission:** `customers:read`; cancel `rewards:cancel`.
- **Layout:** tabs Available · Redeemed · Expired · Cancelled; "Expiring within 7 days" filter; columns customer, reward, issued, expires/redeemed, staff, branch.
- **Actions:** Redeem (B-10); Cancel (reason dialog) → `POST /rewards/{id}/cancel`.
- **Empty states:** per tab, e.g. "No rewards available yet — they appear when customers complete their cards".

### B-12 Loyalty program settings

- **Route:** `/t/:slug/loyalty`.
- **Permission:** `loyalty:read`; edit `loyalty:manage`.
- **Layout:** form (as onboarding step 4) with a live card preview, status switch (Active/Paused, confirm dialog), and a version history table (version, date, author, summary of changes).
- **Save:** dialog "New rules apply to cards started from now on. {n} customers with cards in progress keep their current rules." → `PUT /loyalty/program`.
- **Errors:** `NO_ELIGIBLE_SERVICES` inline; success toast "Version 3 saved".

### B-13 Branch management

- **Route:** `/t/:slug/settings/branches`.
- **Permission:** `branches:manage` (others read-only).
- **Layout:** list plus create/edit sheet (name, address, phone, map pin picker → lat/lng, status).
- **Errors:** `PLAN_LIMIT_REACHED` → upgrade prompt; `NAME_TAKEN`.
- **Empty state:** never empty (the default "Main" branch exists).

### B-14 Service management

- **Route:** `/t/:slug/settings/services`.
- **Permission:** `services:manage`.
- **Layout:** sortable list (drag handle; keyboard reorder), name, price (TND), status, "eligible in current program" badge.
- **Archive:** a service used by the current program shows a warning: "Archiving removes it from new visits; the loyalty program keeps its rules until you change them."

### B-15 Staff management

- **Route:** `/t/:slug/staff`.
- **Permission:** `staff:read`; actions `staff:manage` / `staff:roles`.
- **Layout:** members table (name, email, role, branches, status, last active), pending invitations section, per-member activity drawer (visits, redemptions and voids over 30 days, from `analytics/staff`).
- **Actions:** invite (email, role, branches), resend or revoke, change role (owner, re-auth), branches, extra permissions (owner → manager: loyalty:manage, loyalty:adjust, customers:export), suspend, remove.
- **Errors:** `LAST_OWNER`, `PLAN_LIMIT_REACHED (staff_limit)`, `ALREADY_MEMBER`.

### B-16 Subscription and invoices

- **Route:** `/t/:slug/billing`.
- **Permission:** `billing:read`; actions `billing:manage`.
- **Layout:**
  - Plan card (name, interval, price, status, period end or trial end, cancel-at-period-end notice).
  - Usage bars (customers, staff, branches vs limits).
  - Actions: "Pay invoice", "Change plan", "Cancel"/"Resume".
  - Invoices table (number, date, total, status, PDF) and payments table.
- **Pay flow:** method choice (online via gateway when available; bank transfer shows bank details, the invoice number as reference, and "We'll activate when the transfer is received").
- **Return page:** "Payment processing…", polling `GET /billing/subscription` every 3 seconds for up to 2 minutes, then "We'll email you when it's confirmed". **It never shows success from the redirect itself.**
- **States:** `past_due` banner with the grace deadline; `DOWNGRADE_EXCEEDS_USAGE` dialog listing what to reduce.

### B-17 Business settings

- **Route:** `/t/:slug/settings`.
- **Permission:** `tenant:update`.
- **Sections:**
  - Profile (name, legal name, tax identifier, phone, address).
  - Branding (logo upload with crop preview; colour pickers with a contrast check; preview of card and pass) — entitlement-gated.
  - Customer card (show phone and address; self sign-up toggle with printable "Join" poster QR for `card.DOMAIN/j/{slug}`).
  - Notifications (per event and channel; disabled with a hint if not entitled).
  - Staff rules (barber void window).
- **Save:** `PATCH /t/{slug}` per section, with a toast.

### B-18 Audit history

- **Route:** `/t/:slug/audit`.
- **Permission:** `audit:read`.
- **Layout:** filters (action group, actor, date, target), timeline list (time, actor, action in plain language, target link, reason), expandable metadata (diffs; phones masked).
- **Empty state:** "No activity in this period".

---

## 23. Customer application (`card.DOMAIN`)

### 23.1 Screens

**C-01 Loyalty card (home)**

- **Route:** `/c/:token`.
- **Purpose:** show the QR, progress and rewards instantly.

```text
┌────────────────────────────┐
│ [logo]  Salon Hédi          │  ← tenant colours (if entitled)
│ Hi Karim                    │
│ ┌────────────────────────┐ │
│ │        ▓▓ QR ▓▓         │ │  ← tap → C-02 full screen
│ └────────────────────────┘ │
│ Member K7Q2M9XA             │
│ ●●●●●●●○○○  7 of 10 visits  │
│ 3 more visits to a free haircut │
│ 🎁 1 reward available until 14 Apr │
│ [ Add to Apple Wallet ]     │  ← platform + entitlement + health
│ Rewards · History · Shop    │
│ Updated 10:02 · ⚙ Remove from this device │
└────────────────────────────┘
```

- **API:** `GET /public/card`.
- **States:**
  - Loading: the cached card (if any) immediately, plus a "Refreshing…" indicator.
  - Offline: cached card with "Offline · last updated {time}" (§23.3).
  - `CARD_LINK_REPLACED`: "This card link was replaced. Ask {shop} for your new link"; cache purged.
  - `CARD_INACTIVE`: "This card is no longer active. Contact the shop"; cache purged.
  - `PROGRAM_ENDED`: "This loyalty program has ended"; cache purged.
  - `CARD_NOT_FOUND`: generic "Card not found".
- **Responsive:** max width 480 px, centered.

**C-02 QR display (full screen)**

- Maximum size, white background (screen-brightness hint text, since browsers cannot raise brightness), member code below for manual entry.
- Offline badge if the data is stale.

**C-03 Rewards**

- **Route:** `/c/:token/rewards`.
- Available rewards (name, expiry) with the text "Show your QR at the counter to redeem".
- History of redeemed, expired and cancelled rewards (the cancel reason is shown generically as "Cancelled by the shop").

**C-04 Visit history**

- **Route:** `/c/:token/history`.
- Date, branch and services. Voided visits are hidden.
- Empty state: "No visits yet".

**C-05 Shop information**

- **Route:** `/c/:token/shop`.
- Name, address with a map link, phone (tap to call, if enabled), program rules ("10 visits = Free haircut; rewards valid 90 days").

**C-06 Wallet buttons (component)**

- Official Apple and Google badges per their guidelines.
- Apple: `POST /public/card/wallet/apple/ticket` → navigate to `downloadUrl`.
- Google: `POST /public/card/wallet/google` → navigate to `saveUrl`.
- Hidden when unavailable. `WALLET_UNAVAILABLE` → "Wallet is temporarily unavailable; your card here still works".

**C-07 Consent**

- A settings sheet with toggles per channel the shop uses: "Receive offers and reminders by WhatsApp / SMS / email".
- Saving calls `PUT /public/card/consent`. The current state is shown with the date.

**C-08 Self-registration**

- **Route:** `/j/:tenantSlug` (shop poster QR).
- Shop header; fields first name, phone, consent checkbox (unticked); Turnstile.
- Success (`201`) → redirect to the new card and show "Add to home screen" guidance.
- `202` → neutral "If you're already a member, ask the staff to show your card."
- Disabled → "This shop doesn't offer online sign-up".

**C-09 Lost-card recovery**

- **Route:** `/help/lost-card`.
- v1 (staff-assisted): an explanation, "Visit {shop} — staff can send you a new card link in seconds. Your progress is safe."
- v2 [DEC-09]: phone → OTP → new link.

**C-10 Device card list**

- **Route:** `/`.
- Lists the cards saved on this device (from local storage: shop name, logo, path) with "Open" and "Remove".
- Empty: "Open your card from the link your barber gave you."

**C-11 Install prompt**

- After the second visit to a card, a dismissible "Add to home screen" hint:
  - iOS: instructions (Share → Add to Home Screen).
  - Android: the `beforeinstallprompt` button.

### 23.2 Manifest and home-screen behaviour [V2]

- V1 proposed per-card dynamic manifests, which a static Vercel host cannot generate without exposing the token. V2 uses one static `manifest.webmanifest` (name "BARBER CLUB", platform icons) **without `start_url`**. Browsers then use the current card URL as the installed start URL, so each card is installed with its own link.
- On iOS, the card page sets `apple-touch-icon` and `apple-mobile-web-app-title` to the shop's logo and name before the user adds it to the home screen.
- Per-shop icons on Android are deferred to v1.1.

### 23.3 Offline card and cache rules [V2]

| Topic | Rule |
| --- | --- |
| What is cached | (1) App shell (static assets, versioned). (2) The **last successful `GET /public/card` response per card**, stored by the service worker in Cache Storage under a key derived from `sha256(cardToken)`. (3) A device card list in `localStorage` (shop name, logo URL, card path) |
| Not cached | Visit history, rewards history, wallet tickets, consent, any `/t/*` data |
| Freshness | The card is always fetched online first (network-first, 4-second timeout) and the cache is used only on failure. Cached data shows "Offline · last updated {time}" |
| Validity | Cached card data is displayable for **7 days** after `fetchedAt`. Days 8–30 show "Card data is out of date — connect to refresh" with the QR **hidden**. After **30 days** the entry is deleted [DEC-17] |
| QR protection | The cached QR has the same privilege as an online one: it only identifies the customer to staff, who must confirm in person. **Revocation is enforced at the counter:** `qr/resolve` always runs online on the staff device, so a revoked QR shown from a stale cache returns `QR_NOT_FOUND`. Offline caching cannot undermine revocation |
| Revoked credentials | Next online load returns `410 CARD_LINK_REPLACED` or `CARD_INACTIVE` → the service worker deletes that card's cache entry and the device-list item, and shows the explanation |
| Reconnect | On `online` events and app focus, refresh the card. If the response's QR value differs from the cached one, replace it (rotation) |
| Shared device | "Remove from this device" deletes the cache entry and list item (`caches.delete` + `localStorage` removal). The card page never shows phone, last name or history offline |
| Lost device | The customer asks the shop to rotate the card link. Any copy on the lost device stops working at its next online load. While offline, it can show only first name, shop, progress and a QR that no longer resolves |
| Tenant isolation | Cache entries are per card token. No endpoint aggregates across shops; the device list holds only display data |
| Sign-out equivalent | Not applicable (no account). "Remove" is the equivalent |

### 23.4 Customer app performance

- Initial JS ≤ 90 KB gzip.
- LCP < 1.5 s on a mid-range Android over 4G.
- One API call per card render.
- System fonts (Arabic and Latin).
- The QR is rendered client-side as SVG.

---

## 24. Super Admin application (`admin.DOMAIN`)

All screens require a platform session with TOTP. Destructive actions require TOTP re-authentication and a reason. Every tenant-data view prompts for an access reason, which is sent as `X-Access-Reason`.

| ID | Screen | Purpose and layout | Main actions → API | Permission | States |
| --- | --- | --- | --- | --- | --- |
| A-01 | Sign in + MFA | Email/password, then TOTP; recovery code link | `/platform/auth/*` | — | Lockout, invalid code |
| A-02 | Platform dashboard | KPI tiles (tenants by status, paid tenants, MRR, new subscriptions, cancellations, churn, failed payments), MRR trend (12 months), wallet health and dead-letter summary, trials ending in 7 days | `GET /overview` | `platform:analytics` (+ revenue) | Revenue tiles hidden for support |
| A-03 | Tenants list | Search (name, slug, owner email, phone), filters (status, plan, trial ending), table (name, status, plan, customers, created, MRR) | `GET /tenants` | `platform:tenants:read` | Empty search state |
| A-04 | Tenant detail | Header with status and actions; tabs: Overview (owners, usage vs limits, onboarding step), Subscription, Invoices & payments, Status history, Wallet health, Data (customers and visits behind a reason prompt, masked phones with per-record reveal), Audit | `GET /tenants/{id}`, `/tenants/{id}/customers`, `/visits`, `/audit`, `POST /tenants/{id}/status` | read / `tenant_data:read` / `tenants:status` | `INVALID_TRANSITION` |
| A-05 | Subscription management | Per-subscription editor: plan, trial end, overrides with expiry; change log | `PATCH /subscriptions/{id}` | `platform:billing` | Validation per entitlement registry |
| A-06 | Plans and entitlements | Plan list; editor (prices per interval in TND with millime precision, trial days, public flag); entitlement grid validated against the registry; retire plan | `/plans*` | `platform:plans` (+ TOTP for prices) | Confirm dialog for price changes (applies to new and renewing subscriptions) |
| A-07 | Payments | Tabs: Pending, Failed, Needs review, Succeeded, Refunds; "Record manual payment" form (invoice search, amount, method, reference, received date); refund wizard (amount → credit note preview → confirm) | `/payments*`, `/payment-events*` | `platform:billing` | Duplicate-reference error; `needs_review` explanation |
| A-08 | Invoices and credit notes | Table (number, tenant, type, total, status, issued, due); PDF; void (reason); create credit note | `/invoices*`, `/credit-notes` | `platform:billing` | Voided invoices keep their number (explained in UI) |
| A-09 | Platform users | Users and roles; invite; revoke; force MFA reset | `/users*` | `platform:users` | Account separation error |
| A-10 | Support actions | Guided actions with a checklist (verify the requester's identity): resend owner invitation, reset owner MFA, unlock user; each needs a reason | `/support/*` | `platform:support_actions` | Success writes audit |
| A-11 | Audit logs | Filters (actor, tenant, action group, date), timeline | `GET /audit` | `platform:audit` | Scoped by role |
| A-12 | Wallet health | Per provider: availability, certificate expiry countdown, issuer approval status, sync success rate, undelivered passes, per-tenant failures; dead-letter list with retry | `/wallet-health`, `/jobs/dead-letter`, `POST /jobs/{id}/retry` | `platform:wallet_health` | Degraded banner |
| A-13 | Platform configuration | Typed editors for grace and retention durations, default trial days, wallet flags, tax rules (effective-dated, with an "[EXT-05] confirmed by" field), maintenance banner | `/config` | `platform:config` (+ TOTP) | Validation per key |
| A-14 | Approvals | Pending two-person approvals (purge): request, approve or reject; executed history | `/approvals*`, `POST /tenants/{id}/purge` | `platform:approvals` / `platform:tenants:purge` | Self-approval blocked |

**Responsive:** desktop-first (≥ 1024 px). Tablet is supported read-only, and phone layouts are not required.

---

## 25. Security threat model

L = likelihood and I = impact before mitigation (H/M/L). Every high-impact threat has at least two independent controls and an automated test (§26).

| Threat | L / I | Controls | Automated verification |
| --- | --- | --- | --- |
| Cross-tenant data leakage | M / H | Membership-derived context; explicit filters; forced fail-closed RLS; composite FKs; per-request membership check | RLS suite, cross-tenant route matrix, pool-reuse test (§26.4) |
| Broken object-level authorization | H / H | Every `{id}` is resolved inside the tenant transaction; `404` for foreign ids; UUIDs | Generated route × foreign-id matrix |
| Privilege escalation inside a tenant | M / H | Permission registry, resource rules (branch, own-visit window, manager → barbers only), last-owner lock, re-auth | Generated RBAC matrix |
| Platform credential misuse | L / H | Separate `admin-api` service holds the only `bc_platform` credentials; MFA; reason header; per-call audit; no loyalty writes by grant; two-person purge | Platform route tests; grant catalog test; approval tests |
| Card-to-staff privilege bleed | M / H | Host-only cookies; public router without session middleware; `credentials: 'omit'`; card bearer token only in a header | Test: a request to `/public/*` carrying a staff cookie is treated as anonymous; the card app sends no cookies (Playwright) |
| CSRF (including from a compromised sibling subdomain) | M / M | SameSite=Strict + CSRF token + exact `Origin` allow-list per surface | Missing or wrong token or Origin → `403` |
| Session hijacking | L / H | 256-bit opaque ids, hashed at rest, `__Host-` cookies, rotation, idle and absolute expiry, HSTS | Cookie attribute assertions; rotation test |
| Password attacks | H / M | Argon2id; breached-list check; lockout; rate limits; Turnstile; uniform errors | Lockout and rate-limit tests |
| QR token theft or replay | M / M | QR only identifies; staff confirmation; cooldown; idempotency; rotation; online-only resolution | Revoked/foreign QR → `404`; replay → one visit |
| Credential confusion (card ↔ QR) | L / M | Distinct prefixes, format validation, domain-separated hashes, kind filter | QR to card endpoint → `422`; card token to resolve → `422` |
| Duplicate visits | H / M | Customer mutex, cooldown, idempotency, unique ledger credit per visit | 20-way concurrency test |
| Duplicate redemption | M / H | Conditional update + mutex + terminal-state trigger | 20-way concurrency test |
| Loyalty tampering (direct progress edit) | L / H | No API; ledger immutability; deferred balance trigger; reconciliation | `UPDATE earned_credits` without ledger fails at commit |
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
- An external penetration test before paid launch (Phase 11).

**Privacy roles:**

- The barbershop is the data controller for its customers; BARBER CLUB is the processor.
- A tenant DPA template is required.
- INPDP declaration and authorization requirements must be confirmed by a Tunisian lawyer [EXT-06]. GDPR alignment applies if EU residents are served.

---

## 26. Testing strategy

### 26.1 Environment

- **Database:** a real PostgreSQL 17 through Testcontainers (locally) and a GitHub Actions service container.
  - `db/roles.sql` and all migrations are applied.
  - Application code under test connects as `bc_app` (and `bc_platform` for admin-api tests), never as owner.
- **Tools:** Vitest (unit and integration), Supertest (HTTP), fast-check (properties), Playwright (E2E and PWA), k6 (load).
- **Clock:** a controllable test clock is injected (§3.5), so time-based rules are tested deterministically.
- **Factories:** `createTenant({plan, program})` returns owner, manager and barber sessions, a branch, services and an active program. Each test uses its own tenant, so tests run in parallel safely.
- **External fakes:**
  - APNs: a local HTTP/2 server.
  - Google Wallet: a recorded HTTP fake.
  - Payment gateway: an in-memory fake implementing `PaymentProvider`.
  - Email: a capture adapter.
  - Staging uses the real sandboxes.

### 26.2 Unit tests

| Area | Required cases (assert exact outputs) |
| --- | --- |
| `creditsForVisit` | Program paused → 0; no eligible service → 0; `allServicesEligible` → 1; mixed services → 1 |
| `allocateCredits` | Exact completion; overflow across a version change with a smaller `required`; `n = required` from 0; negative never allowed here |
| `rewardFor` | Validity null → no expiry; 90 days → `expires_at` exact; DST-free UTC arithmetic |
| `classifyVoid` | NC, A, B, C including "K unsettled but a later cycle settled" → C, and staff-cancelled reward → settled |
| `replayTail` | Determinism (same input → identical plan); version sequence honoured; extra cycles use fallback; expired rewards when completion + validity ≤ now; always exactly one active cycle at the end |
| Cooldown | Boundary at exactly `min_minutes`; override |
| Money | `round_half_up` on .5 millime cases; VAT per line; stamp duty; proration across 28/30/31-day months and annual periods |
| Tokens | Formats, prefixes, domain separation (QR token never matches the card hash), key-version dual lookup |
| Entitlements | Plan + overrides merge, override expiry, unknown key rejection |
| Permissions | Role bundles + extra permissions; grantable set enforcement |
| Settings | `TenantSettingsV1` defaults and validation |

### 26.3 Loyalty property-based tests (model-based)

- **Generator:** random command sequences of length 1–200 over 1–3 customers, using these commands:
  - `visit(services, advanceMinutes)`, `void(randomVisit, acknowledgeSettled?)`, `redeem(randomReward)`, `cancel(randomReward)`;
  - `adjust(±n, kind)`, `changeRules(required, validity)`, `pause/activate`;
  - `advanceTime(days)` followed by `runExpiryJob`.
- **Against the pure model:** after every step, assert invariants I1–I12 (§11.4) and that `replayTail` is deterministic. 200 runs per PR, 10,000 nightly.
- **Against the real services and database:** the same command sequences, 50 runs per PR and 1,000 nightly. After each step:
  - query the database and assert I1–I12 with SQL;
  - assert that the database state equals the pure model's state (progress, reward statuses, cycle sequence);
  - assert that no settled cycle's ledger sum, counters or reward changed (I12).
- Shrinking is enabled. Failing seeds are stored as regression fixtures.

### 26.4 PostgreSQL RLS and cross-tenant tests (merge-blocking)

1. **Catalog:** every table with `tenant_id` has RLS enabled and forced, plus a `tenant_isolation` policy; `tenants` has `tenant_self`; no tenant table grants `DELETE` to `bc_app` except `membership_branches` and `wallet_registrations`; `bc_platform` has no write grant on loyalty tables; `bc_app` has no grant on `audit_logs` partitions.
2. **No context:** for every RLS table, as `bc_app`: `select count(*)` = 0, and an insert raises.
3. **Cross context:** seed tenants A and B. With A's context, selects and updates of B's rows by id affect 0 rows; inserts with B's `tenant_id` fail.
4. **Pool reuse:** one physical connection runs a tenant A transaction and then a tenant B transaction. B sees no A rows, and after commit a query with no context returns 0 rows.
5. **Composite FK:** with A's context, insert a visit referencing B's customer id → `foreign_key_violation`.
6. **Resolvers:** `PUBLIC` cannot execute; `proconfig` contains the `search_path`; outputs match their documented columns; `apple_serials_for_device` returns serials across tenants only for that device.
7. **Route matrix (generated from the route registry):** for every tenant route with an `{id}`, call it as A's owner with B's ids → `404`. Assert database row counts and `updated_at` values for B are unchanged.
8. **Worker:** a job with tenant A's payload cannot read or write B's rows, even when a handler bug passes B's id (asserted through an injected faulty handler).

### 26.5 RBAC permission matrix

- Generated from `permissions.ts`: for every role, extra-permission combination and permission-protected route, assert allowed → not `403`, denied → `403 FORBIDDEN`, with no database change on denial.
- Resource rules: barber outside branch → `403 BRANCH_NOT_ALLOWED`; barber voiding another member's visit or after the window → `403`; manager inviting a manager → `403`; last owner → `409 LAST_OWNER`.
- Platform matrix: support cannot see revenue, billing admin cannot read tenant data, and no platform role can create a visit (`403`, plus a database grant test).

### 26.6 Concurrency tests (N parallel connections released by a barrier)

| Scenario | Assertion (database state, not just status codes) |
| --- | --- |
| 20 × same visit request, same key | Exactly 1 `visits` row; 1 ledger credit; 20 identical responses |
| 20 × visit, different keys, cooldown 240 | 1 credited visit; 19 × `409 LOYALTY_COOLDOWN_ACTIVE` |
| 20 × visit, cooldown 0, customer at 9/10 | 20 credited visits; exactly 2 completed cycles; exactly 2 rewards; balances hold |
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
- Network log: no card token in any API URL; no `Cookie` header on API requests.

**E2E journeys** (staging-like stack with fakes; on merge to `main` and nightly):

1. Owner registers → verifies email (captured) → creates shop → sets loyalty to 3 visits → starts trial → invites barber → activates.
2. Barber accepts invitation → registers a customer → handoff link opens the card in a second browser context.
3. Barber scans the QR (camera mocked with an image stream) → confirms 3 visits with cooldown 0 → the card shows a reward → redeem → the card shows it redeemed.
4. Void a visit in a completed unsettled cycle → recalculation visible on the profile → void in a settled cycle requires acknowledgement.
5. Wallet: Apple download returns a valid `.pkpass`; Google save URL generated; a visit triggers sync calls on the fakes.
6. Billing: trial expires (clock) → banner → checkout via fake gateway → webhook → `active`.
7. Suspended tenant cannot record visits but can redeem.
8. Arabic locale run of journeys 1–3 with RTL screenshot comparison.

**Performance (k6, staging, Phase 11):**

- 200 tenants × 2,000 customers seeded.
- 50 visits/s sustained for 15 minutes: p95 `POST /visits` < 300 ms, error rate < 0.1%.
- 300 card loads/s: p95 < 200 ms.
- Analytics p95 < 500 ms on a 50,000-customer tenant.
- The wallet queue drains 10,000 updates in < 10 minutes with fakes.
- `EXPLAIN` checks in CI for the top 15 queries (they must use the listed indexes).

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
| Migrations | Railway pre-deploy command `node dist/migrate.js` as `bc_owner` (owner URL available **only** to the pre-deploy step); a failed migration aborts the deploy |
| PostgreSQL | Railway Postgres for staging and the pilot. **Before paid launch:** managed PostgreSQL with PITR and EU region close to Tunisia (Neon, Supabase, Crunchy Bridge, AWS RDS, or Railway if PITR is confirmed [DEC-14], [EXT-09]) |
| Object storage | Cloudflare R2 (or another S3-compatible store): public bucket `assets` (logos, pass images) behind `assets.DOMAIN`; private bucket for exports, invoice PDFs and backups |
| Email | Provider with an EU region, domain authenticated (SPF, DKIM, DMARC) [DEC-13], [EXT-08] |
| Region | EU West for Railway and the database (latency to Tunisia) |

### 27.3 Environment variables

| Variable | `api` | `admin-api` | `worker` | Pre-deploy |
| --- | --- | --- | --- | --- |
| `DATABASE_URL_APP` (bc_app) | ✓ | — | ✓ | — |
| `DATABASE_URL_PLATFORM` (bc_platform) | — | ✓ | — | — |
| `DATABASE_URL_OWNER` (bc_owner) | — | — | — | ✓ |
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

## 28. Development roadmap

### 28.1 Overview

- **Engineering effort:** about **32 person-weeks**. This is a rough estimate for experienced full-stack developers using this plan.
- **Calendar time** depends on team size and on **external waiting time, which is not included** and is not under engineering control. With two developers working in parallel after Phase 5, expect roughly 22–26 weeks of engineering calendar time.
- **No delivery date is promised.** Dates are set only after DEC-01–03 are answered and EXT-01/02/04 timelines are known.

```mermaid
flowchart LR
  P1["P1 Foundation, spikes,<br/>UX prototypes · 2 wk"] --> P2["P2 Identity, tenancy, RLS · 2.5 wk"]
  P2 --> P3["P3 Onboarding, RBAC,<br/>plans + trials · 2.5 wk"] --> P4["P4 Customers, credentials,<br/>minimal scanner + card · 2.5 wk"]
  P4 --> P5["P5 Loyalty engine + ledger,<br/>visit flow · 3.5 wk"]
  P5 --> P6["P6 Full staff app + PWA card · 4 wk"] --> P11["P11 Hardening + launch · 3 wk"]
  P5 --> P7["P7 Wallet foundation · 1.5 wk"]
  P7 --> P8A["P8A Apple adapter · 2 wk"] --> P11
  P7 --> P8B["P8B Google adapter · 2 wk"] --> P11
  P3 -.->|"models exist"| P9
  P5 --> P9["P9 Billing core + Super Admin · 3.5 wk"] --> P10["P10 Payment gateway, notifications,<br/>advanced analytics · 3 wk"] --> P11
  E1(["EXT-01 Apple"]) -.-> P8A
  E2(["EXT-02/03 Google"]) -.-> P8B
  E4(["EXT-04 Gateway"]) -.-> P10
  E5(["EXT-05/06 Tax, legal"]) -.-> P9 & P11
  U(["Pilot shops test with real users"]) -.-> P4 & P5 & P6
```

**Critical path:** P1 → P2 → P3 → P4 → P5 → P6 → P11.

**Parallel lanes after P5:**

- **Wallet:** P7, then P8A ∥ P8B.
- **Business:** P9 → P10.

P9 may start after P3 if a second developer is available, because its models depend only on tenants and subscriptions.

### 28.2 Phases

#### Phase 1 — Foundation, technical spikes and UX discovery (2 weeks)

- **Objectives:** a deployable skeleton with all conventions fixed; risky assumptions verified; low-fidelity UX validated with real barbers.
- **Tasks:**
  - Monorepo, TypeScript strict, ESLint boundaries, Express 5 with problem+json and request id, pino, Zod env per surface, `/healthz` `/readyz`, Docker image, three Vite apps with Tailwind, `packages/ui` tokens, i18n with RTL scaffold.
  - `db/roles.sql`, migration 0001, Kysely, `withTenantTx` skeleton, retry wrapper, test Clock.
  - CI with a Postgres service container.
  - Vercel and Railway staging on `staging-*.DOMAIN`.
- **Spikes (each ends in an ADR):**
  - pg-boss transactional send (else outbox);
  - `passkit-generator` signing with a development certificate;
  - `BarcodeDetector`/zxing scanning on iOS Safari and Android Chrome;
  - host-only cookie + CSRF flow across `staging-app` → `staging-api`.
- **UX:** low-fidelity prototypes of the scanner + confirm, customer profile, card and onboarding, tested with 2–3 barbershops [EXT-12]; findings logged.
- **External:** start EXT-01, EXT-02, EXT-04 applications; register the domain (EXT-07); engage an accountant and a lawyer (EXT-05/06).
- **Dependencies:** DEC-01, DEC-02, DEC-03.
- **Deliverables:** running staging; ADRs; prototype test report; external application tracker.
- **Acceptance criteria:**
  - [ ] PR to `main` auto-deploys `api`, `admin-api`, `worker` and three apps to staging; `/readyz` green.
  - [ ] Spike ADRs merged; any failed spike has a documented fallback.
  - [ ] Prototype tests completed with ≥ 2 shops; the scanner-confirm flow is validated under 10 s on paper or clickable prototype timing.
- **Testing:** CI smoke test; migration apply test.
- **Risks:** decision churn (mitigation: ADRs); late external applications (mitigation: start in week 1).

#### Phase 2 — Identity, tenancy and RLS (2.5 weeks)

- **Objectives:** secure identity and proven tenant isolation before any business data.
- **Backend:**
  - Register, verify, login/logout, sessions with `__Host-` cookies, CSRF + Origin checks, password reset, re-auth, TOTP (platform mandatory).
  - Rate limiter, `auth_events`.
  - `resolveTenant`, `requirePermission`, `requireTenantStatus`, audit service.
  - `admin-api` surface with platform login.
- **Database:** migrations 0002–0004, `enable_tenant_rls`, resolvers for memberships and invitations, `v_member_profiles`.
- **Frontend:** auth screens (B-01, A-01), app shells.
- **Dependencies:** P1; EXT-08 (email) for verification emails (a capture adapter is used until then).
- **Deliverables:** working sign-in on both surfaces; RLS test suite.
- **Acceptance criteria:**
  - [ ] §26.4 tests 1–4 pass; the catalog test runs in CI.
  - [ ] Cookies have `__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`, no `Domain`; the staff cookie is never sent to `admin-api` (verified in staging).
  - [ ] Wrong or missing CSRF token or Origin → `403`; lockout after 5 failures; password reset revokes all sessions.
  - [ ] The worker cannot connect as `bc_platform` (credential absent; asserted at boot).
- **Testing:** unit (password, tokens, TOTP); integration (auth flows); security (RLS, CSRF, rate limits).
- **Risks:** RLS misconfiguration (mitigation: catalog test from day one).

#### Phase 3 — Onboarding, RBAC, plans and trials (2.5 weeks)

- **Objectives:** an owner creates a shop, picks a plan, starts a trial and invites staff.
- **Backend:**
  - Onboarding endpoints; tenant profile, branding uploads (re-encoding), settings.
  - Branches, services, invitations, memberships, extra permissions.
  - Permission registry; tenant status machine (transitions without payment).
  - Plans, entitlements, trial subscriptions, `trial_grants`.
  - Entitlement service with L1c limit locks.
- **Database:** migrations 0003 (complete) and 0005; plan seed.
- **Frontend:** B-02 onboarding (steps 1–3, 5), B-13, B-14, B-15, B-17 (profile, branding).
- **Dependencies:** P2.
- **Deliverables:** onboarding to `trial`; staff management.
- **Acceptance criteria:**
  - [ ] Full onboarding to `trial` in staging; second trial with the same email or phone → `409 TRIAL_ALREADY_USED`.
  - [ ] The generated RBAC matrix (§26.5) passes; last-owner protection works under concurrency.
  - [ ] Plan limits are enforced for staff and branches (`402`), including the concurrent-creation test.
  - [ ] Uploaded logos are re-encoded; non-images are rejected.
- **Testing:** RBAC matrix, invitation expiry, onboarding atomicity (failure mid-way leaves nothing behind).
- **Risks:** permission sprawl (mitigation: a single registry).

#### Phase 4 — Customers, credentials, minimal scanner and card (2.5 weeks)

- **Objectives:** shops register and find customers; customers open a working card; **first real-device field test**.
- **Backend:**
  - Customers CRUD, search (trigram, phone suffix, member code), duplicate handling, deactivate/reactivate/anonymize, consent events.
  - Credentials issue/rotate with domain-separated hashing and key versions; `qr/resolve`; `resolve_card_link`; public card endpoint (progress placeholder until P5).
  - Exports.
- **Database:** migration 0006.
- **Frontend:** B-05, B-06, B-07 (details tab), minimal B-04 scanner; card C-01/C-02 minimal (online only).
- **Dependencies:** P3.
- **Deliverables:** staging build used by one pilot shop for registration and scanning only (no loyalty yet).
- **Acceptance criteria:**
  - [ ] The same phone is allowed across tenants and rejected within a tenant (`PHONE_EXISTS` with id).
  - [ ] A rotated QR returns `QR_NOT_FOUND`; a QR posted to the card endpoint and a card token posted to `qr/resolve` both return `422`.
  - [ ] QR payloads contain no PII (test inspects the payload); the database stores only hashes (catalog check: no token columns).
  - [ ] The card app sends no cookies, and the card token never appears in API URLs (Playwright network check).
  - [ ] Search p95 < 150 ms on 50,000 customers (`EXPLAIN` uses `customers_name_search`).
  - [ ] Field test: QR scanning works on the pilot's devices (iOS and Android) in shop lighting; findings logged.
- **Testing:** token unit tests; cross-tenant QR; rate limits; anonymization.
- **Risks:** camera reliability (mitigation: manual search; early device test).

#### Phase 5 — Loyalty engine, ledger and visit flow (3.5 weeks)

- **Objectives:** correct, concurrency-safe loyalty accounting with real use.
- **Backend:**
  - Pure engine; program versions; T1–T7 (§11); idempotency; lock hierarchy; retry wrapper.
  - Deferred balance and reward triggers; reward transition trigger.
  - Expiry and reminder jobs; reconciliation job.
  - Transactional job enqueue (`wallet.customer_changed` logged by a no-op consumer until P7).
- **Database:** migrations 0007–0009.
- **Frontend:** B-08 confirm flow, B-09 with void preview, B-10, B-11 (basic), B-12; profile tabs (cycles, ledger); card shows real progress and rewards.
- **Dependencies:** P4.
- **Deliverables:** **alpha pilot** — one shop runs real visits on staging-grade production data with backups, under a written pilot agreement.
- **Acceptance criteria:**
  - [ ] All §26.3 property tests (PR budget) and §26.6 concurrency tests pass, with zero deadlocks recorded.
  - [ ] Committing a projection mismatch fails (trigger test); progress cannot be edited without ledger entries.
  - [ ] Redeeming an expired reward returns `410`, and the reward is `expired` **after** the request (committed).
  - [ ] Void cases NC/A/B/C behave as in §11.8, including full cancellation columns on recalculation.
  - [ ] Pilot: ≥ 2 weeks of real visits with zero reconciliation violations.
- **Testing:** unit, property (model vs database), concurrency, integration for every transaction.
- **Risks:** void edge cases (mitigation: property tests, case C write-off rule); pilot feedback scope creep (mitigation: a backlog triage per week).

#### Phase 6 — Full barbershop app and customer PWA (4 weeks)

- **Objectives:** complete daily operation on real devices; offline-capable card.
- **Frontend:**
  - All B-screens complete, including the dashboard (B-03), audit (B-18), settings sections and tenant status banners.
  - Card C-01–C-11 with service worker, offline rules (§23.3), device list, install prompts, consent, self sign-up (Turnstile), lost-card help.
  - Full Arabic RTL pass.
- **Backend:** analytics endpoints (basic + advanced gated), audit query API, public join endpoints.
- **Dependencies:** P5; Arabic reviewer (EXT-13); pilot shops (EXT-12).
- **Deliverables:** pilot expanded to 2–3 shops.
- **Acceptance criteria:**
  - [ ] Scanner-to-confirmed visit under 10 s median, measured with pilot staff on mid-range Android.
  - [ ] Card LCP < 1.5 s on throttled 4G; offline display after one online load; 7- and 30-day rules and `410` purge pass (§26.10).
  - [ ] All screens have loading, empty, error and success states per §21.4, verified by a UI review checklist in French and Arabic.
  - [ ] Accessibility: axe checks with no serious violations on key screens; keyboard navigation of the dashboard.
- **Testing:** Playwright journeys 1–3, 7, 8; PWA tests; visual RTL snapshots.
- **Risks:** iOS PWA quirks (mitigation: the device matrix from P4 onward).

#### Phase 7 — Wallet foundation (1.5 weeks)

- **Objectives:** a provider-independent wallet pipeline, proven with a fake provider.
- **Backend:** `PassContent`, `WalletProvider` interface, `wallet_passes` lifecycle, update service, leases, stale-skip, job registry entries, dead-letter service, reconciliation job, health model, platform flags.
- **Database:** migration 0010; resolvers `resolve_wallet_pass`, `apple_serials_for_device`.
- **Frontend:** wallet status tab (B-07); A-12 Wallet health (basic); card buttons hidden behind flags.
- **Dependencies:** P5 (event contract), P6 (card).
- **Acceptance criteria:**
  - [ ] With the fake provider: duplicate and out-of-order jobs deliver exactly the latest content; the lease prevents concurrent calls; dead letters are visible and retryable.
  - [ ] Loyalty transactions are unaffected when the provider fake is down (visit latency unchanged; no rollbacks).
- **Testing:** §26.8 pipeline tests.
- **Risks:** pg-boss limits (mitigation: the outbox fallback decided in P1).

#### Phase 8A — Apple Wallet adapter (2 weeks, parallel with 8B)

- **Tasks:** pass build and signing, images and localization, ticketed download, PassKit web service, APNs over HTTP/2, certificate check job, branch locations.
- **Dependencies:** P7; EXT-01 (development certificate for staging; production certificate for launch).
- **Acceptance criteria:**
  - [ ] Pass installs on a physical iPhone from the card; a visit updates it within 60 s (p95) with the change message.
  - [ ] QR rotation updates the barcode; deactivation voids the pass; contract tests pass.
  - [ ] Expired-certificate simulation hides the button and returns `503 WALLET_UNAVAILABLE`.
- **Risks:** enrollment delay (mitigation: ship the PWA without Apple Wallet; the flag stays off).

#### Phase 8B — Google Wallet adapter (2 weeks, parallel with 8A)

- **Tasks:** class per tenant, object per pass, save JWT, patch updates, state changes, quota-aware concurrency.
- **Dependencies:** P7; EXT-02 (demo mode is enough for development); EXT-03 for production enablement.
- **Acceptance criteria:**
  - [ ] Save works for demo test accounts; a visit updates the object within 60 s (p95); deactivation sets `INACTIVE`.
  - [ ] Production flag remains off until EXT-02 publishing access **and** EXT-03 availability are confirmed.
- **Risks:** not available in Tunisia (mitigation: the PWA covers Android; the feature stays dormant).

#### Phase 9 — Billing core and Super Admin (3.5 weeks)

- **Objectives:** BARBER CLUB can invoice, record manual payments and run tenant lifecycles.
- **Backend:**
  - Invoices with gapless numbering, invoice lines, tax rules (effective-dated config), PDF rendering.
  - Manual payments, refunds, credit notes; activation transaction.
  - Lifecycle jobs (§14.4); plan changes and proration; entitlement overrides.
  - Platform endpoints (§19.11); approvals; purge function; platform metrics.
- **Database:** migrations 0011–0012.
- **Frontend:** B-16; admin A-02 to A-14.
- **Dependencies:** P3 (models), P5; **EXT-05 for real invoices** (development proceeds with placeholder tax rules flagged "unconfirmed").
- **Acceptance criteria:**
  - [ ] Trial → past_due → suspended → manual payment → active works end to end with a controlled clock (§26.9).
  - [ ] Concurrent issuance produces consecutive numbers with no gaps; a forced rollback leaves no gap; issued invoices are immutable.
  - [ ] Every platform tenant-data read creates an audit row before data is returned; purge requires a second super admin.
  - [ ] A real invoice cannot be issued while `billing.tax_rules` is marked unconfirmed (hard check).
- **Risks:** tax and legal uncertainty (mitigation: the configuration-driven rules and the hard check).

#### Phase 10 — Payment gateway, notifications and advanced analytics (3 weeks)

- **Objectives:** self-serve online payments; email notifications; full analytics.
- **Tasks:**
  - Chosen gateway adapter [DEC-12], webhook ingestion, verification and reconciliation.
  - Notification service + email channel, templates in fr/ar/en, quiet hours, dedupe.
  - Advanced analytics; admin revenue analytics.
- **Dependencies:** P9; EXT-04 (sandbox for development, merchant account for production); EXT-06 for customer messaging.
- **Acceptance criteria:**
  - [ ] Sandbox payment activates only via server-verified status; forged, replayed and mismatched webhooks behave as in §26.9; lost webhooks are recovered by reconciliation.
  - [ ] Customer messages are suppressed without consent (recorded with reason); wallet updates are unaffected by messaging settings.
  - [ ] Analytics p95 < 500 ms on the seeded large tenant.
- **Risks:** weak gateway authenticity (mitigation: always fetch status server-side).

#### Phase 11 — Hardening and production launch (3 weeks)

- **Tasks:**
  - k6 load tests; external penetration test and fixes.
  - **Backup restore drill** (dump + PITR) with timing.
  - Production environment on managed PostgreSQL with PITR [DEC-14], alerts and runbooks.
  - Legal pages (terms, privacy, DPA) and INPDP steps [EXT-06].
  - Production wallet flags only where approvals are complete.
  - Pilot → first paying cohort.
- **Dependencies:** all prior phases; EXT-05, EXT-06, EXT-07, EXT-09.
- **Acceptance criteria:** §29 fully checked.
- **Risks:** pen-test findings late (mitigation: security tests in CI from P2).

---

## 29. Launch acceptance criteria

**Isolation and security**

- [ ] RLS catalog, no-context, cross-context, pool-reuse and composite-FK tests pass; route matrix shows 0 cross-tenant reads or writes.
- [ ] Generated RBAC matrix passes for all roles and extra-permission combinations.
- [ ] `bc_platform` credentials exist only in `admin-api`; platform tenant-data reads are audited before data is returned.
- [ ] Cookies and CSRF/Origin behaviour verified on production domains; the card app sends no cookies.
- [ ] gitleaks clean across history; frontend bundles contain no secrets.
- [ ] External penetration test: no open high or critical findings.

**Loyalty correctness**

- [ ] 10 eligible confirmed visits → exactly 1 reward and a new cycle at 0/10.
- [ ] Concurrency tests (§26.6) pass, with zero deadlocks in 1,000-iteration nightly runs.
- [ ] Rule changes leave active cycles unchanged; version history visible.
- [ ] Void cases behave per §11.8; recalculation cancellations populate all required columns; settled history unchanged (I12).
- [ ] Expired rewards can never be redeemed, and the expiry is committed on attempt (`410`).
- [ ] Reconciliation over the pilot period reports zero violations.

**Product**

- [ ] Onboarding to an active program in under 10 minutes without help (pilot owners).
- [ ] Scan-to-confirm under 10 s median on mid-range Android.
- [ ] Card LCP < 1.5 s on 4G; offline rules verified.
- [ ] French and Arabic complete; Arabic reviewed by a native speaker.

**Wallets** (independent; launch without them if not ready)

- [ ] Apple: EXT-01 complete; install and update verified on a physical iPhone; certificate expiry monitored.
- [ ] Google: EXT-02 publishing access and EXT-03 availability confirmed; update verified on a physical Android device. Otherwise the flag stays off.

**Billing**

- [ ] EXT-05 confirmations recorded in `billing.tax_rules` (unconfirmed flag cleared).
- [ ] Manual payment flow verified in production; gateway flow verified if EXT-04 is complete (otherwise manual-only launch).
- [ ] Forged or replayed payment notifications never activate a subscription.

**Operations**

- [ ] Restore drill within the last 30 days meets RPO/RTO targets (§26.11).
- [ ] Alerts tested end to end; runbooks written.
- [ ] Terms, privacy policy and DPA published; INPDP obligations handled (EXT-06).

---

## 30. Technical risks

| Risk | Likelihood | Impact | Mitigation | Phase |
| --- | --- | --- | --- | --- |
| Apple enrollment or certificate delayed | M | M (Apple Wallet only) | Start in week 1; PWA launch independent; flag off | P1, P8A |
| Google Wallet unavailable for Tunisian users or publishing delayed | M | M | EXT-03 test early; flag off; PWA covers Android | P1, P8B |
| No local gateway with verifiable webhooks or recurring support | M | M | Server-side status fetch; reconciliation; invoice-based renewals; manual payments at launch | P10 |
| Tax and invoice rules differ from assumptions | M | H (legal) | Configuration-driven tax rules; hard block on unconfirmed rules; accountant review | P9 |
| RLS or role misconfiguration | L | H | Forced RLS, catalog tests, separate platform service | P2 |
| Lock-order regression causing deadlocks | L | M | Documented hierarchy, retry wrapper, deadlock metric alert, nightly concurrency runs | P5+ |
| Loyalty correction edge cases | M | H | Ledger, commit-time triggers, property tests, write-off rule, reconciliation | P5 |
| Camera scanning unreliable on some devices | M | M | zxing fallback, manual search, member code entry, early field tests | P4, P6 |
| iOS PWA storage and install quirks | M | L | Static manifest without `start_url`, device tests, online-first design | P6 |
| pg-boss transactional send unsupported | L | M | P1 spike; outbox fallback | P1 |
| Railway backups insufficient for paid launch | M | H | Managed PostgreSQL with PITR [DEC-14]; restore drills | P11 |
| Pilot-driven scope creep | H | M | Weekly triage; v1 scope §1.2 | P4–P6 |
| Small-team bus factor | M | H | ADRs, runbooks, tests, this plan | All |

---

## 31. Change log (V1 → V2)

### 31.1 Critical corrections

| # | Area | V1 defect | V2 correction | Sections |
| --- | --- | --- | --- | --- |
| C1 | Rewards (A) | Recalculation cancelled rewards setting only `status` and `cancel_reason`, violating the `cancelled_at` check | Every cancellation sets `cancelled_at`, `cancel_kind`, `cancel_reason`, `cancelled_by_membership_id` and (for recalculation) `cancelled_by_recalculation_id`; constraints updated to match | §9.8, §11.8, §11.10 |
| C2 | Redemption (B) | Marked the reward `expired`, then raised an exception that rolled the update back | Commit-then-reject `Outcome` pattern: expiry committed, `410 REWARD_EXPIRED` returned and stored for idempotent replay | §3.4, §11.7 |
| C3 | Locking (C) | Void locked the visit before the customer, so it could deadlock with a concurrent recalculation; FK `KEY SHARE` conflicts with `FOR UPDATE` were not considered; no retry policy | One lock hierarchy L0–L7; customer mutex via `FOR NO KEY UPDATE`; void takes the customer lock first; per-customer job transactions; `40P01`/`40001`/`55P03` retry policy; `lock_timeout` | §10 |
| C4 | Accounting (D) | Case C froze counters, breaking the "credits = confirmed visits" invariant | Immutable ledger as source of truth; explicit `written_off_settled` effect; invariants I1–I12 with database enforcement (deferred triggers) and reconciliation | §9.8, §11 |
| C5 | Naming (E) | `acknowledgeRedeemed` vs `acknowledgeSettled`; `REWARD_ALREADY_REDEEMED_IN_CYCLE` | `acknowledgeSettled` everywhere; `VOID_AFFECTS_SETTLED_CYCLE`; error-code and job registries; `wallet.google.patch` → `wallet.google.sync` | §11.8, §18.6, §19.2 |
| C6 | Auth (F) | One cookie on `.DOMAIN` sent to every subdomain; platform and tenant endpoints in one process; card on the same API without explicit cookie isolation | `__Host-` host-only cookies per surface, SameSite=Strict, CSRF token + exact Origin; separate `admin-api` service; card bearer token in a header, `credentials: 'omit'`, public router without sessions; ticketed `.pkpass` download | §3.1, §4 |
| C7 | RLS (G) | Root `tenants` policy unspecified; `audit_logs` null-tenant rows unwritable; worker used a non-UUID `user_id`; resolvers' `search_path` and grants loose; Apple device query impossible under per-tenant RLS; FORCE RLS consequences for owner and backfills undocumented | `tenant_self` policy and RLS-compatible tenant creation; `auth_events` + platform-written audit; `actor_type` setting; resolver template with `pg_temp` last, column grants, `bc_resolver`/`bc_maintenance` roles; `apple_serials_for_device`; backfills via `bc_maintenance`; worker without platform credentials | §5 |
| C8 | Schema (H) | Tables referenced without DDL (`invitations`, `membership_branches`, `invoice_lines`, `notifications`, exports, uploads, rate limiter, platform config, approvals, metrics); branch coordinates "added later"; no member number; settings storage missing; `sessions` without CSRF secret; comment claimed a "gapless sequence" | Complete DDL for 48 tables with keys, composite FKs, checks, indexes, RLS and timestamps; locked-counter invoice numbering | §7–§9, §15.3 |
| C9 | Sequencing | Onboarding needed plans and subscriptions (Phase 3) but their tables arrived in Phase 9 | Plans, entitlements and trial subscriptions moved to migration 0005 / Phase 3 | §9.5, §28 |
| C10 | PWA | Per-card dynamic manifest impossible on static hosting without exposing tokens; offline caching undefined | Static manifest without `start_url`; explicit cache, validity, revocation and removal rules | §23.2–§23.3 |
| C11 | Apple details | `If-Modified-Since` precision ignored; required `icon.png` not mentioned; APNs authentication claim stated as fact | Second-truncated comparison; required images listed; APNs method marked "documented certificate method; verify in spike" | §18.9 |

### 31.2 Additions

- Immutable loyalty ledger, recalculation records, manual adjustments (`loyalty:adjust`), reconciliation job and owner write-off report.
- Void preview endpoint and UI; commit-time projection checks; reward transition trigger.
- Domain-separated token hashing, key-version rotation procedures, `ct1_`/`BC1.` formats, member codes.
- Wallet architecture split into 8 concerns: foundation phase, leases, stale-skip, failure matrix, reconciliation, health model, platform flags.
- Billing: gapless numbering design, credit notes and refunds tables, `needs_review` payments, payment reconciliation cron, proration formulas, entitlement limit locks, effective-dated tax rules with an unconfirmed hard block, `trial_grants`.
- Complete UI/UX specification: 19 staff screens, 11 customer screens, 14 admin screens, with states, permissions, APIs, wireframes and responsive rules.
- Executable testing strategy with model-based property tests, a generated route/RBAC matrix, database-state concurrency assertions, PWA tests and restore tests; per-phase acceptance criteria.
- Roadmap restructured: UX prototyping and spikes in P1, early field tests (P4–P6), wallet foundation (P7) before parallel adapters (P8A/8B), billing models in P3; engineering effort separated from external waits.

### 31.3 Preserved from V1

Product vision, modular monolith, stack, three front-ends, shared-table multi-tenancy with forced RLS, tenant statuses, fixed roles, two-credential QR model, staff-confirmed visits, cycle and version model, case A/B/C void classification (with C clarified), wallet provider abstraction, invoice-based Tunisian billing, phase structure (11 phases, P8 split into A/B).

### 31.4 Removed or deferred

| Item | Reason |
| --- | --- |
| `tenant:delete` permission | Replaced by cancellation + platform-controlled archive and purge |
| Per-card dynamic web manifest | Not implementable safely on static hosting (§23.2) |
| `@resvg/resvg-js` (pass strip image) | Deferred to v1.1 |
| Separate `/notifications/settings` endpoint | Merged into `PATCH /t/{slug}` settings |
| Bulk customer import | Deferred to v1.1 (`source='import'` reserved; balances via `migration` adjustments) |
| Invoice status `open` | Renamed `issued` for both invoices and credit notes |
| V1 `fullName` on customers | Split into `firstName` / `lastName` (the card shows the first name only) |

---

## 32. Unresolved decisions

| ID | Decision | Default used until decided | Needed by |
| --- | --- | --- | --- |
| DEC-01 | Does any other BARBER CLUB code exist? | No (greenfield) | **P1 (blocking)** |
| DEC-02 | Production domain | Placeholder `DOMAIN` (must not be on the Public Suffix List) | **P1 (blocking)** |
| DEC-03 | Legal entity for contracts and invoices | — | **P1 (blocking)** |
| DEC-04 | Self sign-up availability | Per-shop toggle, default off | P4 |
| DEC-05 | Default cooldown | 240 minutes, configurable | P5 |
| DEC-06 | Settled-cycle void policy | Write-off; optional explicit negative adjustment by the owner | P5 |
| DEC-07 | Barber self-void window | 15 minutes, own visits | P5 |
| DEC-08 | Weighted services | Not in v1 (`credits = 1`) | — |
| DEC-09 | OTP lost-card recovery and SMS/WhatsApp provider | v2 | P10+ |
| DEC-10 | Wallet availability per plan | Pro and above | P9 |
| DEC-11 | Plans, prices, trial length; price-change notice policy | Example seed; 14-day trial | P9 |
| DEC-12 | Payment gateway | Spike two candidates | P10 |
| DEC-13 | Email provider | Any with EU region and authenticated domain | P2 |
| DEC-14 | Production PostgreSQL hosting with PITR | Managed provider with PITR | P11 |
| DEC-15 | Separate `admin-api` service | Yes | P2 |
| DEC-16 | Upgrade effective timing | On payment confirmation | P9 |
| DEC-17 | Offline card display and purge windows | 7 days display, 30 days purge | P6 |
| DEC-18 | i18n library | `i18next` | P1 |
| DEC-19 | Manual adjustments for managers | Owner only; grantable | P5 |
| DEC-20 | Retention durations (inactive anonymization, audit) | 24 months; 2/5 years | P11 |
| DEC-21 | Customer phone mandatory? | Required except an explicit "no phone" option | P4 |
| DEC-22 | Account separation for platform staff | Enforced | P2 |
| DEC-23 | Pilot data on production infrastructure | Yes, with backups and a pilot agreement | P5 |

---

## 33. External prerequisites

| ID | Prerequisite | Owner | Needed for | Verification / evidence |
| --- | --- | --- | --- | --- |
| EXT-01 | Apple Developer Program organization enrollment (D-U-N-S), Pass Type ID, Pass Type ID certificate | Business + engineering | P8A production | Certificate in the secret store; test pass installs |
| EXT-02 | Google Pay & Wallet Console issuer, service account, **publishing access** | Business + engineering | P8B production | Console shows publishing approved; non-test account can save |
| EXT-03 | Google Wallet usable by Tunisian users | Engineering + QA | P8B production enablement | Save and update verified on ≥ 2 Android devices with Tunisian accounts |
| EXT-04 | Payment gateway merchant account, API and webhook documentation, sandbox; recurring/refund capabilities | Business | P10 | Sandbox spike ADR; signed contract |
| EXT-05 | Tunisian accountant: VAT rate(s), stamp duty, mandatory invoice mentions, numbering (gapless?), credit notes, rounding, retention period | Business | First real invoice (P9 gate) | Written confirmation; `billing.tax_rules` marked confirmed |
| EXT-06 | Legal: INPDP declaration/authorization, privacy policy, terms, tenant DPA, consent wording for messaging | Business | Launch; customer messaging | Lawyer sign-off |
| EXT-07 | Domain registration and DNS (`.tn` requirements if chosen) | Business | Staging subdomains (P1), production | DNS live |
| EXT-08 | Email provider account; SPF/DKIM/DMARC | Engineering | P2 | Deliverability test to Gmail and Outlook |
| EXT-09 | Production PostgreSQL with PITR; region | Engineering | P11 | PITR restore test |
| EXT-10 | SMS/WhatsApp provider; Meta business verification and templates | Business | Deferred | — |
| EXT-11 | Cloudflare Turnstile site and secret | Engineering | P4 (self sign-up), P2 (login challenge) | Keys configured |
| EXT-12 | 2–3 pilot barbershops for prototype tests and pilots | Business | P1, P4–P6 | Pilot agreements |
| EXT-13 | Native Arabic reviewer for UI copy | Business | P6 | Review sign-off |

Approval waiting times for EXT-01/02/04 are not estimated here. They are outside engineering control and are tracked from Phase 1.

---

## 34. Implementation-readiness checklist

| Area | Item | Status |
| --- | --- | --- |
| Product | v1 scope and out-of-scope list (§1) | Ready |
| Product | Blocking decisions DEC-01–03 | **Blocked — needs answers** |
| Architecture | Services, surfaces, module boundaries (§3) | Ready |
| Security | Cookie, CSRF, CORS, bearer handling (§4) | Ready (verify in P1 spike) |
| Tenancy | Roles, RLS helpers, policy catalog, resolvers (§5) | Ready |
| Data | Complete DDL with constraints and indexes (§9) | Ready |
| Data | Lock hierarchy and retry policy (§10) | Ready |
| Loyalty | Engine API, transactions T1–T7, invariants (§11) | Ready |
| Credentials | Token formats, hashing, rotation (§12) | Ready |
| Jobs | Transactional enqueue with pg-boss | **Spike in P1** (fallback defined) |
| Wallet | Foundation and adapters (§18) | Ready for development; production **blocked by EXT-01/02/03** |
| Billing | Numbering, payments, entitlements (§15) | Ready for development; real invoices **blocked by EXT-05**; gateway **blocked by EXT-04 / DEC-12** |
| API | Endpoints, error and job registries (§19, §18.6) | Ready |
| Frontend | Screen specifications (§20–§24) | Ready; low-fidelity validation in P1 |
| Testing | Executable strategy and CI gates (§26) | Ready |
| Infrastructure | Environments, env vars, runbooks (§27) | Ready for staging; production DB **blocked by DEC-14 / EXT-09** |
| Legal | Privacy, DPA, INPDP | **Blocked by EXT-06** (launch only) |

**Conclusion:**

- Engineering can start Phase 1 as soon as DEC-01–03 are answered.
- Phases 1–6 have no remaining technical contradictions or missing specifications in this plan.
- The platform is **not production-ready** until the blocked items above are resolved and §29 is fully checked.

---

## 35. Recommended development sequence

1. **Week 1, before code:** answer DEC-01–03. Register the domain. Submit Apple enrollment, the Google issuer application and gateway inquiries. Engage an accountant and a lawyer. Recruit pilot shops.
2. **P1:** skeleton, CI, staging on real subdomains, four spikes (pg-boss transactional send, pass signing, camera scanning, cookie/CSRF flow), low-fidelity UX tests with barbers.
3. **P2:** identity, sessions, `admin-api`, RLS with its full test suite. Freeze the tenancy pattern (an ADR) before any business table.
4. **P3:** onboarding, RBAC, plans and trials, staff, branches, services.
5. **P4:** customers and credentials, minimal scanner and card. **First field test** in one shop.
6. **P5:** loyalty engine, ledger and visit flow, with property and concurrency tests. **Alpha pilot** with real visits. Freeze the `wallet.customer_changed` contract.
7. **In parallel after P5** (two developers):
   - Lane A: **P6** (full staff app + PWA; expand the pilot).
   - Lane B: **P7** wallet foundation → **P8A** Apple ∥ **P8B** Google (as approvals allow).
   - Then **P9** billing core + admin → **P10** gateway and notifications (as EXT-04/05 allow).
8. **P11:** load and penetration tests, restore drill, production database with PITR, legal pages. Enable wallet flags only for completed approvals. Launch with manual payments if the gateway is not ready.
9. **After launch:** v1.1 backlog (pass strip images, bulk import, OTP recovery, SMS/WhatsApp, per-shop Android icons, weighted services), driven by pilot data.
