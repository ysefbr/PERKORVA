# Home Page Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the public website's Home page (plus shared header, footer and tokens) per the approved
wireframes, folding in every finding of the 2026-12-09 UX review.

**Architecture:** Stays inside `apps/site`: React templates pre-rendered at build time (`src/pages/**`), vanilla
islands (`src/client/islands.ts` + a new pure `src/client/motion.ts`), one lazy three.js chunk
(`src/client/hero3d.ts`), Tailwind 4 + `src/styles.css`. Home sections move into `src/pages/home/*.tsx`
(inside Tailwind's `@source "./pages"`).

**Tech Stack:** React 19 SSR (build only), Tailwind 4, zod, vitest, three r187, Playwright (manual checks + e2e).

**Spec:** `docs/superpowers/specs/2026-12-11-landing-redesign-design.md`. Inherited detail (copy table, behaviour):
`docs/superpowers/specs/2026-12-09-landing-page-ux-fixes-design.md` and its plan (task texts referenced below as
"UX T1…T6"; that plan is superseded by this one and not executed separately).

## Global Constraints

- Branch `feat/landing-redesign`. One commit per task, message ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **No new dependency.** Home static JS ≤ 50 KB gzip (dist test); target ≤ 15 KB.
- CSP: no inline script/handler beyond the hashed theme script; **no `style="…"` attribute in pre-rendered HTML**; JS sets CSS custom properties/attributes only.
- Every Tailwind class string lives under `src/pages/` (or is plain CSS in `src/styles.css`).
- Logical properties only; `rtl:tracking-normal` on any tracked text; every directional motion mirrors in RTL.
- Every locale fills the same content shape; all new copy passes the wording-rules test; copy exactly as in the two specs' tables.
- Prices keep `formatMillimes`. No invented testimonials, figures or popularity claims; dashboard figures carry the `home.sample` label.
- Everything that moves stops under `prefers-reduced-motion`; nothing is hidden without JavaScript.
- Pointer effects only under `(hover: hover) and (pointer: fine)`.
- Light page; night chapters = "How it works" and the final CTA; inner pages keep their layouts (shell/tokens only).

## Review Focus

1. **Dark theme**: night chapters and blend strips must not show a light seam or a light→night strip when `html[data-theme=dark]`; the footer stays distinct from the final CTA. (Task 5 dist test + Task 9 screenshots.)
2. **Arabic (RTL)**: before/after wipe travels right-to-left; tilt, marquee, sticky bar, swatch order, rail mirror. (Task 9 screenshots in `ar`; Task 5/6 CSS uses `[dir=rtl]` variants.)
3. **Fewer than three plans / no featured plan**: no Recommended pill, no "Everything in" crash, the phone carousel does not try to centre a missing card. (Task 2 unit test; Task 7 guard.)
4. **No JavaScript or reduced motion**: every section's content visible (reveals, before/after shows the finished frame, hero static card, story steps), sticky bar absent. (Task 5 CSS fallbacks; Task 9 checks with JS disabled and `reducedMotion: 'reduce'`.)
5. **Category without per-category copy** (admin-created): the business-types preview falls back to `home.mock.business`. (Task 6 unit test on `previewName`.)

---

## File Structure

| File | Responsibility | Task |
|---|---|---|
| `src/client/mock-copy.ts` (new) | `fillCount`, `nextLine` — card counter text, used by pre-render and hero3d | 1 |
| `src/pages/shared/context.ts` | `planLines(c, p, locale, previous?)`, `whatsappUrl` | 2, 4 |
| `src/pages/shared/sections.tsx` | `PlanCards` (Recommended, `data-featured`, spotlight hooks), `CategoryIndex` (chips < md), `Proof` | 2, 4, 6 |
| `src/pages/shared/shell.tsx`, `ui.tsx` | header pill, footer, theme-color, `Cta` magnetic hook, `Kicker` contrast | 3 |
| `src/pages/shared/art.tsx` | `PaperCard` (template progress, `clay` tone), `DashboardMock`, `PaperToDigital` | 1, 5, 6 |
| `src/pages/home.tsx` | composition only | 5, 6 |
| `src/pages/home/{hero,switch,story,models,owner,colours,types,final,sticky}.tsx` (new) | one Home section each | 5, 6 |
| `src/content/{schema,en,fr,ar}.ts` | all new keys | 4 |
| `src/client/motion.ts` (new) | pure helpers: `tiltFrom`, `magnetPull`, `stickyVisible`, `centreOffset`, `previewName` | 6, 7 |
| `src/client/islands.ts` | wiring: theme-color, header pill, marquee pause, sticky bar, swatches, type preview, tilt/magnet/spotlight, pricing centre, story without autoplay | 3, 7 |
| `src/client/hero3d.ts` | scene upgrade | 8 |
| `src/styles.css` | tokens (`clay`), night chapters, blend strips, scroll-driven wipe, dimming, motion | 3, 5, 6 |
| `test/content.test.ts`, `test/dist.test.ts`, `test/motion.test.ts` (new) | tests | all |
| `docs/adr/0025-landing-page-redesign.md` (new), `docs/phase-15-status.md` | docs | 9 |

---

### Task 1: Card counters that match their stamps (UX T1)

**Files:** Create `src/client/mock-copy.ts`; Modify `src/content/{schema,en,fr,ar}.ts` (`home.mock.progress`, `home.mock.next`), `src/pages/shared/art.tsx` (`PaperCard`), `src/pages/home.tsx` (`data-copy`, colour cards), `src/client/hero3d.ts` (`Copy`, `drawFront`); Test `test/content.test.ts`.

**Interfaces — Produces:** `export type NextForms = { one: string; two: string; few: string; other: string }`;
`export function fillCount(template: string, n: number): string`; `export function nextLine(forms: NextForms, locale: string, remaining: number): string` (`Intl.PluralRules(locale).select`, missing key → `other`). Schema: `mock.next` = `strictObject({ one, two, few, other })`, `mock.progress` a `{n}` template. `data-copy` gains `locale`.

- [ ] **Step 1: Failing tests** — exactly the three tests of UX T1 Step 1 (`the next line agrees…`, `falls back to the "other" form…`, `the progress label is filled…`), importing from `../src/client/mock-copy.js`.
- [ ] **Step 2: Run** `npm test -w @lp/site` → FAIL (module missing).
- [ ] **Step 3: Implement** per UX T1 Step 3 with the 2026-12-09 copy table (fr/en `two`/`few` = `other`); `PaperCard` renders `fillCount(m.progress, filled)`; category page `PaperCard` unchanged in call.
- [ ] **Step 4: Run** `npm run typecheck -w @lp/site && npm test -w @lp/site` → PASS.
- [ ] **Step 5: Commit** `fix(site): card counters match their stamps`.

### Task 2: Clearer plan cards (UX T2)

**Files:** Modify `src/pages/shared/context.ts` (`planLines`), `src/pages/shared/sections.tsx` (`PlanCards`), content files (`pricing.recommended`, `pricing.everythingIn`, `pricing.entitlements.earning_models`, `home.pricingCta`), every `planLines` caller; Test `test/content.test.ts`.

**Interfaces — Produces:** `planLines(c: Content, p: Plan, locale: Locale, previous?: Plan): string[]` (UX T2 order rules; disjunction `Intl.ListFormat`). `PlanCards` marks the featured `li` with `data-featured=""` **only when `plans.length >= 3`**, shows the Recommended pill there, passes `plans[i-1]` as `previous`.

- [ ] **Step 1: Failing tests** — UX T2 Step 1 tests, plus: `planLines` for a two-plan list where the second has no feature overlap returns no "Everything in" line; rendering `PlanCards` (via `renderToStaticMarkup`) with two plans contains no `data-featured` and no `Recommended`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** per UX T2 Step 3.
- [ ] **Step 4: Run** typecheck + unit → PASS.
- [ ] **Step 5: Commit** `fix(site): plan cards — Recommended, "Everything in", plain wording`.

### Task 3: Tokens, header and footer (UX T3 + redesign shell)

**Files:** Modify `src/styles.css` (`--color-clay: #b4532a`; light/dark comment; header pill rules), `src/pages/shared/shell.tsx`, `src/pages/shared/ui.tsx` (`Kicker` dot `bg-stamp-ink dark:bg-ember`; `Cta` gains `data-magnet` when `variant !== 'secondary'`), `src/client/islands.ts` (`syncThemeColor`, header `data-scrolled` unchanged); Test `test/dist.test.ts`.

**Interfaces — Produces:** one `<meta name="theme-color" content="#f5f5f5">`; `syncThemeColor()` sets `#14161b` when dark, called by `syncTheme()`. Header: `site-header` keeps `data-island="header"`; inner bar `.header-bar` becomes a rounded pill with border/shadow when `[data-scrolled]` (≥ lg; full-width bar below lg). Trial buttons `variant="stamp"`; theme + Menu `size-11`/`min-h-11`; language nav `hidden sm:flex` in the bar and a `sm:hidden` copy first in the drawer. Footer: `bg-ink` light / `dark:bg-night-2`, columns Product / Legal, language links (same path, `hrefLang`, `lang`, `aria-current="true"`), not-POS line, outlined wordmark (CSS `-webkit-text-stroke` class `.outline-word`).

- [ ] **Step 1: Failing dist tests** — UX T3's two tests (`one theme-color, light`; `the footer links every language to the same page`) plus `no page has a style attribute`: no built HTML matches `/\sstyle="/`.
- [ ] **Step 2: Run** `npm run build -w @lp/site && npm run test:dist -w @lp/site` → new tests FAIL (the style test may already pass; keep it as a guard).
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** build + dist + unit → PASS. Serve (`npm run preview -w @lp/site`) and check with a scratch Playwright script that, with `localStorage['perkorva.theme']='dark'` set by `addInitScript`, the theme-color reads `#14161b` after load.
- [ ] **Step 5: Commit** `feat(site): header pill, navy footer with language links, one theme colour, clay token`.

### Task 4: Home copy and content helpers (UX T4 copy + redesign keys)

**Files:** Modify `src/content/{schema,en,fr,ar}.ts`, `src/pages/shared/context.ts` (`whatsappUrl`), `src/pages/shared/sections.tsx` (`Proof`); Test `test/content.test.ts`.

**Interfaces — Produces (schema `home`):** `heroTitle` (UX copy), `talk`, `pause`, `play`, `owner: { title, text, points[3], mock: { visits, returning, rewards, review } }`, `proof: { title, items: { quote, name, business }[] }` (all `[]`), `switchKicker`, `switchTitle`, `before: text[3]`, `ownerKicker`, `sample`, `swatches`, `tones: text[4]`, `mock.week: text[7]` — values from the two specs' tables. `whatsappUrl(n: string): string` → `https://wa.me/<digits>`. `Proof({ proof }): ReactNode` → `null` when empty.

- [ ] **Step 1: Failing tests** — UX T4's `WhatsApp links keep digits only` and `the quotes section renders nothing…`; plus `the switch section pairs one "before" line with each benefit` (`before.length === benefits.length` in every locale).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** schema, copy in three locales, helpers. `heroText` unchanged (tested).
- [ ] **Step 4: Run** typecheck + unit (shape + wording rules) → PASS.
- [ ] **Step 5: Commit** `feat(site): Home copy for the redesign (owner, switch, proof, talk, swatches)`.

### Task 5: Home, part 1 — hero, marquee, before→after, night story chapter

**Files:** Create `src/pages/home/{hero,switch,story}.tsx`; Modify `src/pages/home.tsx` (composition), `src/pages/shared/art.tsx` (`PaperToDigital`: the two stacked card drawings), `src/styles.css`; Test `test/dist.test.ts`.

**Interfaces — Produces:**
- Hero: `h1` `text-[clamp(2.6rem,6.4vw,4.75rem)]`, one colour (a colour split would not be locale-safe; the cyan underline carries the accent). Words rise via `<span class="hero-word">` per word inside the h1 (the text stays readable as one heading; staggered with `:nth-child` delays in CSS, capped at 8). Talk link: `SITE.whatsapp ? whatsappUrl(SITE.whatsapp) : href(l,'contact')`. Trust list wraps. Hero CTAs wrapper `data-hero-ctas`. Grid background class `.hero-grid`. Seal `hidden lg:block`.
- Marquee: `<button type="button" data-island="marquee" aria-pressed="false" aria-label={h.pause} data-pause={h.pause} data-play={h.play}>` sibling of the `aria-hidden` band.
- Switch section `id="switch"`: `.switch-stage` (horizontal ≥ md, vertical < md) containing `PaperToDigital`; `.switch-wipe` uses `animation-timeline: view()` inside `@supports (animation-timeline: view())` and `prefers-reduced-motion: no-preference`; default (unsupported) = finished frame. Three pairs: struck mono `before[i]`, `benefits[i].title`, `benefits[i].text`. Replaces the benefits strip.
- Night chapter: `.night` class (night bg, chalk text, ember accents, works in both themes); `.blend-in` / `.blend-out` strips (`aria-hidden`, gradient `var(--color-paper)`→`var(--color-night)`; in dark theme paper is replaced by night so the strip is flat). Story keeps `data-island="story"`, `StoryPhone`, dots; steps stacked < lg (no carousel classes), `lg:min-h-[42vh]`, numbers `text-ember`, rail `.story-rail` with `--progress` set by the existing step observer; inactive steps dim the number only.

- [ ] **Step 1: Failing dist tests** — `Home has a pausable marquee…` (UX T6 Step 1, marquee half); `the switch section pairs every benefit` (en Home contains `Why switch`, `Lost in a wallet`, and all three benefit titles); `the story is a night chapter` (en Home has `class="…night…"` on the section with `aria-labelledby="steps"`); `dark theme flattens the blend strips` (styles CSS contains a `html[data-theme="dark"] .blend-in` rule).
- [ ] **Step 2: Run** build + dist → FAIL.
- [ ] **Step 3: Implement** the interfaces above; delete the old benefits strip and the carousel classes on steps.
- [ ] **Step 4: Run** build + dist + unit → PASS; serve and screenshot 1440×900 and 390×844 (en, ar) with JS on and off — content visible, no horizontal overflow.
- [ ] **Step 5: Commit** `feat(site): new hero, before/after section, night story chapter`.

### Task 6: Home, part 2 — models, owner, colours, proof, business types, pricing, final CTA, sticky bar

**Files:** Create `src/pages/home/{models,owner,colours,types,final,sticky}.tsx`; Modify `src/pages/home.tsx`, `src/pages/shared/art.tsx` (`DashboardMock`, `CARD_TONES.clay`), `src/pages/shared/sections.tsx` (`CategoryIndex` chips < md), `src/styles.css`; Test `test/content.test.ts` (`previewName`), `test/dist.test.ts`.

**Interfaces — Produces:**
- Models: stacked < md; ticket wrapper `data-tilt`.
- Owner: `DashboardMock({ m: Content['home']['owner']['mock'], week: string[], sample: string })` — 4 tiles (sample figures 48/31/9/2), 7 bars (`.bar` with `--h` set by class `h-[45%]`… static Tailwind heights), label pill `home.sample`; bars grow on `.reveal[data-in]`.
- Colours: fan cards `['clay','ink','stamp']` (front `stamp`, `filled` 7, back two 4); `<div role="radiogroup" data-island="swatches" aria-label={h.swatches}>` with four `<button role="radio" data-tone="stamp|clay|ink|paper" aria-checked aria-label={tones[i]}>`; front card carries `data-tone-target`; CSS `[data-tone-target][data-tone="clay"]{…}` etc.
- Types: desktop index rows carry `data-preview-name={previewName(code, locale, m.business)}`; sticky preview card `data-type-preview` (desktop only). `export function previewName(code: string, locale: Locale, fallback: string): string` lives in `src/pages/home/types.tsx` (build time): `CATEGORY_COPY[locale][code]?.mockBusiness ?? fallback`. Chips < md in `CategoryIndex`.
- Pricing: `PlanCards` cards gain `data-spotlight`; "Compare all plans" link.
- Proof after the colours section.
- Final CTA `FinalCta({ ctx })`: `.night` section `data-cta-band`, title `finalTitle`, text, ember CTA (`data-magnet`, `data-cta="trial"`), talk link, reward card (8/8, `.final-stamp` lands on reveal, `.final-burst` dots). Home uses it instead of `CtaBand`.
- Sticky bar: UX T6 markup (`data-island="sticky-cta"`, `hidden`, `sm:hidden fixed…`).

- [ ] **Step 1: Failing tests** — unit `previewName` (known code → `Nour Barbers` in en; unknown code → fallback); dist: UX T4's `Home shows the owner section and no empty quotes section`; UX T6's sticky-bar half; `colour swatches are a labelled radiogroup` (en Home contains `data-island="swatches"` with `role="radiogroup"` and four `role="radio"`); `the final CTA is a night chapter` (`data-cta-band` element has class `night`).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; remove `sage` from Home.
- [ ] **Step 4: Run** build + dist + unit → PASS; screenshots as Task 5.
- [ ] **Step 5: Commit** `feat(site): owner dashboard, card colours, types preview, night final CTA, sticky bar`.

### Task 7: Islands — interactions

**Files:** Create/extend `src/client/motion.ts`; Modify `src/client/islands.ts`; Test `test/motion.test.ts`.

**Interfaces — Produces (pure, in `motion.ts`):**
- `tiltFrom(rect: {left:number;top:number;width:number;height:number}, x: number, y: number, maxDeg: number, rtl: boolean): { rx: number; ry: number }` — clamped to ±maxDeg; `ry` sign flips in RTL.
- `magnetPull(rect, x, y, max: number): { dx: number; dy: number }` — ≤ max px, zero when the pointer is farther than one rect-size from the centre.
- `stickyVisible(s: { heroAbove: boolean; bandVisible: boolean; footerVisible: boolean }): boolean`.
- `centreOffset(list: {scrollWidth:number;clientWidth:number}, card: {offsetLeft:number;offsetWidth:number}): number | null` — null when the list does not overflow.
**Wiring in `islands.ts`:** marquee pause (toggles `aria-pressed`, label, `.is-paused`); sticky bar (< 640px, IntersectionObserver on `[data-hero-ctas]`, `[data-cta-band]`, `footer`); swatches (sets `data-tone` on `[data-tone-target]`, roving `aria-checked`, arrow keys); type preview (mouseenter/focus on rows → preview text, `.flip` class); tilt on `[data-tilt]`, magnet on `[data-magnet]`, spotlight on `[data-spotlight]` (`--mx/--my`) — fine pointer and motion allowed only; pricing centre on load (< 768px, `li[data-featured]` only); story: remove the auto-cycle, set `--progress` on the rail.

- [ ] **Step 1: Failing unit tests** for the four helpers: tilt clamps (pointer at far right → `ry === maxDeg`, RTL → `-maxDeg`), magnet zero outside range and ≤ max inside, sticky truth table (only `heroAbove && !band && !footer` is true), centre offset null without overflow and centred otherwise.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** helpers and wiring.
- [ ] **Step 4: Run** unit + build + dist (Home JS ≤ 50 KB) → PASS; scratch Playwright at 390×844: sticky hidden at top, visible after 1200px, hidden at the final CTA; marquee toggles paused; story `data-story` unchanged after 5 s idle; pricing `scrollLeft > 0`; swatch click changes the front card's `data-tone`. Repeat with `reducedMotion: 'reduce'`.
- [ ] **Step 5: Commit** `feat(site): interactions — sticky bar, marquee pause, swatches, types preview, tilt, magnet, spotlight`.

### Task 8: 3D hero upgrade

**Files:** Modify `src/client/hero3d.ts`.

**Interfaces — Consumes:** `nextLine`/`NextForms` (Task 1), `data-copy.locale`.
**Changes (values from the spec):** card face material `MeshPhysicalMaterial` (`clearcoat 0.6`, `clearcoatRoughness 0.25`); a pointer-following `PointLight`/second `DirectionalLight` for the sheen; tilt clamp ±8° (0.14 rad); touch → idle float only; one `InstancedMesh` (≤ 150 instances, `SphereGeometry` low-poly, cyan `#00f5d4`, `MeshBasicMaterial`) used for the 12-dot ring per stamp and the burst at 8/8; scroll-out: camera distance × (1 + 0.35·p) and card `rotation.x += 0.5·p` for p ∈ [0,1] of the hero leaving; DPR `min(devicePixelRatio, innerWidth < 900 ? 1.25 : 1.75)`; shadow map off < 900px; frame-time guard (EMA of frame ms > 20 for 60 frames → DPR × 0.75, once).

- [ ] **Step 1: Run** `npm run typecheck -w @lp/site` → PASS before changes (baseline).
- [ ] **Step 2: Implement** the changes.
- [ ] **Step 3: Run** typecheck + build; check the lazy chunk gzip size (`gzip -c dist/assets/hero3d-*.js | wc -c` ≤ 165 000).
- [ ] **Step 4: Manual check** (scratch Playwright, 1440×900, `--use-gl=swiftshader`): canvas appears (`.hero-stage[data-live]`), no console errors, a screenshot after 9 s shows the reward face; Arabic fills right-to-left.
- [ ] **Step 5: Commit** `feat(site): 3D hero — clearcoat sheen, pointer light, stamp ripples, reward burst, scroll-out`.

### Task 9: Docs and full verification

**Files:** Create `docs/adr/0025-landing-page-redesign.md`; Modify `docs/phase-15-status.md`, `docs/adr/0019-product-name-and-website-design.md` (superseded lines under R4, R7), the 2026-12-09 UX spec and plan (one "Superseded by …2026-12-11-landing-redesign…" line each, committed with them).

- [ ] **Step 1: ADR 0025** — decisions: approach A, night chapters, before/after section, owner section, Recommended label, proof hidden until permitted quotes, navy footer, single theme colour (supersedes 0019 R7), story no longer cycles (supersedes R4), language switch in the drawer on phones, 3D upgrades; dropped items (price format; keyboard access to decorative clicks) with reasons.
- [ ] **Step 2: Full verification** — `npm run build -w @lp/site`, `npm test -w @lp/site`, `npm run test:dist -w @lp/site`, `npm run lint`, `npm run typecheck -w @lp/site`; screenshots 1440×900 / 768×1024 / 390×844 × en/ar × light/dark, plus reduced motion and JS off; `npm run lighthouse -w @lp/site` on Home (mobile) — record numbers; e2e `npx playwright test e2e/tests/site.spec.ts` if Docker is up, otherwise say it was not run.
- [ ] **Step 3: Commit** `docs: ADR 0025 landing page redesign`.
