# Landing Page UI/UX Fixes Implementation Plan

> Superseded by `docs/superpowers/plans/2026-12-11-landing-redesign.md` (ADR 0025): not executed on its own; its tasks were folded into that plan.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix every finding of the Home page UI/UX review of the public website (`apps/site`) in one branch.

**Architecture:** All changes stay inside the static pre-rendered site: page markup in `src/pages/site.tsx`,
styles in `src/styles.css`, copy in `src/content/{schema,en,fr,ar}.ts`, browser behaviour in the vanilla
islands (`src/client/islands.ts`, `src/client/hero3d.ts`). One new pure module, `src/client/mock-copy.ts`,
holds the card-counter text logic shared by the pre-render and the 3D hero.

**Tech Stack:** React 19 server rendering (build time only), Tailwind 4, zod, vitest, three.js, Playwright (manual checks).

**Spec:** `docs/superpowers/specs/2026-12-09-landing-page-ux-fixes-design.md` (copy table and decisions live there).

## Global Constraints

- Branch `fix/landing-ux` from `main`. Commit per task; push at the end.
- No new dependency. Home JavaScript stays ≤ 50 KB gzip (dist test).
- CSP: no inline script or handler beyond the hashed theme script; islands only.
- Logical properties only (`ms-`, `pe-`, `start-`…); no letter-spacing on Arabic (`rtl:tracking-normal`).
- Every locale fills the same content shape; all new copy passes the wording-rules test. Copy exactly as in the spec's table.
- Prices keep `formatMillimes` (unchanged). No invented testimonials, figures or popularity claims.
- Everything that moves stops under `prefers-reduced-motion`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Fewer than three plans in the snapshot (one or two): no "Recommended" label, no crash in "Everything in", the mobile pricing carousel does not try to centre a missing card.
2. A plural category the copy has no key for (Arabic `many`/`zero`, French `many`): `nextLine` falls back to `other`.
3. `SITE_WHATSAPP` given with `+`, spaces or dashes: the link must be `https://wa.me/<digits only>`.
4. A visitor whose stored choice is dark: the browser bar colour must be dark on load, not only after a toggle.
5. The sticky sign-up bar must never cover the final CTA band's button or the footer on a phone, and must not exist for visitors without JavaScript.

---

### Task 1: Card counters that match their stamps

**Files:**
- Create: `apps/site/src/client/mock-copy.ts`
- Modify: `apps/site/src/content/schema.ts` (`home.mock.progress`, `home.mock.next`), `en.ts`, `fr.ts`, `ar.ts`
- Modify: `apps/site/src/pages/site.tsx` (`PaperCard`, Home `copy` JSON at ~line 842, colour cards `filled`)
- Modify: `apps/site/src/client/hero3d.ts` (`Copy`, `drawFront` line ~217)
- Test: `apps/site/test/content.test.ts`, `apps/site/test/dist.test.ts`

**Interfaces:**
- Produces: `export type NextForms = { one: string; two: string; few: string; other: string }`;
  `export function fillCount(template: string, n: number): string` (replaces every `{n}`);
  `export function nextLine(forms: NextForms, locale: string, remaining: number): string`
  (`new Intl.PluralRules(locale).select(remaining)`, key missing → `other`, then `fillCount`).
- Schema: `mock.next` becomes `z.strictObject({ one: text, two: text, few: text, other: text })`; `mock.progress` is a `{n}` template.
- Home `data-copy` JSON gains `locale: ctx.locale`; `next` carries the forms object.

- [ ] **Step 1: Write the failing tests** in `content.test.ts`, new `describe('card counters')`:

```ts
it('the next line agrees with the remaining visits in every locale', () => {
  expect(nextLine(CONTENT.en.home.mock.next, 'en', 1)).toBe('1 more visit to: a free service');
  expect(nextLine(CONTENT.en.home.mock.next, 'en', 5)).toBe('5 more visits to: a free service');
  expect(nextLine(CONTENT.fr.home.mock.next, 'fr', 1)).toBe('Encore 1 passage pour : une prestation offerte');
  expect(nextLine(CONTENT.fr.home.mock.next, 'fr', 3)).toBe('Encore 3 passages pour : une prestation offerte');
  expect(nextLine(CONTENT.ar.home.mock.next, 'ar', 1)).toBe('زيارة واحدة أخرى للحصول على: خدمة مجانية');
  expect(nextLine(CONTENT.ar.home.mock.next, 'ar', 2)).toBe('زيارتان أخريان للحصول على: خدمة مجانية');
  expect(nextLine(CONTENT.ar.home.mock.next, 'ar', 5)).toBe('5 زيارات أخرى للحصول على: خدمة مجانية');
  for (const l of LOCALES) for (let r = 1; r <= 8; r++) {
    const s = nextLine(CONTENT[l].home.mock.next, l, r);
    expect(s).not.toContain('{n}');
    if (r >= 3) expect(s).toContain(String(r));
  }
});
it('falls back to the "other" form for a plural category the copy lacks', () => {
  expect(nextLine({ one: 'a', two: 'b', few: 'c', other: '{n} x' }, 'ar', 11)).toBe('11 x');
});
it('the progress label is filled from the stamp count', () => {
  expect(fillCount(CONTENT.en.home.mock.progress, 7)).toBe('7 of 8 visits');
  expect(fillCount(CONTENT.ar.home.mock.progress, 4)).toBe('4 من 8 زيارات');
});
```

In `dist.test.ts` add: `'the colour cards show the count of their own stamps'`: `en/index.html` contains `7 of 8 visits` and `4 of 8 visits`, and no page contains `{n}`.

- [ ] **Step 2: Run** `npm test -w @lp/site` — Expected: FAIL (`nextLine` not exported / schema mismatch).
- [ ] **Step 3: Implement** `mock-copy.ts`; update schema and the three locale files with the spec's `mock.progress` / `mock.next` copy (fr/en `two` and `few` equal `other`); `PaperCard` renders `fillCount(m.progress, filled)`; colour cards keep `filled` 4/4/7 (front card 7). `hero3d.ts`: `Copy.next: NextForms`, `Copy.locale: string`; draw `count === 8 ? copy.reward : nextLine(copy.next, copy.locale, 8 - count)`. Category pages' `PaperCard` (Business, ~line 1123) keeps working through the same template.
- [ ] **Step 4: Run** `npm run typecheck -w @lp/site && npm test -w @lp/site` — Expected: PASS (dist tests skipped until Task 7's build).
- [ ] **Step 5: Commit** `fix(site): card counters match their stamps (3D hero, colour cards)`.

### Task 2: Clearer plan cards

**Files:**
- Modify: `apps/site/src/pages/site.tsx` (`planLines` ~line 72, `PlanCards` ~line 737, Home pricing link)
- Modify: `schema.ts` (`pricing.recommended`, `pricing.everythingIn`), `en.ts`, `fr.ts`, `ar.ts` (`pricing.entitlements.earning_models`, `home.pricingCta`)
- Test: `apps/site/test/content.test.ts`

**Interfaces:**
- Produces: `export function planLines(c: Content, p: Plan, locale: Locale, previous?: Plan): string[]`.
  Order: limit lines (always), then — when `previous` is given and at least one feature line of `p` also
  appears in `planLines(c, previous, locale)` — one `fill(c.pricing.everythingIn, { plan: previous.name })`
  line, then only the feature lines `previous` lacks. Earning models join with
  `new Intl.ListFormat(locale, { type: 'disjunction' })`.
- `PlanCards` passes `plans[i - 1]` as `previous`; the featured plan (only when `plans.length >= 3`) shows a
  pill with `c.pricing.recommended`.

- [ ] **Step 1: Update the existing test and add new ones** in `content.test.ts`:

```ts
// existing 'describes entitlements…' test, new signature and wording:
expect(planLines(CONTENT.en, plan, 'en')).toEqual(['Customers: 2000', 'Users: unlimited', 'Rewards per visit or per amount', 'Customer export']);

it('a higher plan lists its limits, then "Everything in" the previous plan, then only what it adds', () => {
  const fx = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'scripts', 'fixture-snapshot.json'), 'utf8')) as { plans: Plan[] };
  const [starter, pro, business] = fx.plans as [Plan, Plan, Plan];
  expect(planLines(CONTENT.en, pro, 'en', starter)).toEqual([
    'Customers: 2000', 'Users: 6', 'Locations: 2', 'Services: 100', 'Everything in Starter',
    'Rewards per visit, per service, or per amount', 'Card in your colours', 'Advanced statistics', 'Emails to your customers',
  ]);
  expect(planLines(CONTENT.en, business, 'en', pro)).toEqual(['Customers: unlimited', 'Users: 15', 'Locations: 5', 'Services: 300', 'Everything in Pro']);
  expect(planLines(CONTENT.en, starter, 'en')).not.toContain('Everything in');
});
```

(Expected limit-line order follows the existing `planLines` key order; adjust only if the current order differs.)

- [ ] **Step 2: Run** `npm test -w @lp/site` — Expected: FAIL.
- [ ] **Step 3: Implement** the signature above, the copy from the spec (`earning_models`: "Rewards {models}" / "Récompenses {models}" / "مكافآت {models}"; `pricingCta`; `recommended`; `everythingIn`), the Recommended pill (top of the featured card, `stamp`/`white` styling consistent with the card), and update every `planLines` caller.
- [ ] **Step 4: Run** `npm run typecheck -w @lp/site && npm test -w @lp/site` — Expected: PASS.
- [ ] **Step 5: Commit** `fix(site): plan cards — Recommended label, "Everything in", plain wording`.

### Task 3: Header, footer and theme

**Files:**
- Modify: `apps/site/src/pages/site.tsx` (`Head` theme-color ~line 374, `Header`, `Footer`)
- Modify: `apps/site/src/client/islands.ts` (`syncTheme`)
- Modify: `apps/site/src/styles.css` (top comment on light/dark)
- Test: `apps/site/test/dist.test.ts`

**Interfaces:**
- Produces: header and drawer "Start free trial" use `Cta variant="stamp"`; `islands.ts` `syncThemeColor()` sets
  `meta[name="theme-color"]` to `#14161b` when `isDark()`, else `#f5f5f5`, called from `syncTheme()` (which runs on load).

- [ ] **Step 1: Write the failing dist tests:**
  - `'one theme-color, light'`: every page has exactly one `name="theme-color"`, with `content="#f5f5f5"`.
  - `'the footer links every language to the same page'`: in `en/pricing/index.html`, the `<footer>` part contains
    `href="/fr/pricing/"` with `hreflang="fr"`, `href="/ar/pricing/"` with `hreflang="ar"`, and the `en` link has `aria-current="true"`.
- [ ] **Step 2: Run** `npm run build -w @lp/site && npm run test:dist -w @lp/site` — Expected: the two new tests FAIL.
- [ ] **Step 3: Implement:**
  - Single theme-color meta; `syncThemeColor` in `islands.ts`; rewrite the `styles.css` comment ("light unless the visitor chose dark").
  - Footer: `bg-ink` in light (dark unchanged); the language line becomes three links (same path, `hreflang`, `lang`, `aria-current`).
  - Header: trial buttons `variant="stamp"`; theme and Menu buttons `size-11` / `min-h-11` at all widths; the language `nav` is `hidden sm:flex` in the header and a copy (`sm:hidden`) is the first item of the drawer, with 44px links.
- [ ] **Step 4: Run** build + `npm run test:dist -w @lp/site` + `npm test -w @lp/site` — Expected: PASS. Then serve and,
  with `localStorage['perkorva.theme'] = 'dark'` set before load (Playwright `addInitScript`), check the
  theme-color meta reads `#14161b` right after load (Review Focus 4).
- [ ] **Step 5: Commit** `fix(site): footer language links, one theme colour, one trial-button colour, 44px header targets`.

### Task 4: New Home content — owner section, quotes, headline, talk link

**Files:**
- Modify: `schema.ts` (`home.owner`, `home.proof`, `home.talk`, `home.pause`, `home.play`), `en.ts`, `fr.ts`, `ar.ts` (`heroTitle` too)
- Modify: `apps/site/src/pages/site.tsx` (Home; new `OwnerDashboard`, exported `Proof`, exported `whatsappUrl`)
- Test: `apps/site/test/content.test.ts`, `apps/site/test/dist.test.ts`

**Interfaces:**
- Schema: `owner: z.strictObject({ title: text, text, points: z.array(text).length(3), mock: z.strictObject({ visits: text, returning: text, rewards: text, review: text }) })`;
  `proof: z.strictObject({ title: text, items: z.array(z.strictObject({ quote: text, name: text, business: text })) })` (comment: only pilot businesses with written permission, plan §P15 / EXT-12);
  `talk`, `pause`, `play`: `text`. All locales ship `proof.items: []`.
- Produces: `export function whatsappUrl(n: string): string` → `https://wa.me/${digits}`;
  `export function Proof({ proof }: { proof: Content['home']['proof'] }): ReactNode` → `null` when `items` is empty.
  Talk link href: `SITE.whatsapp ? whatsappUrl(SITE.whatsapp) : href(l, 'contact')`.

- [ ] **Step 1: Write the failing tests:**

```ts
it('WhatsApp links keep digits only', () => {
  expect(whatsappUrl('+216 20-123 456')).toBe('https://wa.me/21620123456');
});
it('the quotes section renders nothing until real quotes exist', () => {
  for (const l of LOCALES) expect(CONTENT[l].home.proof.items).toEqual([]);
  expect(Proof({ proof: CONTENT.en.home.proof })).toBeNull();
});
```

  Dist: `'Home shows the owner section and no empty quotes section'`: `en/index.html` contains `Everything you need behind the counter`, does not contain `What businesses say`, and contains `href="/en/contact/"` (no `SITE_WHATSAPP` in the test build).
- [ ] **Step 2: Run** tests — Expected: FAIL.
- [ ] **Step 3: Implement** the copy from the spec; the owner section after the earning models (browser-frame illustration, `aria-hidden`, four stat tiles labelled from `owner.mock` with sample figures and a 7-bar week chart; right column title, text, three points in the card-points list style with icons `BarChart3`, `Scale`, `Users`); `Proof` placed after the card section (when non-empty: heading `proof.title`, quote cards with name and business); talk link under the hero buttons (`text-sm`, underline in accent).
- [ ] **Step 4: Run** typecheck, unit and dist tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(site): owner section, outcome headline, talk-first link; quotes section hidden until real quotes`.

### Task 5: Layout, mobile stacking and contrast (markup and CSS)

**Files:**
- Modify: `apps/site/src/pages/site.tsx` (Home hero, benefits, steps, models, fan, `CategoryIndex`, `CtaBand`, `Kicker`, HowItWorks step numbers, `CARD_TONES`)
- Modify: `apps/site/src/styles.css` (inactive-step rule, fan)

- [ ] **Step 1: Apply the spec's values:**
  - Hero `h1`: `text-[clamp(2.35rem,6.4vw,4.75rem)]`; trust list wraps on all widths (`flex-wrap`, no overflow scroll); hero `Seal` `hidden lg:block`.
  - `CtaBand` seal `hidden md:block`.
  - Steps: `lg:min-h-[42vh]`; the step number uses `text-stamp-ink dark:text-ember`; CSS: under `[data-story-ready]`, an inactive step dims only its number (`[data-step]:not([data-active]) > span:first-child { opacity: .35 }`), and the `opacity: .5` on the whole step is removed. How it works page numbers and `Kicker` dot: `bg-stamp-ink dark:bg-ember` / `text-stamp-ink dark:text-ember`.
  - Story dots: `h-11 min-w-11` hit area (visual bar unchanged).
  - Benefits and earning models: drop the `max-md:flex …overflow-x-auto snap` classes; stack as a one-column grid with rules on phones.
  - `CategoryIndex`: below `md` a wrapping chip list (`flex flex-wrap gap-2`, chips `min-h-11 rounded-full border px-4`, icon + name, no arrow); `md` and up unchanged.
  - `CARD_TONES` gains `clay: 'bg-[#b4532a] text-white'`; colour cards use `['clay', 'ink', 'stamp']`, front card `stamp` with `filled` 7.
- [ ] **Step 2: Verify** `npm run build -w @lp/site && npm test -w @lp/site && npm run test:dist -w @lp/site` — Expected: PASS; then serve (`npm run preview -w @lp/site`) and check 390 px and 1440 px with the scratch screenshot script: no sideways page overflow, hero buttons above y = 700 at 1366×768, categories wrap, benefits stack.
- [ ] **Step 3: Commit** `fix(site): hero size, stacked mobile sections, category chips, distinct card colours, AA contrast`.

### Task 6: Behaviour — sticky sign-up bar, marquee pause, story, pricing carousel

**Files:**
- Modify: `apps/site/src/pages/site.tsx` (Home: sticky bar markup, marquee button)
- Modify: `apps/site/src/client/islands.ts`
- Modify: `apps/site/src/styles.css`
- Test: `apps/site/test/dist.test.ts`

**Interfaces:**
- Markup: `<div data-island="sticky-cta" hidden class="sm:hidden fixed inset-x-0 bottom-0 z-40 …pb-[max(0.75rem,env(safe-area-inset-bottom))]">` containing a full-width `Cta variant="stamp"` (`data-cta="trial"`); hero buttons wrapper gets `data-hero-ctas`; `CtaBand` section gets `data-cta-band`.
- Marquee: `<button type="button" data-island="marquee" aria-pressed="false" aria-label={h.pause}>` placed next to (not inside) the `aria-hidden` band; pressed state sets the label to `h.play` and adds `.is-paused` on the band (`.is-paused .marquee-track { animation-play-state: paused }`). Labels travel as `data-pause` / `data-play`.

- [ ] **Step 1: Write the failing dist test** `'Home has a pausable marquee and a sticky bar hidden until JavaScript shows it'`: `en/index.html` contains `data-island="marquee"` with `aria-pressed="false"` outside any `aria-hidden="true"` element (check the button is not between the band's opening tag and its closing), and `data-island="sticky-cta"` with the `hidden` attribute.
- [ ] **Step 2: Run** build + dist test — Expected: FAIL.
- [ ] **Step 3: Implement in `islands.ts`:**
  - Sticky bar: one `IntersectionObserver` on `[data-hero-ctas]`, `[data-cta-band]` and `footer`; show (`hidden = false`, class for slide-in) only while the hero buttons are above the viewport and neither the band nor the footer intersects. Only below 640 px (`matchMedia('(max-width: 639px)')`).
  - Marquee button toggles `aria-pressed`, label and `.is-paused`.
  - Story: delete the `cycle` observer and its interval (no auto-advance); swipes and dots unchanged.
  - Pricing carousel: below 768 px, on load, scroll each plan list so the featured card (`li[data-featured]`, set by `PlanCards` when it marks the featured plan) is centred, `behavior: 'auto'`; do nothing if there is no featured card or the list does not overflow.
- [ ] **Step 4: Verify:** dist test PASS; serve and run a scratch Playwright check at 390×844: sticky bar hidden at top, visible after scrolling 1200 px, hidden when the final CTA band is in view; marquee button toggles `animation-play-state` to `paused`; story `data-story` unchanged after 5 s idle; Home pricing list `scrollLeft > 0` with the Pro card centred. Also with `reducedMotion: 'reduce'` and with JavaScript disabled (bar absent).
- [ ] **Step 5: Commit** `feat(site): sticky mobile sign-up bar, pausable marquee, no story autoplay, pricing opens on the recommended plan`.

### Task 7: Docs and full verification

**Files:**
- Create: `docs/adr/0025-landing-page-review-fixes.md`
- Modify: `docs/phase-15-status.md`, `docs/adr/0019-product-name-and-website-design.md` (one "Superseded in part by ADR 0025" line under R4 and R7)

- [ ] **Step 1: Write ADR 0025:** context (review), decisions (Recommended label not "most popular"; quotes hidden until permitted pilot quotes; navy footer; light default with a single theme colour — supersedes 0019 R7; story no longer cycles — supersedes 0019 R4; language switch in the menu on phones), dropped items (price format; keyboard access to decorative clicks) with reasons.
- [ ] **Step 2: Status line** in `docs/phase-15-status.md` pointing to ADR 0025.
- [ ] **Step 3: Full verification:** `npm run build -w @lp/site`, `npm test -w @lp/site`, `npm run test:dist -w @lp/site`, `npm run lint` (repo), and re-render the review screenshots (desktop 1440×900 light, 3D hero, mobile 390×844 en and ar) and compare against every finding. If Docker is running, `npx playwright test e2e/tests/site.spec.ts`; otherwise say it was not run.
- [ ] **Step 4: Commit** `docs: ADR 0025 landing page review fixes` (include the spec and this plan).
- [ ] **Step 5: Push** `git push -u origin fix/landing-ux`.
