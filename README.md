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
npm run dev:worker -w @lp/api     # background jobs (customer exports)
```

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
```
