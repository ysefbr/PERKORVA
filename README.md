# {PRODUCT} — multi-service loyalty SaaS

Implementation of `MULTI_SERVICE_LOYALTY_SAAS_DEVELOPMENT_PLAN_V2.1.md` (the single source of truth).
Decisions: `docs/decisions.md`. Architecture decision records: `docs/adr/`.

**Status:** Phase 1 (foundation) — local foundation complete; staging deployment, three spikes and UX prototype tests outstanding (see `docs/phase-1-status.md`).

## Layout

```text
apps/api        Express 5 API (SURFACE=tenant|platform), worker, migrator
apps/web        Business dashboard   (Vite + React 19)
apps/admin      Platform admin console
apps/card       Customer card PWA
packages/contracts  Error registry, Outcome type, money helpers
packages/ui         Design tokens, primitives, i18n (fr / ar RTL / en)
db/             roles.sql, database-privileges.sql, migrations/, dev bootstrap
```

## Local development

Requirements: Node 22+ (24 works), Docker Desktop.

```sh
npm install
npm run db:up                     # PostgreSQL 17 on localhost:54329 with the plan's roles
cp .env.example .env              # dev-only credentials
DATABASE_URL_OWNER=postgres://lp_owner:dev_owner_pw@localhost:54329/loyalty npm run db:migrate
npm run dev:api                   # http://localhost:3000/healthz (loads the root .env)
npm run dev:web                   # http://localhost:5173 (proxies /api to :3000, same-origin)
npm run dev:card                  # http://localhost:5175 customer card (/c/<token>, /j/<slug>; proxies /api)
npm run dev:worker -w @lp/api     # background jobs (exports, loyalty, billing, wallet passes, customer and owner emails)
npm run dev:platform -w @lp/api   # admin-api on :3001 — reads `.env.platform` (see .env.example), never `.env`
npm run dev -w @lp/admin          # http://localhost:5174 platform console (proxies /api to :3001)
```

Billing in development (ADR 0012): `PAYMENT_PROVIDER=fake` enables a local gateway. "Pay online" in the
Subscription screen opens `http://localhost:3000/dev/fake-gateway/<ref>`; "Pay" sends a signed webhook and the
worker confirms the payment with a status check, as a real gateway would. Invoices are **specimens** until the
tax rules are confirmed and the seller identity is set (EXT-05, DEC-03); in production they are blocked instead.
Create a platform admin with
`DATABASE_URL_OWNER=… MFA_ENCRYPTION_KEY_V1=<same key as .env.platform> PLATFORM_ADMIN_PASSWORD=… npm run create-platform-admin -w @lp/api -- <email> "<name>"`
and add the printed `otpauth://` URI to an authenticator app. The console (`/dashboard`, businesses, categories,
loyalty monitor, approvals, support, users, audit, operations, configuration) shows the screens allowed by your role.

Wallet passes in development (ADR 0014): `WALLET_PROVIDERS=fake` (API and worker) plus the platform flags
`wallet.apple.enabled` / `wallet.google.enabled` (console → Configuration) show the "Add to Apple/Google Wallet"
buttons on matching phones. The worker runs the update pipeline; the console's Operations screen shows provider
health and failed jobs. Real Apple and Google credentials come only from the secret store (EXT-01, EXT-02).

The customer card runs on Preact (ADR 0010). Its service worker is active only in a production build:
`npm run build -w @lp/card && npx vite preview --port 5175` (inside `apps/card`). The sign-up page uses
Cloudflare's always-pass Turnstile test site key unless `VITE_TURNSTILE_SITE_KEY` is set; the dashboard's
"Join" poster links to `VITE_CARD_APP_URL` (default `http://localhost:5175`).

With `EMAIL_MODE=log`, verification and reset links are logged only at `LOG_LEVEL=debug` (they carry single-use tokens).

## Checks

```sh
npm run lint        # includes plan guardrails: no category conditionals, no sql.raw, no session SET
npm run typecheck
npm test            # unit tests
npm run test:db     # database tests (recreates loyalty_test; needs npm run db:up)
npm run test:perf -w @lp/api   # analytics p95 on a seeded 50,000-customer tenant (~70 s)
```
