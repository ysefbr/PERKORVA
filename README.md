# PERKORVA — multi-service loyalty SaaS

Implementation of `MULTI_SERVICE_LOYALTY_SAAS_DEVELOPMENT_PLAN_V2.1.md` (the single source of truth).
Decisions: `docs/decisions.md`. Architecture decision records: `docs/adr/`.

**Status:** Phases 1–13 built (see `docs/phase-13-status.md`). Production launch waits on the class C prerequisites listed there (domain, legal entity, tax, legal review, PITR database, providers) and the external penetration test.

## Layout

```text
apps/api        Express 5 API (SURFACE=tenant|platform), worker, migrator
apps/web        Business dashboard   (Vite + React 19)
apps/admin      Platform admin console
apps/card       Customer card PWA
apps/site       Public website (static pre-render, fr/ar/en)
packages/contracts  Error registry, Outcome type, money helpers
packages/ui         Design tokens, primitives, i18n (fr / ar RTL / en)
db/             roles.sql, database-privileges.sql, migrations/, dev bootstrap
e2e/            Playwright browser tests (built apps + API + PostgreSQL)
load/k6/        k6 load test (docs/runbooks/load-test.md)
ops/backup/     backup and restore scripts, backup job image (docs/runbooks/restore-drill.md)
scripts/        security headers (Vercel), bundle secret scan
docs/runbooks/  operations runbooks; docs/security/ penetration-test scope and self-assessment
```

## Local development

Requirements: Node 22+ (24 works), Docker Desktop.

Everything in one terminal:

```sh
npm install
npm run dev        # PostgreSQL + migrations, then api :3000, worker, admin-api :3001, staff app :5173,
                   # admin console :5174, card :5175, website :5292 — prefixed output, Ctrl+C stops all
npm run dev -- --only=api,worker,web   # a subset (names: api worker admin-api web admin card site)
npm run dev -- --no-db                 # database already running and migrated
```

It creates `.env` from `.env.example` when missing, skips the admin-api when `.env.platform` is missing, and
refuses to start if one of its ports is already taken (a server left running in another terminal). The website
rebuilds on every save (`npm run dev -w @lp/site`; reload the page).

Or each piece separately:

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
npm run test:perf -w @lp/api   # analytics p95, §26.16 category change on production-like data, wallet queue drain (~10 min)
npm run test:e2e    # browser tests: §26.17 journeys, card PWA, Arabic RTL, security headers, public website (~1.5 min after the builds)
npm run build -w @lp/site && npm run preview -w @lp/site   # public website on http://localhost:5292
npm run build && node scripts/scan-bundles.mjs   # no key material or server variable in the front-end bundles
```

Browser tests need Chromium for Playwright 1.60 (`npx playwright install chromium` once). They recreate the
`loyalty_e2e` database, start the API with test keys, and serve the BUILT staff and card apps with the production
security headers.

## Operations

- Runbooks: `docs/runbooks/` (alerts, incident response, restore drill, key rotation, load test, …).
- Restore check against a restored copy: `RESTORE_CHECK_URL=… RESTORE_MANIFEST=… npm run restore-check -w @lp/api`.
- Front-end security headers: once the domain is chosen (DEC-02), `node scripts/security-headers.mjs --domain <domain> [--sentry <ingest origin>]` writes each app's `vercel.json`.
