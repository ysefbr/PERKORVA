# Phase 1 status (plan §28 P1)

Updated 2026-12-02.

## Done and verified locally

| Item | Evidence |
| --- | --- |
| Gate G0 — MVP scope sign-off (DEC-37), DEC-01, DEC-18 | `docs/decisions.md` |
| Monorepo, TypeScript strict, npm workspaces | `npm run typecheck` clean (6 workspaces) |
| Lint guardrails: no category conditionals, `sql.raw` only in migrator, no session `SET`, no cross-module repository imports, `withPlatformTx` confinement | `npm run lint` clean; probe code triggers all rules (ADR 0002) |
| Express 5 skeleton: Zod env with credential separation, problem+json, request ids, path-only redacting logs, helmet, 100 KB body limit, `/healthz`, `/readyz` | 19 API unit tests; live smoke test |
| DB roles (§5.1), per-database privileges, migration 0001 (§5.4, §9.1) | Migrator ran against dev and test databases |
| `withTenantTx` (transaction-local context, timeouts, retries), retry policy (§10.4), Clock (§3.5) | Unit + DB tests: fail-closed RLS, cross-tenant isolation, pool reuse, malformed id, FORCE on owner, BYPASSRLS platform role, role attributes, function privileges |
| Worker + pg-boss; **spike: transactional enqueue** | ADR 0003; 3 DB tests |
| Money parsing in millimes (§11.16) | 27 unit tests |
| Three Vite + React 19 apps with Tailwind 4, i18next (fr default, ar RTL, en), neutral tokens; card static manifest without `start_url` | `npm run build` passes; 3 i18n unit tests |
| Dockerfile (Node 22, non-root, tini), CI workflow (lint, typecheck, unit, DB tests, build, gitleaks) | Files present; CI not yet run (no remote repository) |

Totals: 49 unit tests + 12 database tests passing.

## Outstanding for Phase 1 acceptance

| Item | Blocked on |
| --- | --- |
| Git repository + GitHub remote so CI runs | Owner action (create the repository) |
| Staging on a temporary team-owned domain (Vercel ×3, Railway api/admin-api/worker/Postgres) | Accounts and a temporary domain |
| Spike: cookie + CSRF across `staging-app` → `staging-api` subdomains | Staging domain |
| Spike: pass signing with `passkit-generator` | An Apple development certificate (EXT-01 path) |
| Spike: camera scanning on iOS Safari and Android Chrome | Physical devices; scanner prototype |
| Low-fidelity UX prototypes tested with businesses in 3 categories | Pilot businesses (EXT-12) |
| Start class C long-lead items: legal entity (DEC-03), product name (DEC-24), Apple enrollment, Google issuer, gateway inquiries, accountant, lawyer, category content review (EXT-14) | Owner/business actions |

## Early risk found

The customer card's initial bundle is **86 KB gzip** for an empty shell (React 19 + react-dom + i18next), against the §20 budget of **≤ 90 KB**. Phase 7 must keep card dependencies minimal (lazy-load the QR renderer and anything not needed for first paint) or the budget needs an explicit decision.
