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
