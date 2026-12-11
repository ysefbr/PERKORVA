# Landing page UI/UX fixes — design

> Superseded by `docs/superpowers/specs/2026-12-11-landing-redesign-design.md` (ADR 0025): these fixes were folded into the Home redesign and implemented there.

Date: 2026-12-09. Source: UI/UX review of the public website Home (`apps/site`, rendered at 1440×900 and
390×844 in fr/ar/en). Branch: `fix/landing-ux`. Plan: `docs/superpowers/plans/2026-12-09-landing-page-ux-fixes.md`.

## Intent

The Home page is well crafted but sells the customer's card rather than the owner's tool, shows a few
visible inconsistencies, hides much of its content behind mobile swipes, and has some contrast and motion
gaps. Fix all review findings in one pass, before launch, without inventing anything that isn't true.

## Decisions taken with the owner (2026-12-09)

| Topic | Decision |
| --- | --- |
| Scope | Fix every finding of the review in one branch (approach A below). |
| Social proof | No real customers yet. Build the section, **hidden until real quotes exist** (plan §P15: testimonials only from pilot businesses with written permission, EXT-12/EXT-15). |

## Approaches considered

- **A. One pass on the static site (chosen).** Quotes live in the per-locale content files; an empty list
  renders nothing. Owner-side visual is an HTML/SVG illustration like the story phone. Everything else is
  changes to `site.tsx`, `styles.css`, `islands.ts`, `hero3d.ts` and the content files.
- B. Quotes managed in the admin console through the API snapshot: a table, an endpoint and a screen for
  content that does not exist yet. Rejected as too much before launch.
- C. Two releases (bugs/mobile/accessibility first, copy later): leaves the largest selling problems live
  until EXT-15. Rejected.

## Goals

1. No visible inconsistency: every counter matches its stamps, every link-looking thing is a link.
2. The page speaks to the owner: an owner-side picture, an outcome headline, a low-commitment contact path,
   clearer pricing.
3. On a phone, content is readable without swiping through five carousels; a sign-up action is always near.
4. AA contrast for all text; moving content can be paused or stops by itself.

## Non-goals

- No change to the price format: `29.000 TND` stays, as the content test requires the site to format prices
  exactly like the dashboard (`formatMillimes`). (Review item dropped; see "Dropped items".)
- No new API, no admin screen, no new page.
- No change to the light-by-default theme (commit `8b0afc2`).

## Anti-goals

- No invented testimonials, figures, logos or "most popular" claims.
- No regression of the performance budget (Home JS stays far below 50 KB gzip; no new dependency).
- No layout that breaks RTL, reduced motion, or the existing e2e tests' intent.

## Constraints

- Static pre-render, vanilla islands, CSP with one hashed inline script (ADR 0017, 0019). No inline handlers.
- Logical CSS properties only; no letter-spacing on Arabic.
- Every locale fills the same content shape (content test); wording rules test applies to all new copy.
- Copy is a draft until EXT-15; Arabic reviewed later by EXT-13.

## Changes, by finding

### 1. Bugs

1. **3D hero "next" line.** Replace the fixed `mock.next` string with plural forms
   `mock.next: { one, two, few, other }` (every locale has all four keys; fr/en repeat `other`), chosen with
   `Intl.PluralRules(locale)` for `remaining = 8 − count`, `{n}` filled. A pure function `nextLine(copy, count)`
   in a new `src/client/mock-copy.ts`, used by `hero3d.ts`; `data-copy` carries the forms and the locale.
2. **Card progress label.** `mock.progress` becomes a template `'{n} of 8 visits'`; `PaperCard` fills it from
   `filled`, so the colour cards read 4/8, 4/8 and 7/8.
3. **Footer languages.** "Français · العربية · English" become links to the same page in each locale
   (`hreflang`, `lang`, `aria-current` on the current one).
4. **Browser bar colour.** One `theme-color` meta (`#f5f5f5`, no media query); the theme island sets it to
   `#14161b` when dark is chosen and back on light. Fix the stale comment in `styles.css`; the new ADR
   records that R7 of ADR 0019 ("system preference applies") was superseded by `8b0afc2`.

### 2. Selling to owners

5. **Social proof section** (`home.proof: { title, items: { quote, name, business }[] }`), placed after the
   card section. `items` is `[]` in all locales, so nothing renders and no heading is emitted. Schema allows
   an empty array; a comment points to the permission rule.
6. **Owner-side section** (`home.owner: { title, text, points[3], mock: { visits, returning, rewards, review } }`),
   after the earning models. Left: a browser-frame illustration (HTML/SVG, `aria-hidden`) of the owner
   dashboard for the sample business: four stat tiles and a small bar chart of the week. Right: title, text
   and three points in the existing ruled-list style. Illustration figures are sample UI, not claims.
7. **Headline.** `heroTitle` changes to an outcome; `heroText` keeps the scope sentence (tested).
8. **Talk-first link** under the hero buttons: `home.talk`. Links to `https://wa.me/<SITE_WHATSAPP>` when the
   number is configured, otherwise to the contact page.
9. **Pricing.**
   - The featured plan gets a **"Recommended"** label (`pricing.recommended`), an opinion, not a statistic.
   - From the second plan on, feature lines already in the previous plan are replaced by one line
     **"Everything in {plan}"** (`pricing.everythingIn`), placed after the limit lines, followed by the new
     features only; limit lines (customers, users, locations, services) always show. (No "plus:": with the
     current plans Business adds no feature to Pro, only higher limits.)
   - The earning-model line reads in plain words, joined with `Intl.ListFormat(..., { type: 'disjunction' })`:
     template `entitlements.earning_models` → "Rewards {models}" ("Rewards per visit, per service or per amount").
   - `pricingCta` → "Compare all plans".

### 3. Layout

10. Hero `h1` max size 6rem → 4.75rem (desktop shows 2–3 lines; buttons well inside a 768px-tall screen).
11. "How it works" desktop steps `min-h` 62vh → 42vh.
12. Seals: hero seal hidden below `lg`; CTA band seal hidden below `md` (no overlap with the button).
13. Colour cards use three clearly different tones: brand teal, clay `#b4532a`, navy ink. New tone `clay` in
    `CARD_TONES`; `sage` is no longer used on Home.
14. One colour for "Start free trial": the header and menu buttons use the `stamp` (teal) variant.
15. Footer background becomes navy ink (`bg-ink`) in light mode so the teal CTA band stands apart (dark mode
    unchanged).

### 4. Mobile

16. Benefits and earning models stack vertically on phones (no carousel).
17. Business types wrap as chips on phones (no single-row scroll).
18. Pricing stays a carousel on phones but opens centred on the featured plan (island, no smooth scroll on load).
19. Hero trust strip wraps instead of scrolling sideways.
20. **Sticky sign-up bar** below `sm`: fixed to the bottom (safe-area aware), appears once the hero buttons
    leave the screen, hides while the final CTA band or footer is visible. Hidden without JavaScript. Carries
    `data-cta="trial"`.
21. Tap targets ≥ 44px: theme and Menu buttons 44px; story dots get a 44px hit area; the language switch moves
    into the menu drawer below `sm` (it no longer fits at 44px beside the wordmark), staying in the header from `sm`.

### 5. Accessibility

22. Inactive steps (desktop): only the big number dims; heading and text keep full contrast; the active
    step's number takes the accent.
23. Accent on light backgrounds: step numbers (Home and How it works), and kicker dots use `stamp-ink` in
    light and `ember` in dark. Stamp ink marks stay cyan (decorative brand mark).
24. Motion: the phone story no longer auto-advances on small screens (it follows swipes and dot taps). The
    business-type band gets a visible pause/play button (`home.pause`, `home.play`, `aria-pressed`), outside the
    `aria-hidden` band.

## Copy (draft; Arabic to be reviewed by EXT-13)

| Key | en | fr | ar |
| --- | --- | --- | --- |
| `home.heroTitle` | Bring your regulars back more often | Faites revenir vos clients plus souvent | اجعل حرفاءك يعودون أكثر |
| `home.talk` | Prefer to talk first? Write to us | Vous préférez en parler d’abord ? Écrivez-nous | تفضّل الحديث أولًا؟ راسلنا |
| `home.owner.title` | Everything you need behind the counter | Tout ce qu’il vous faut derrière le comptoir | كل ما تحتاجه خلف الشبّاك |
| `home.owner.text` | See who comes back, confirm a visit in seconds and keep an eye on declared amounts. | Voyez qui revient, confirmez un passage en quelques secondes et gardez un œil sur les montants déclarés. | اعرف من يعود، أكّد الزيارة في ثوانٍ وتابع المبالغ المصرّح بها. |
| `home.owner.points` | Visits and returning customers at a glance · Every changed amount in a review list · Roles for owner, manager and staff | Passages et clients qui reviennent en un coup d’œil · Chaque montant modifié dans une liste à vérifier · Des rôles pour le propriétaire, le responsable et l’équipe | الزيارات والحرفاء العائدون في لمحة · كل مبلغ معدَّل في قائمة للمراجعة · أدوار للمالك والمسؤول والفريق |
| `home.owner.mock` | Visits this week · Returning customers · Rewards used · Amounts to review | Passages cette semaine · Clients qui reviennent · Récompenses utilisées · Montants à vérifier | زيارات هذا الأسبوع · حرفاء عائدون · مكافآت مستعملة · مبالغ للمراجعة |
| `home.proof.title` | What businesses say | Ce qu’en disent les entreprises | ماذا يقول أصحاب المؤسسات |
| `home.pause` / `home.play` | Pause animation / Play animation | Mettre en pause l’animation / Lancer l’animation | إيقاف الحركة / تشغيل الحركة |
| `home.mock.progress` | {n} of 8 visits | {n} sur 8 passages | {n} من 8 زيارات |
| `home.mock.next.one` | 1 more visit to: a free service | Encore 1 passage pour : une prestation offerte | زيارة واحدة أخرى للحصول على: خدمة مجانية |
| `home.mock.next.two` | (= other) | (= other) | زيارتان أخريان للحصول على: خدمة مجانية |
| `home.mock.next.few` | (= other) | (= other) | {n} زيارات أخرى للحصول على: خدمة مجانية |
| `home.mock.next.other` | {n} more visits to: a free service | Encore {n} passages pour : une prestation offerte | {n} زيارة أخرى للحصول على: خدمة مجانية |
| `home.pricingCta` | Compare all plans | Comparer toutes les offres | قارن كل العروض |
| `pricing.recommended` | Recommended | Recommandé | موصى به |
| `pricing.everythingIn` | Everything in {plan} | Tout ce qu’inclut {plan} | كل ما في {plan} |
| `pricing.entitlements.earning_models` | Rewards {models} | Récompenses {models} | مكافآت {models} |

Role names in `owner.points` follow the wording already used in `features.items` of each locale.

## Tests

- Content: the shape test covers the new keys; new tests for `nextLine` (every count 0–7 in fr/ar/en gives the
  right number and form), the progress template, and the wording rules on new copy.
- `planLines`: "Everything in" de-duplication, limits always shown, disjunction join.
- Dist test: footer language links per locale; a single `theme-color`; no proof section while `items` is empty;
  marquee pause button present; sticky bar present and `hidden` in the HTML.
- e2e `site.spec.ts`: still green; selectors adjusted only if the extra sticky "Start free trial" link changes
  a count.
- Manual: re-render the review screenshots (desktop, mobile, Arabic, 3D) and compare.

## Docs

- ADR 0025 (0024 is reserved by the billing-fixes plan): landing page review fixes; records the Recommended label, footer colour, the
  supersession of ADR 0019 R7 (theme) and R4 (story no longer cycles on small screens), and the dropped items.
- `docs/phase-15-status.md`: one line pointing to the ADR.

## Dropped items (with reason)

- **Price format "29.000 TND"**: kept; site and dashboard must format alike (tested decision).
- **Keyboard access to step cards and fanned cards**: the step cards' click is a shortcut for the story dots,
  which are keyboard buttons; the fanned cards are decorative. Neither carries functionality on its own.

## Left to the builder

Exact spacing, the dashboard illustration's drawing, the sticky bar's animation, and the ADR wording.
