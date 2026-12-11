# Split `site.tsx` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Break `apps/site/src/pages/site.tsx` (1371 lines) into focused modules without changing one byte of the built site.

**Architecture:** This is a pure move. Every function, constant and class string goes to a new file under
`apps/site/src/pages/` unchanged. Helpers that were file-private get `export` and nothing else. `site.tsx`
ends up as a barrel that re-exports exactly the names it exports today, so `scripts/prerender.tsx` and
`test/content.test.ts` keep importing from `../src/pages/site.js` and do not change. The test is a golden
diff: build the site before the split and after every task, and `diff -r` the two `dist/` folders.

**Tech Stack:** React 19 server rendering (build time only), Tailwind 4 (`@source "./pages"`), TypeScript (Bundler resolution, `.js` import suffixes, `verbatimModuleSyntax`), vitest.

**Spec:** None. The refactor was asked for directly; the byte-identical build is the spec.

## Global Constraints

- Branch `refactor/split-site-pages` from `main`. One commit per task.
- No behaviour, markup, class string, copy or name change. No renames (`useC`, `href`, `abs`, `DIR`… keep their names). Only `export` keywords and import lines are added.
- Every new file lives under `apps/site/src/pages/`. Tailwind only scans that folder (`src/styles.css`: `@source "./pages"`); a class moved outside it disappears from the CSS.
- New comments must not add words that are Tailwind utilities (`static`, `flex`, `hidden`, `block`, `contents`, `grid`, `fixed`, `relative`, `sticky`, `table`, `container`…). Tailwind reads comments too, so such a word adds CSS and changes every page's stylesheet hash. Keep the existing module doc comment ("rendered to static HTML…") in `site.tsx` word for word.
- Imports use the `.js` suffix, as the rest of the package does. Type-only imports use `import type` / `type` specifiers (`verbatimModuleSyntax`).
- `site.tsx` re-exports exactly today's public names, no more: `PageContext` (type), `slugOf`, `signupUrl`, `planLines`, `price`, `Logo`, `OG_IMAGE`, `Home`, `Features`, `HowItWorks`, `Business`, `Pricing`, `Customers`, `Contact`, `Legal`, `NotFound`.
- No import cycles: dependencies only point down the layer order `context → ui → art → structured-data → shell → sections → pages`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Ordering with the pending UX plan:** `docs/superpowers/plans/2026-12-09-landing-page-ux-fixes.md` (not yet executed) edits `site.tsx`. Run one plan fully before starting the other. This plan names code by symbol, not by line, so it works on either version of the file; if the UX plan runs second, its "Modify `src/pages/site.tsx`" lines must be read as "the module that now holds that symbol" (map in File Structure below).

## Review Focus

1. A Tailwind class string that ends up outside `src/pages/`, or a new comment word that is a utility: the CSS hash changes and the golden diff shows every HTML file changed. Fix by moving the file back under `src/pages/` or rewording the comment, never by regenerating the baseline.
2. A helper exported from a new module but leaked through the `site.tsx` barrel (for example `export *`): the public surface grows. The barrel uses named re-exports only.
3. A leftover unused import in a module after code moved out of it: `tsc` does not flag it here (`noUnusedLocals` is off). Each task runs `tsc --noUnusedLocals` once to catch it.
4. A module that imports "upward" (e.g. `ui.tsx` importing from `shell.tsx`): works today, breaks under a later edit as a cycle. Each task checks its new files' imports against the layer order.
5. Build noise mistaken for a regression (the snapshot `takenAt`, the footer year): `takenAt` does not reach the HTML and the year is stable within a day; Task 1 builds the baseline twice to prove the diff is clean before any code moves.

---

## File Structure

All paths under `apps/site/src/pages/`. "From" lists the symbols that move there from `site.tsx`.

| File | Responsibility | From `site.tsx` | Exports used elsewhere |
|---|---|---|---|
| `shared/context.ts` | Page context type, URL and locale helpers, copy access, plan lines, price | `PageContext`, `slugOf`, `href`, `abs`, `DIR`, `signupUrl`, `useC`, `planLines`, `price` | all |
| `shared/ui.tsx` | Type tokens and small building blocks | `DISPLAY`, `MUTED`, `RULE`, `Container`, `Icon`, `Logo`, `Wordmark`, `Kicker`, `Cta`, `SectionHead` | all |
| `shared/art.tsx` | Decorative illustrations | `INK_PATH` (private), `InkMark`, `FakeQr` (private), `CARD_TONES` (private), `PaperCard`, `StoryPhone`, `Seal`, `ModelVisual` | `InkMark`, `PaperCard`, `StoryPhone`, `Seal`, `ModelVisual` |
| `shared/structured-data.ts` | JSON-LD builders | `faqLd`, `ORG_ID` (private), `orgLd`, `websiteLd`, `appLd`, `breadcrumbLd` | the five builders |
| `shared/shell.tsx` | Document frame | `OG_LOCALE` (private), `OG_IMAGE`, `Head` (private), `Header` (private), `Footer` (private), `Shell` | `OG_IMAGE`, `Shell` |
| `shared/sections.tsx` | Sections reused by several pages | `PageHero`, `Faq`, `CategoryIndex`, `CtaBand`, `PlanCards` | all |
| `home.tsx` | Home page | `BENEFIT_ICONS`, `CARD_POINT_ICONS` (private), `Home` | `Home` |
| `features.tsx` | Features page | `FEATURE_ICONS` (private), `Features` | `Features` |
| `how-it-works.tsx` | How it works page | `HowItWorks` | `HowItWorks` |
| `business.tsx` | Category page template (keep its doc comment) | `Business` | `Business` |
| `pricing.tsx` | Pricing page | `Pricing` | `Pricing` |
| `customers.tsx` | Customers page | `Customers` | `Customers` |
| `contact.tsx` | Contact page | `Contact` | `Contact` |
| `legal.tsx` | Legal pages (keep the EXT-06 noindex comment) | `Legal` | `Legal` |
| `not-found.tsx` | 404 page | `NotFound` | `NotFound` |
| `site.tsx` | Module doc comment + named re-exports | — | public names in Global Constraints |

Each symbol keeps its doc comment and moves with it. Each file imports only the lucide icons it uses.
`.tsx` for files with JSX, `.ts` for the rest. Largest resulting file: `shared/shell.tsx` (~220 lines).

## Golden diff (used by every task)

Run from `apps/site` in Git Bash. `GOLDEN="$TEMP/perkorva-site-golden"`.

```bash
build_site() { npm run snapshot >/dev/null && npx vite build --logLevel warn && node --import tsx scripts/prerender.tsx; }
```

"Golden diff passes" means: `build_site && diff -r "$GOLDEN" dist` prints nothing and exits 0.

---

### Task 1: Baseline, then foundation modules (`context`, `ui`, `art`, `structured-data`)

**Files:**
- Create: `apps/site/src/pages/shared/context.ts`, `shared/ui.tsx`, `shared/art.tsx`, `shared/structured-data.ts`
- Modify: `apps/site/src/pages/site.tsx` (remove the moved code, import it back)

**Interfaces:**
- Consumes: nothing new.
- Produces (all named exports, signatures unchanged from today):
  - `shared/context.ts`: `interface PageContext`, `slugOf(code: string): string`, `href(l: Locale, path: string): string`, `abs(l: Locale, path: string): string`, `DIR: Record<Locale, 'rtl' | 'ltr'>`, `signupUrl(l, hints?)`, `useC(l: Locale): { c: Content; t: (s: string, vars?: Record<string, string | number>) => string }`, `planLines(c: Content, p: Plan): string[]`, `price(amountMinor: number, l: Locale, currency: string): string`
  - `shared/ui.tsx`: `DISPLAY`, `MUTED`, `RULE` (strings), `Container`, `Icon`, `Logo`, `Wordmark`, `Kicker`, `Cta`, `SectionHead`
  - `shared/art.tsx`: `InkMark`, `PaperCard`, `StoryPhone`, `Seal`, `ModelVisual`
  - `shared/structured-data.ts`: `faqLd`, `orgLd`, `websiteLd`, `appLd`, `breadcrumbLd`

- [ ] **Step 1: Branch and record the baseline**

```bash
git switch -c refactor/split-site-pages
cd apps/site && npm run build -w @lp/contracts -w @lp/ui --prefix ../..
build_site && rm -rf "$GOLDEN" && cp -r dist "$GOLDEN"
```
Expected: prerender prints `prerender: … routes … × 3 locales (fixture snapshot, noindex)`.

- [ ] **Step 2: Prove the build is deterministic**

Run: golden diff on the unchanged tree.
Expected: no output. If anything differs, stop and report it: the golden diff cannot be trusted until it is clean.

- [ ] **Step 3: Move the four groups into their modules**

Cut each symbol listed for these four files in File Structure and paste it unchanged, adding `export` where the "Exports used elsewhere" column names it. `structured-data.ts` has no JSX, so `.ts`. In `site.tsx`, delete the moved code and add named imports from `./shared/*.js`; drop lucide icons and module imports `site.tsx` no longer uses. `site.tsx` keeps its existing `export` of `PageContext`, `slugOf`, `signupUrl`, `planLines`, `price`, `Logo` as `export { … } from './shared/….js'` / `export type { PageContext } from …`.

- [ ] **Step 4: Typecheck, unused imports, tests**

Run (from `apps/site`): `npm run typecheck && npx tsc -p tsconfig.json --noEmit --noUnusedLocals && npm test`
Expected: no errors; vitest reports `content.test.ts` passing (`dist.test.ts` may skip if it needs a full build: same result as on `main`).

- [ ] **Step 5: Golden diff**

Expected: no output. Also check by eye that no new file imports from a module later in the layer order.

- [ ] **Step 6: Commit**

```bash
git add apps/site/src/pages
git commit -m "refactor(site): move page helpers, UI blocks, art and JSON-LD out of site.tsx"
```

---

### Task 2: Frame and shared sections (`shell`, `sections`)

**Files:**
- Create: `apps/site/src/pages/shared/shell.tsx`, `shared/sections.tsx`
- Modify: `apps/site/src/pages/site.tsx`

**Interfaces:**
- Consumes: Task 1's exports from `context`, `ui`, `art`.
- Produces:
  - `shared/shell.tsx`: `OG_IMAGE` (unchanged `as const` object), `Shell({ ctx, title, description, jsonLd?, noindex?, children })`. `Head`, `Header`, `Footer`, `OG_LOCALE` stay private to the file.
  - `shared/sections.tsx`: `PageHero`, `Faq`, `CategoryIndex`, `CtaBand`, `PlanCards` with today's props.

- [ ] **Step 1: Move the symbols**

As Task 1 Step 3, for the two files above. Keep the `noindex` doc comment on `Head` and the "Placeholder" / "Structured data travels…" JSX comments inside it. `site.tsx` re-exports `OG_IMAGE` from `./shared/shell.js`.

- [ ] **Step 2: Typecheck, unused imports, tests**

Run: `npm run typecheck && npx tsc -p tsconfig.json --noEmit --noUnusedLocals && npm test`
Expected: no errors, tests pass.

- [ ] **Step 3: Golden diff**

Expected: no output.

- [ ] **Step 4: Commit**

```bash
git add apps/site/src/pages
git commit -m "refactor(site): move the page shell and shared sections out of site.tsx"
```

---

### Task 3: One file per page; `site.tsx` becomes the barrel

**Files:**
- Create: `apps/site/src/pages/home.tsx`, `features.tsx`, `how-it-works.tsx`, `business.tsx`, `pricing.tsx`, `customers.tsx`, `contact.tsx`, `legal.tsx`, `not-found.tsx`
- Modify: `apps/site/src/pages/site.tsx`
- Unchanged (check only): `apps/site/scripts/prerender.tsx`, `apps/site/test/content.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2 exports.
- Produces: each page file exports its one page component, props unchanged (`{ ctx: PageContext }`; `Business` adds `category: Category`; `Legal` adds `doc: 'terms' | 'privacy' | 'dpa' | 'imprint'`). `site.tsx` exports exactly the public names in Global Constraints.

- [ ] **Step 1: Move each page into its file**

The icon arrays go with the page that uses them (`BENEFIT_ICONS`, `CARD_POINT_ICONS` → `home.tsx`; `FEATURE_ICONS` → `features.tsx`) and stay unexported.

- [ ] **Step 2: Reduce `site.tsx` to the barrel**

Contents: the existing module doc comment, word for word, then named re-exports only (no `export *`, no imports of its own). The doc comment's sentence about page templates now describes the folder; leave the wording as is (see Global Constraints on comment words).

- [ ] **Step 3: Typecheck, unused imports, tests**

Run: `npm run typecheck && npx tsc -p tsconfig.json --noEmit --noUnusedLocals && npm test`
Expected: no errors, tests pass. `git diff main -- apps/site/scripts apps/site/test` prints nothing.

- [ ] **Step 4: Golden diff and size check**

Run: golden diff, then `wc -l src/pages/*.tsx src/pages/shared/*`
Expected: diff prints nothing; no file over ~250 lines; `site.tsx` under ~40.

- [ ] **Step 5: Full build and dist test**

Run: `npm run build && npm run test:dist`
Expected: build succeeds, dist tests pass (same as on `main`).

- [ ] **Step 6: Commit**

```bash
git add apps/site/src/pages
git commit -m "refactor(site): one module per page; site.tsx re-exports the public API"
```
