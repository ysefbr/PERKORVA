# Home page redesign — design

Date: 2026-12-11. Branch: `feat/landing-redesign`. Plan: `docs/superpowers/plans/2026-12-11-landing-redesign.md`.
Wireframes (approved 2026-12-11): https://claude.ai/artifact/3wigvavbw2E8UdDsUdfF7o (private canvas: 4 desktop boards,
3 concept boards, 3 mobile boards).

## Intent

The owner asked for a premium, cinematic redesign of the public website's Home page: a stronger 3D hero, scroll
storytelling, purposeful motion, and a page that sells the product to business owners, without breaking what the
site already guarantees (static pre-render, tiny JavaScript, CSP, three locales with RTL, SEO, tested budgets).
The pending UX-review fixes (`2026-12-09-landing-page-ux-fixes-design.md`, never executed) are folded in.

## Decisions taken with the owner (2026-12-11)

| Topic | Decision |
| --- | --- |
| Approach | **A**: keep the architecture (React templates pre-rendered at build time, vanilla islands, one lazy three.js chunk). **No new dependency.** |
| UX fixes | Integrate every finding of the 2026-12-09 UX spec into this redesign; that plan is superseded. Its decisions (social proof hidden until real quotes, price format unchanged, copy table) stand. |
| Scope | Home page + the shared header, footer and design tokens. Inner pages are not redesigned; they inherit the shell and tokens. |
| Visual direction | Light page with two **night chapters**: "How it works" and the final CTA. |
| Wireframes | Approved as drawn. |

## Approaches considered

- **A. Build on the current architecture (chosen).** CSS scroll-driven animations + IntersectionObserver, a rebuilt
  three.js scene, ~3–5 KB of hand-written interaction code.
- B. A + GSAP/ScrollTrigger as a lazy chunk: +~40 KB for what CSS already does; Lenis rejected (scroll hijacking).
- C. React Three Fiber / Motion island: ships react-dom + R3F to the browser, breaks ADR 0017 and the 50 KB test,
  worst on the target phones. Rejected.

## Goals

1. A memorable first screen: outcome headline, clear CTAs, a 3D loyalty card that reacts to the pointer.
2. One story down the page: paper card → digital card → visit → reward → owner's view → close.
3. Sell to the owner: before/after pairs, an owner dashboard illustration, clearer pricing, talk-first path.
4. All UX-review findings fixed (bugs, contrast, mobile stacking, tap targets, motion control).

## Non-goals

- No redesign of Features, How it works, Pricing, category, contact, legal or 404 pages (they get the new
  header/footer/tokens only). No change to the price format (`formatMillimes`). No new API, admin screen or page.

## Anti-goals

- No invented testimonials, figures, logos or popularity claims; dashboard numbers are labelled sample UI.
- No regression of budgets: Home static JS ≤ 50 KB gzip (tested; target ≤ 15 KB); LCP, CLS, INP no worse.
- Nothing hidden without JS or under reduced motion; nothing that breaks RTL, CSP or the e2e tests' intent.

## Constraints (from the codebase)

- Static pre-render (`scripts/prerender.tsx`), islands only (`src/client/islands.ts`), one inline script (theme)
  allowed by hash; CSP `style-src 'self'`: no `style=""` in pre-rendered HTML (JS may set CSS variables).
- Tailwind scans only `src/pages/` — every class string lives there (or in `styles.css`).
- Logical properties; no letter-spacing on Arabic; every locale fills the same content shape; wording-rule tests
  (no industry terms in shared copy, threshold-only, no deferred features, no internal terms).
- Copy is a draft until EXT-15; Arabic reviewed by EXT-13.

## Design

### Tokens (`styles.css @theme`)

Unchanged palette (paper `#f5f5f5`, paper-2, card, ink `#0f172a`, muted, line, stamp cyan `#00f5d4`, stamp-ink teal
`#0f766e`, night `#14161b`, night-2, night-line, chalk, dim, ember `#2dd4bf`) **plus `clay` `#b4532a`**. Cyan is
decoration only on light; teal carries text/buttons on light; ember on night. Type: Bricolage Grotesque + Noto Kufi
Arabic (no new font). Hero h1 `clamp(2.6rem,6.4vw,4.75rem)`, H2 `clamp(2.1rem,4.5vw,3.5rem)`, final CTA up to ~5.75rem.

### Night chapters

A `.night` section wrapper forces night colours regardless of theme (night background, chalk text, ember accents).
Between light and night sections a decorative blend strip (`aria-hidden`, ~120–170px, gradient paper→night) — in dark
theme the strip is night→night (invisible). Reduced motion: the same static strip (it is a gradient, not an animation).

### Sections (Home, in order)

1. **Header** (shared): transparent sticky bar that becomes a floating pill after 12px of scroll
   (`data-scrolled`); trial button `stamp` variant; 44px theme/menu buttons; language switch in the drawer below
   `sm`. Magnetic trial button (pointer: fine only).
2. **Hero**: kicker, outcome h1 (word-by-word rise, accent on the second half), hand-drawn cyan underline, scope
   text, two CTAs, talk-first link, wrapping trust strip; right: the 3D stage over the static card; faint grid
   background. Seal hidden below `lg`.
3. **Marquee**: unchanged band, plus a visible pause/play button outside the `aria-hidden` band.
4. **Before → after** (new; replaces the benefits strip): heading + a stage where a worn paper card is wiped into
   the digital card by a cyan scan line, driven by a CSS view timeline (`animation-timeline: view()`) with a static
   finished frame as fallback; vertical on phones; mirrored in RTL. Below: three pairs, "before" (struck-through mono)
   → "after" (existing `benefits` title + text).
5. **How it works** (night chapter): existing sticky `StoryPhone` + steps; progress rail; only the number dims on
   inactive steps; no auto-advance on phones; steps stacked on phones (no carousel); `lg:min-h-[42vh]`.
6. **Three ways to earn**: tickets stacked on phones; pointer tilt (≤6°) on fine pointers.
7. **Behind the counter** (UX fix 6): browser-frame dashboard illustration (4 tiles + 7-bar chart, "Sample data"
   label, bars grow on reveal) + title/text/3 points.
8. **Your card, your colours**: fan of clay / ink / teal cards (front 7/8) + a radiogroup of swatches (teal, clay,
   navy ink, paper) that re-tint the front card via a `data-tone` attribute (island).
9. **Social proof**: built, renders nothing while `home.proof.items` is empty.
10. **Business types**: index on desktop with a sticky preview card whose business name follows the hovered/focused
    row (`mockBusiness` from `categories.ts`); wrapping chips on phones.
11. **Pricing teaser**: `PlanCards` with Recommended label on the featured plan, "Everything in {plan}" lines,
    disjunction wording, pointer spotlight; carousel opens centred on the featured plan on phones; "Compare all plans".
12. **FAQ**: unchanged component.
13. **Final CTA** (night chapter): huge title, text, ember CTA (magnetic), talk link, a reward card whose 8th stamp
    lands on reveal with a ring of cyan dots. Replaces `CtaBand` on Home only (inner pages keep `CtaBand`).
14. **Footer** (shared): navy ink in light; language links to the same page in each locale; legal; not-POS notice;
    outlined wordmark.
15. **Sticky sign-up bar** (phones): appears after the hero CTAs leave the viewport, hides over the final CTA and
    footer; `hidden` in HTML.

### 3D hero (`src/client/hero3d.ts`)

Keep the scene's story and loading rules (ADR 0019 R3/S5). Changes: clearcoat card material (`MeshPhysicalMaterial`)
with the key light following the pointer (sheen), pointer tilt clamped to ±8°, idle float on touch; one instanced
ring of cyan dots per stamp and a ≤150-dot burst at 8/8 (single `InstancedMesh`); scroll-out pulls the camera back and
turns the card toward edge-on; DPR cap 1.75 desktop / 1.25 below 900px, no shadow map below 900px; frame-time guard
drops DPR if frames exceed 20 ms. Card copy: plural-correct "next" line (`nextLine`), locale passed in `data-copy`.

### Motion rules

Only transform/opacity animate continuously; scroll-driven effects use CSS view timelines where supported and fall
back to a static final state; IntersectionObserver reveals as today; everything stops under
`prefers-reduced-motion`; loops have a pause control; directional motion mirrors in RTL. Pointer effects (tilt,
magnetic, spotlight) only for `(hover: hover) and (pointer: fine)`; JS writes CSS custom properties only.

### Copy

All UX-spec copy (2026-12-09 table) plus:

| Key | en | fr | ar |
| --- | --- | --- | --- |
| `home.switchKicker` | Why switch | Pourquoi changer | لماذا التغيير |
| `home.switchTitle` | The paper card, retired. Your regulars, kept. | La carte papier à la retraite. Vos habitués, eux, restent. | بطاقة الورق تتقاعد. وحرفاؤك الدائمون يبقون. |
| `home.before` | Lost in a wallet · Stamps anyone can copy · No idea who comes back | Perdue au fond d’un portefeuille · Des tampons faciles à copier · Impossible de savoir qui revient | تضيع في المحفظة · أختام يمكن لأي أحد تقليدها · لا تعرف من يعود |
| `home.ownerKicker` | For owners | Pour les gérants | لأصحاب المحلات |
| `home.sample` | Sample data | Données d’exemple | بيانات توضيحية |
| `home.swatches` | Card colour | Couleur de la carte | لون البطاقة |
| `home.tones` | Teal · Clay · Navy · Paper | Sarcelle · Argile · Marine · Papier | أخضر مزرق · طيني · كحلي · ورقي |
| `home.mock.week` | Mon … Sun (7 short day names) | Lun … Dim | إث … أح |

"After" lines reuse `home.benefits` (unchanged). Copy is a draft (EXT-15 / EXT-13).

## Tests

- Content: shape + wording rules cover new keys; UX-plan tests (`nextLine`, `fillCount`, `planLines` with
  `previous`, `whatsappUrl`, empty `Proof`).
- Dist: Home JS ≤ 50 KB; one theme-color; footer language links; no proof section; marquee pause button outside the
  `aria-hidden` band; sticky bar `hidden`; night chapters present; no `style=` attribute on any page; no `{n}`.
- e2e `site.spec.ts` stays green (selectors adjusted only for counts if needed).
- Manual: screenshots at 1440, 768, 390 in en and ar, light and dark, reduced motion; Lighthouse mobile on Home.

## Docs

ADR 0025 (landing page redesign and review fixes; supersedes ADR 0019 R4 (story cycling), R7 (system theme default,
already superseded by `8b0afc2`); records night chapters, the Recommended label, footer colour, dropped items).
`docs/phase-15-status.md`: one line. The 2026-12-09 UX spec and plan get a "Superseded by" note.

## Left to the builder

Exact spacing and easing values within the tokens, the dashboard illustration's drawing, the 3D camera curve on
scroll, the particle look, and the ADR wording.
