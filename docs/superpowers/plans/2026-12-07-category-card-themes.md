# Category Card Themes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nine card themes per business category (8 trades plus the General set, 81 in total), plus a new coffee-shop category. Any business can pick any theme, with its own category listed first.

**Architecture:** A theme is data: `category + layout + motif + stamp + 3 colours`. Layouts (15) own card structure, motif packs (one module per category) draw the trade artwork into fixed slots, and stamp glyphs draw progress. `@lp/contracts` and `@lp/ui` each hold the spec list (the card bundle must not pull in zod), and a test keeps the two copies identical.

**Tech Stack:** React 19 (Preact compat in the card app), Tailwind v4, inline SVG, Vitest, react-dom/server for render tests, PostgreSQL migrations, Playwright for screenshot review.

**Spec:** `docs/superpowers/specs/2026-12-07-category-card-themes-design.md` (theme tables, palettes and motifs are there; this plan does not repeat them).

## Global Constraints

- Card app initial JS ≤ 90 KB gzip (ADR 0010). Measure after Task 3 and Task 11.
- Every theme: `contrastRatio(primary, foreground) ≥ 4.5` and `contrastRatio(primary, label) ≥ 4.5` (`MIN_CONTRAST`).
- Theme ids are kebab-case and ≤ 40 characters. The ADR 0020 ids stay unchanged with `category: 'general'`.
- `@lp/ui` runtime code never imports `@lp/contracts`. Test files may (as a devDependency).
- Motif art draws only from the theme's three colours plus fixed decorative neutrals. It never contains text, and it uses `aria-hidden="true"` and `pointer-events-none`.
- Logical properties only (`start`/`end`, `ps`/`pe`); every theme must render correctly in RTL.
- System font stacks only; no web fonts.
- Seeded category codes: `barbershop`, `hair_beauty_salon`, `nail_studio`, `spa_wellness`, `massage_center`, `car_wash_detailing`, `fitness_studio`, `coffee_shop` (new), `other`. Themes for `other` use `category: 'general'`.
- New copy goes into fr, ar and en in the same change.
- Every task ends with `npx eslint . && npm run typecheck && npm test` passing.

## Review Focus

1. **Custom colours on a category theme**: a business tweaks the hexes after picking "Barber Pole". Expect the same structure, readable body text and accent (≥ 4.5:1), and motif art that recolours. The all-specs contrast test in Task 1 covers this; Task 3's pack test adds custom-palette renders.
2. **A business whose category has no themes** (an admin-created category, A-15): expect the picker to open on General with no empty chip. Test in Task 1 (`themesForCategory('pet_grooming')`).
3. **Category change after a theme was picked** (§14.6): the saved theme from the old category must still render and show as "Current". Test in Task 2, Step 1.
4. **RTL**: asymmetric art (razor, pole spiral, peeled sticker corner, hang-tag eyelet) must mirror or sit correctly, and the name must never sit under artwork. Each pack task ends with an RTL screenshot review; the "motifs emit no text" test is in Task 3.
5. **An unknown or removed theme id in storage** (typo, or a future theme deleted): expect the default theme, not a crash. Test in Task 1.

---

## File structure

`packages/ui/src/card-themes.tsx` becomes a re-export of a folder:

| File | Responsibility |
| --- | --- |
| `packages/ui/src/card-themes/specs.ts` | Types, `CARD_THEME_SPECS`, legacy map, `resolveCardTheme`, `themesForCategory`, colour helpers, `cardBodyColors` |
| `packages/ui/src/card-themes/layouts.tsx` | `LAYOUTS` registry: frame, surface, header art, divider, QR dock, member code per layout |
| `packages/ui/src/card-themes/stamps.tsx` | `StampIcon`, `TallyGroups`, `ThemedProgress`, trade glyphs |
| `packages/ui/src/card-themes/motifs/index.ts` | `MOTIFS` registry merging the packs |
| `packages/ui/src/card-themes/motifs/<category>.tsx` | One pack per category (`barbershop.tsx`, `coffee.tsx`, `salon.tsx`, `nails.tsx`, `spa.tsx`, `massage.tsx`, `carwash.tsx`, `fitness.tsx`) |
| `packages/ui/src/card-themes/components.tsx` | `LoyaltyCardShell`, `ThemedCardHeader`, `ThemePreviewThumb` |
| `packages/contracts/src/card-themes.ts` | `CARD_THEMES`, `LEGACY_CARD_THEME_IDS`, `canonicalCardThemeId`, `themesForCategory` (moved out of `tenant.ts`, re-exported from it) |
| `db/migrations/0019_coffee_shop_category.sql` | Coffee category, services, loyalty template |

---

### Task 1: Split the theme module and add the category model

Pure refactor plus the new fields. No visual change.

**Files:**
- Create: the `packages/ui/src/card-themes/` files above (except the packs), `packages/contracts/src/card-themes.ts`
- Modify: `packages/ui/src/card-themes.tsx` (becomes `export * from './card-themes/index.js'`), `packages/contracts/src/tenant.ts` (re-export), `packages/ui/package.json` (devDependency `"@lp/contracts": "*"`)
- Test: `packages/ui/test/card-themes.test.ts`, `packages/contracts/test/tenant.test.ts`

**Interfaces:**
- Produces:
  - `type ThemeCategory = 'general' | 'barbershop' | 'hair_beauty_salon' | 'nail_studio' | 'spa_wellness' | 'massage_center' | 'car_wash_detailing' | 'fitness_studio' | 'coffee_shop'`
  - `type LayoutId = 'kraft' | 'tile-band' | 'awning' | 'chalkboard' | 'bauhaus' | 'riso' | 'receipt' | 'deco-arch' | 'terrazzo' | 'ticket' | 'hang-tag' | 'label' | 'enamel' | 'stencil' | 'sticker'`
  - `type MotifId = string` (`'none'` for the General themes)
  - `CardThemePreset` gains `category: ThemeCategory; layout: LayoutId; motif: MotifId` (keeps `stampShape`)
  - `themesForCategory(code: string | null | undefined): readonly CardThemePreset[]` returns the category's nine, then General, then the other categories in seeded order. The same function exists in contracts over `CARD_THEMES`.
  - `CATEGORY_ORDER: readonly ThemeCategory[]` (seeded order: barbershop, hair_beauty_salon, nail_studio, spa_wellness, massage_center, car_wash_detailing, fitness_studio, coffee_shop, then general last), used for chips
  - `interface MotifProps { theme: ResolvedCardTheme; compact: boolean }` and `interface Motif { header?: FC<MotifProps>; band?: FC<MotifProps>; surface?: FC<MotifProps> }`. A layout renders `motif.header` in place of its default header art, `motif.band` in place of its divider fill, and `motif.surface` over its surface.

- [ ] **Step 1: Write failing tests**
  - ui: `'ui and contracts theme lists are identical'`: `expect(CARD_THEME_SPECS).toEqual(CARD_THEMES.map(t => ({ ...t })))` (import `CARD_THEMES` from `@lp/contracts`).
  - ui: `'General themes keep their ADR 0020 ids and map to their own layout'`: the 9 ids with `category: 'general'` and layouts `kraft, tile-band, awning, chalkboard, bauhaus, riso, receipt, deco-arch, terrazzo` in that order.
  - ui: `'an unknown saved theme id falls back to the default theme'`: `resolveCardTheme({ themeId: 'no-such-theme' }).id === 'receipt'`.
  - contracts: `'themesForCategory lists own category, then General, then the rest'`; for `'pet_grooming'`, General comes first. For now (General only) assert `themesForCategory('pet_grooming')[0].category === 'general'`.
  - Change existing `it.each(IDS)` render and contrast tests to iterate `CARD_THEME_SPECS`, so every later pack is covered automatically.
- [ ] **Step 2: Run** `npx vitest run` in `packages/ui` and `packages/contracts`. Expect FAIL (missing exports and fields).
- [ ] **Step 3: Implement.** Move code into the files above without behaviour change. `LOOKS` becomes `LAYOUTS: Record<LayoutId, Layout>`, keyed by layout instead of theme id; `lookId(theme)` becomes `layoutOf(theme): LayoutId` (custom colours → `'receipt'`). The six new layout ids may throw `not yet implemented` only if no spec uses them (none does yet).
- [ ] **Step 4: Run** `npx eslint . && npm run typecheck && npm test`. Expect PASS, including the 27 existing UI tests.
- [ ] **Step 5: Commit** `refactor(ui): split card themes into layouts, motifs and specs; add theme categories`

### Task 2: Category chips in the Settings theme picker

**Files:**
- Modify: `apps/web/src/features/settings/Settings.tsx`, `apps/web/src/locales/{fr,ar,en}.ts`
- Test: `packages/contracts/test/tenant.test.ts`

**Interfaces:**
- Consumes: `themesForCategory`, `CATEGORY_ORDER` (contracts), `useCategories()` (`apps/web/src/lib/queries.ts`, gives `{ code, name }` per category)
- Produces: no new exports. The "Current" tile is the one whose id equals `canonicalCardThemeId(saved)`.

- [ ] **Step 1: Failing test** (contracts): `'a theme saved under a previous category is still found'`: `themesForCategory('fitness_studio').some(t => t.id === 'receipt')` is `true`, and `canonicalCardThemeId('receipt') === 'receipt'`.
- [ ] **Step 2: Run.** It passes against Task 1's helper: it pins the category-change case rather than driving new code.
- [ ] **Step 3: Implement the picker:**
  - A horizontally scrolling chip row: own category first (pre-selected), General (`settings.themeGroupGeneral`: fr "Général", ar "عام", en "General"), then the others in `CATEGORY_ORDER`. Chip names come from `useCategories()`; hide chips for categories that have no themes yet.
  - Show the nine `ThemePreviewThumb`s of the active chip.
  - The saved theme's tile shows a "Current" label (`settings.themeCurrent`: fr "Actuel", ar "الحالي", en "Current").
  - Chips are `<button aria-pressed>` with a visible focus ring.
- [ ] **Step 4: Verify** with `npm run typecheck`, then a screenshot of Settings → Card appearance in LTR and RTL (dev servers 5173 + API, demo tenant from `npm run seed:demo`).
- [ ] **Step 5: Commit** `feat(web): group card themes by category in Settings`

### Task 3: Five new layouts and the barbershop pack (owner review gate)

**Files:**
- Create: `packages/ui/src/card-themes/motifs/barbershop.tsx`
- Modify: `layouts.tsx` (`ticket`, `label`, `enamel`, `stencil`, `sticker`), `stamps.tsx` (`scissors`, `razor`, `pole`, `towel`, `stud`, `foam`), `specs.ts` + `packages/contracts/src/card-themes.ts` (9 barbershop specs), web locales (names and taglines from the spec table)
- Test: `packages/contracts/test/tenant.test.ts`, `packages/ui/test/card-themes.test.ts`

**Interfaces:**
- Consumes: `Motif`, `MotifProps`, `LAYOUTS` (Task 1)
- Produces: `StampShape` gains the six glyphs. Layout structures match the spec's "Layout kit" table.

- [ ] **Step 1: Failing tests**
  - contracts: `'every seeded category with themes has exactly nine'`: for each category present in `CARD_THEMES`, count === 9; and `CARD_THEMES.filter(t => t.category === 'barbershop').length === 9`.
  - contracts: `'themes in one category are not colour swaps'`: per category, at least 7 distinct layouts, 9 distinct `layout|motif` pairs, and at least 2 distinct stamps.
  - contracts: ids ≤ 40 chars and unique across all 81 (extend the existing test).
  - ui: `'motif art contains no text'`: for every spec, the rendered card with the name `"N"` and member code `"C"` has text content equal to the text from identity, greeting, code and progress only (strip tags, assert no extra words).
  - ui: `'category themes keep readable bodies with custom colours'`: covered by the all-specs contrast test. Add the pole-red/white palette `{ '#B3261E', '#FFFFFF', '#FFFFFF' }` to `customPalettes`.
- [ ] **Step 2: Run.** Expect FAIL (no barbershop specs).
- [ ] **Step 3: Implement** the five layouts, six glyphs and nine barbershop themes per the spec table (layout, look, palette family). Colours are picked from the barbershop family and must pass the contrast tests.
- [ ] **Step 4: Run** the full checks. Restore the temporary preview page (`apps/card/zz-theme-preview.html` + `src/zz-theme-preview.tsx`) with a `?category=` filter, and take Playwright screenshots of barbershop in LTR, RTL, 3/8 and 8/8.
- [ ] **Step 5: Measure** `npm run build -w @lp/card`: record the gzip size of `main` + `components`. If the projection (barbershop pack size × 8 + today's size) exceeds 85 KB, switch packs to `import()` in this task. A pack then loads when `resolveCardTheme` names a non-General theme, and the layout renders without the motif until it arrives.
- [ ] **Step 6: Commit** `feat(ui): barbershop card themes and five new card layouts`
- [ ] **Step 7: STOP. Show the owner the barbershop screenshots** and wait for approval before Task 4. Feedback on style applies to all later packs.

### Task 4: Coffee-shop category

**Files:**
- Create: `db/migrations/0019_coffee_shop_category.sql`
- Modify: `packages/ui/src/category-icons.tsx` (`coffee` → lucide `Coffee`), `apps/site/src/content/categories.ts` (`coffee_shop` in en, fr, ar), `apps/site/scripts/fixture-snapshot.json` (category in each locale)
- Test: `apps/api/test/db/` (new `coffee-category.test.ts`), `apps/site/test/content.test.ts` (existing per-category check covers the fixture)

- [ ] **Step 1: Failing tests**
  - API DB: `'coffee_shop is seeded with services and a default stamp-card template'`: `GET /categories?locale=en` includes `{ code: 'coffee_shop', name: 'Coffee shop', iconKey: 'coffee' }`. Its templates include an "Espresso" service, and a default loyalty template with `required_points = 9` and `reward_type = 'free_service'` rewarding "Espresso". `POST /onboarding/tenants` with `categoryCode: 'coffee_shop'` succeeds.
  - Site: adding `coffee_shop` to the fixture makes the existing per-category copy test fail until the copy exists.
- [ ] **Step 2: Run** `npm run test:db` and the site tests. Expect FAIL.
- [ ] **Step 3: Migration.** Follow `0006_seed_categories.sql`:
  - Category: code `coffee_shop`; name fr "Café", ar "مقهى", en "Coffee shop"; description fr "Cafés, boissons et pâtisseries", ar "قهوة ومشروبات ومعجنات", en "Coffee, drinks and pastries"; icon `coffee`; unit fr "café/cafés", ar "قهوة/قهوات", en "coffee/coffees"; capabilities `'{}'`; `sort_order` 80.
  - Services, all `fixed` with no duration, prices in millimes: Espresso 2500, Cappuccino 4500, Filter coffee 3500, Tea 2500, Pastry 3000.
  - Loyalty template `stamp_card`: `per_visit`, 1 point per visit, `required_points` 9, `free_service` "Espresso" (fr "Espresso offert", ar "إسبريسو مجاني", en "Free espresso"), validity 60 days, cooldown 30 minutes.
- [ ] **Step 4: Site copy.** Title, description, heading, intro, `mockBusiness` "Café Sidi", 3 examples (per visit, per service, per amount spent) and 2 FAQs in each locale, following the file's wording rules.
- [ ] **Step 5: Run** `npm run db:migrate && npm run test:db`, the site tests and the full checks. Expect PASS.
- [ ] **Step 6: Commit** `feat: coffee-shop business category`

### Tasks 5–11: One theme pack per category

Each task follows the same five steps, with only the values changing. The tests from Task 3 cover structure, contrast, text-free motifs and the count of nine. The failing test that starts each task is the count for that category:

- [ ] **Step 1:** add `expect(CARD_THEMES.filter(t => t.category === '<code>').length).toBe(9)` to the contracts category test. Run it and see it fail.
- [ ] **Step 2:** add the nine specs (contracts and ui), the motif pack file, any new stamp glyphs, and locale names and taglines in fr/ar/en, using the spec's table for that category.
- [ ] **Step 3:** run the full checks. Expect PASS.
- [ ] **Step 4:** take preview screenshots for that category (LTR, RTL, 8/8), fix any art that overlaps the name, and check the card build size.
- [ ] **Step 5:** commit `feat(ui): <category> card themes`.

| Task | Category code | Pack file | New glyphs | Notes |
| --- | --- | --- | --- | --- |
| 5 | `coffee_shop` | `coffee.tsx` | `cup`, `bean`, `heart` | Menu Board uses chalkboard tallies drawn as cups |
| 6 | `hair_beauty_salon` | `salon.tsx` | `curl`, `sparkle`, `mirror` | Adds the `hang-tag` layout (eyelet on the inline-end corner, mirrored in RTL) |
| 7 | `nail_studio` | `nails.tsx` | `polish-drop`, `nail-tip`, `swatch` | |
| 8 | `spa_wellness` | `spa.tsx` | `stone`, `leaf`, `droplet` | Hammam motifs per the spec review notes |
| 9 | `massage_center` | `massage.tsx` | `palm` (reuses `stone`, `droplet`) | |
| 10 | `car_wash_detailing` | `carwash.tsx` | `bubble`, `tyre` (reuses `droplet`) | Plate Frame shows no real plate format or country marks |
| 11 | `fitness_studio` | `fitness.tsx` | `plate`, `dumbbell`, `check` | Chalk Bucket reuses chalkboard tallies |

### Task 12: Bundle, docs, cleanup

**Files:**
- Create: `docs/adr/0021-category-card-themes.md`
- Modify: `docs/phase-15-status.md`. Delete `apps/card/zz-theme-preview.html` and `apps/card/src/zz-theme-preview.tsx`.

- [ ] **Step 1:** `npm run build -w @lp/card`. Record the initial JS gzip size and confirm it is ≤ 90 KB. If packs are lazy, confirm one pack chunk loads per card.
- [ ] **Step 2:** Write ADR 0021 (model, layout kit, packs, picker, coffee category, bundle numbers, calls made) and add a row to the status doc.
- [ ] **Step 3:** Delete the preview files and run `npx eslint . && npm run typecheck && npm test && npm run test:db`. Expect all to pass.
- [ ] **Step 4:** Commit `docs: ADR 0021 category card themes`.
