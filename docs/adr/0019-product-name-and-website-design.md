# ADR 0019 — Product name PERKORVA and the public website design

- Status: accepted
- Date: 2026-12-04
- Context: the owner named the product ("the name is PERKORVA") and asked for the pages to be designed.
  This answers the product-name half of DEC-24. "The pages" was taken to mean the public website
  (`apps/site`), the only surface still unstyled beyond the P15 skeleton.

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Product name | `PERKORVA` is the default of `PRODUCT_NAME` (API: emails, "Powered by …"), the TOTP issuer, `PRODUCT_NAME` at the site build, the page titles of the staff, admin and card apps, and the card's web manifest. Site copy keeps the `{PRODUCT}` placeholder, filled from configuration | One name, set in configuration; a rename is a variable change, not a copy edit |
| 2 | Brand mark | A ring of eight dots (six filled, two faded) around a check: a visit card being completed. Inline SVG (`Logo`), same mark as `favicon.svg`; brand blue `#1f55c4` | No image request; readable at 16 px; works in light and dark |
| 3 | Visual system | Tailwind on the existing brand ramp; rounded cards, one dark "featured" plan, gradient CTA band; icons from `lucide-react` rendered at build time (no client JavaScript); the hero shows an HTML/SVG phone with a sample card (no screenshots until staging exists) | Static pre-render stays the rule (ADR 0017); islands unchanged |
| 4 | New copy keys | `home.heroBadge`, `heroSecondary`, `trust[3]`, `mock{…}`, `benefits[3]`, `cardPoints[3]` in fr/ar/en, validated by the content schema and the forbidden-terms test | The copy is still a draft for EXT-15 / EXT-13 |
| 5 | Performance | Header without `backdrop-blur`, glow as a radial gradient instead of a blur filter, the sample QR as one SVG path, a single phone illustration per page. The preview server now gzips text assets, as the Vercel edge does, so Lighthouse measures realistic transfer sizes | Lighthouse on Home, Pricing, a category page and Arabic Home: 100 accessibility / best practices / SEO, performance 96–100, LCP ≈ 0.76 s (target < 1.2 s) |
| 6 | Accessibility | The decorative step numbers are `aria-hidden`; the compact language links ("FR", "ع", "EN") carry an accessible name that contains the visible text (`FR · Français`) | axe `color-contrast` and `label-content-name-mismatch` |

Still open in DEC-24: the Apple Pass Type ID and wallet accounts (EXT-01/02/03).

## Revision 2026-12-04 — redesign ("make something better, three.js and animations")

The first design read as a generic SaaS template. It is replaced; rows 2, 3 and 5 above are superseded by this table.

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| R1 | Concept | The paper stamp card, reinvented: warm paper `#f2ede3`, ink `#161411`, one stamp red (`#e5482d` decoration only; `#c1371d` for text and buttons, 4.5:1 on paper); its own dark palette (night, chalk, ember). Tickets with notches and perforations, ink stamps, cards fanned out, an index list of business types — no icon tiles, no gradient blobs | The product replaces the paper loyalty card; the visual language says so |
| R2 | Type | Bricolage Grotesque (Latin) and Noto Kufi Arabic, self-hosted woff2 (`font-src 'self'`), declared in `styles.css` with only the subsets used; the main file of the page's script is preloaded. No letter-spacing on Arabic, taller line-height in RTL | Distinctive display type; Arabic joining must not break. Importing the @fontsource CSS produced absolute Windows paths through Tailwind's URL rebasing |
| R3 | 3D hero | `src/client/hero3d.ts` (three.js r187): a paper card on the page, a wooden rubber stamp presses one ink mark per visit, the counter on the card goes up, at 8/8 the card flips to the reward, then loops. Card texts are drawn from the page's copy (`data-copy`), so the scene follows the locale (RTL fills from the right). Lazy chunk (~140 KB gzip) loaded after `load` + idle, only from 900 px wide, with motion allowed, no data saver and WebGL 2; renders only while visible. Until its first frame, and everywhere else, the static HTML card (with CSS stamp animation) is shown | The Home JavaScript budget (≤ 50 KB gzip, static imports) is unchanged: three.js never loads on phones or for Lighthouse's mobile run |
| R4 | Motion | CSS only outside the hero: stamps pressing in, a hand-drawn underline, a marquee of business types, a scan line, a rotating seal, scroll-driven reveals and fanning cards (`animation-timeline: view()`, nothing hidden where unsupported), and a sticky "how it works" phone whose screen follows the step in view (cycles on small screens). Only transform/opacity animate continuously (compositor); everything stops under `prefers-reduced-motion` | Motion that explains the product, without main-thread cost |
| R5 | New copy key | `home.mock.confirmed` (fr/ar/en) for the scan screen | |
| R6 | Result | Lighthouse (mobile): 100 accessibility / best practices / SEO on all four pages, performance 99–100, LCP ≈ 0.76–0.91 s. Browser tests 16/16 | |
| R7 | Light / dark toggle | A header button ("Dark mode", `aria-pressed`) flips the theme and stores the choice in `localStorage` (`perkorva.theme`; no cookie). Without a choice the system preference applies (Tailwind `dark` variant = `html[data-theme=dark]`, or the media query unless `html[data-theme=light]`). The choice is applied before the first paint by the site's only inline script, allowed in the CSP by its SHA-256 hash (`SITE_THEME_SCRIPT` in `scripts/security-headers.mjs`; no `unsafe-inline`); a dist test checks the hash and that no other inline script exists | A separate `theme.js` worked but added a render-blocking request (Home LCP 0.91 → 1.12 s); inline + hash keeps 0.9 s |
