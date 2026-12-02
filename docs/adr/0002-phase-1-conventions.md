# ADR 0002 — Phase 1 conventions and tooling choices

- Status: accepted
- Date: 2026-12-02
- Plan references: §2, §3.3, §5, §10.4, §19.1, §26.1, §27

## Decisions

| # | Topic | Plan says | Implemented | Reason |
| --- | --- | --- | --- | --- |
| 1 | Workspace packages | npm workspaces | `packages/*` export their TypeScript source through a `source` export condition (`customConditions` in TS, `--conditions=source` for Node/tsx, alias in Vitest, `resolve.conditions` in Vite) and `dist/` for production | No build step needed in development or tests; production still runs compiled JS |
| 2 | Test database | Testcontainers locally, service container in CI | Docker Compose PostgreSQL 17 locally (`npm run db:up`), service container in CI; `globalSetup` recreates `loyalty_test` and runs the real migrator | Same real PostgreSQL and roles as production, one fewer dependency. Revisit if parallel isolated databases per test file become necessary |
| 3 | Module boundaries | `eslint-plugin-boundaries` | Built-in `no-restricted-imports` patterns (no cross-module repository imports; `withPlatformTx` only in `modules/platform`) | Same guarantee without an extra dependency |
| 4 | Plan guardrails | Lint for category conditionals, `sql.raw`, session `SET` | `no-restricted-syntax` selectors in `eslint.config.mjs`, verified with probe code (all fire; category literals allowed only in `modules/categories`, the admin categories feature and seeds) | §3.3, §3.6, §5.3 |
| 5 | Request logging | pino | pino + a 15-line request middleware (`core/http/request-context.ts`) logging method, **path only** (no query string), status, duration, request id | Avoids `pino-http`; guarantees no query-string tokens in logs |
| 6 | Error codes | Registry §19.2 | Full registry in `packages/contracts/src/errors.ts` plus three infrastructure codes not in the plan: `ROUTE_NOT_FOUND` (404), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500) | Every HTTP error needs a code; these are not domain errors |
| 7 | Node version | Node 22 LTS | `engines: >=22 <25`; Docker image and CI use Node 22; local machine runs Node 24 | Plan target kept for deployment |
| 8 | Credential separation | §3.1, §5.9 | `loadEnv(kind)` refuses to boot the tenant API or worker if `DATABASE_URL_PLATFORM` or `DATABASE_URL_OWNER` is present, and the platform API if `DATABASE_URL_APP` is present (unit-tested) | Implements the P2 acceptance item "worker cannot connect as lp_platform" early, at no cost |
| 9 | Roles bootstrap | `db/roles.sql` run by infrastructure | Split into `db/roles.sql` (cluster roles, no passwords) and `db/database-privileges.sql` (per database). Dev and CI set dev/CI-only passwords separately | Passwords never live in the repository |
| 10 | Local ports | — | PostgreSQL on `localhost:54329` | Avoids clashing with any locally installed PostgreSQL |

## Consequences

- Adding a workspace package requires the `source` export condition and an alias in the Vitest configs that consume it.
- Deviations 2, 3 and 5 can be reverted to the plan's original tools without code changes outside configuration.
