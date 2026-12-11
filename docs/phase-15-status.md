# Phase 15 status (plan §28 P15 — public website and landing page)

Updated 2026-12-04. Decisions: [ADR 0017](adr/0017-phase-15-public-website.md). Scope chosen by the owner:
the **skeleton** the plan allows before DEC-24 (name), DEC-02 (domain) and EXT-15 (copy). P14 waits for
pilot evidence (DEC-33). Since then the owner named the product **PERKORVA** (DEC-24) and the site got its
visual design ([ADR 0019](adr/0019-product-name-and-website-design.md)): Lighthouse 100 accessibility / best
practices / SEO, performance 96–100, LCP ≈ 0.76 s on Home, Pricing, a category page and Arabic Home.

## Done and verified

| Area | Where | Evidence |
| --- | --- | --- |
| Workspace, pre-render, islands | `apps/site` | Build: 18 routes × 3 locales; Home JavaScript 1.7 KB gzip (budget 50 KB) |
| Pages (fr, ar RTL, en) | Home, features, how it works, one page per category, pricing, for customers, contact, 4 legal pages, 404 | Browser test over every page and locale: no console error, no CSP violation, no cookie |
| Plans and categories | Build-time snapshot of `GET /plans`, `GET /categories` | Browser test: every price equals `GET /plans`; a category created as data only has its page |
| Sign-up hand-off | Site CTAs → `register?lang&plan&category`; staff app hints | Browser test: pricing (Pro) + category page → sign up → category step skipped to the hinted category → Pro highlighted |
| Contact endpoint | `POST /api/v1/public/contact` | API tests (7): delivery with Reply-To, validation, Turnstile, 5/h limit, CORS scoped to the site, 503 paths; browser test to the inbox |
| Legal links | Site footer; dashboard, sign-in pages, card (`VITE_SITE_URL`); email footers (`SITE_ORIGIN`) | Email test; links render when configured |
| SEO | Meta, canonical, hreflang, JSON-LD, sitemap, robots | Build checks: every page has lang/dir, canonical, hreflang; JSON-LD parses; sitemap alternates |
| SEO audit fixes (2026-12-07, [ADR 0019 S1–S8](adr/0019-product-name-and-website-design.md)) | Per-category copy, noindex 404/legal, share images per locale, Organization/WebSite/Breadcrumb data, 3D hero on phones after first interaction, launch guard against the staging `vercel.json` | Site unit 8 + build checks 8 pass on a production build; Lighthouse mobile SEO 100 on all 4 pages; Home performance 71 → 79–95, category page 100 |
| Card themes redesign (2026-12-07, [ADR 0020](adr/0020-card-themes-redesign.md)) | Nine new themes modelled on counter objects (kraft punch card, zellige, awning, chalkboard, Bauhaus, riso, receipt, deco arch, terrazzo); legacy theme ids map to the nearest one | Contracts 93 + UI 27 tests pass; lint and typecheck clean; card initial JS ≈ 62 KB gzip |
| Card themes by category (2026-12-07, [ADR 0021](adr/0021-category-card-themes.md)) | 81 themes: 9 General + 9 per business category (new `coffee_shop` category, migration 0019); 15 layouts with trade motif packs; Settings lists the business's own category first, any theme selectable | Contracts 98, UI 255, web 87, card 18, site 16 tests pass; lint and typecheck clean; card initial JS 77.24 KB gzip (budget 90) |
| Landing page redesign (2026-12-11, [ADR 0025](adr/0025-landing-page-redesign.md)) | Home rebuilt in sections: outcome hero, before → after wipe, night "How it works" and final-CTA chapters, owner dashboard, colour swatches, business-type preview, phone sign-up bar; 3D hero with clearcoat, stamp ripples, reward burst and scroll-out; the 2026-12-09 UI/UX review fixes folded in | Site unit 25 + build checks 18 pass; lint and typecheck clean; islands 4.4 KB gzip, 3D chunk 145.7 KB gzip (budget 165). Lighthouse mobile, 3 runs alternating with `main` on the same machine: accessibility / best practices / SEO 100 on all 4 pages (main: accessibility 95–96); performance Home 96–98, Pricing 97–100, category 99, Arabic Home 94–99 (main on the same runs: 77–98, 100, 89–99, 90–95); LCP ≈ 0.9 s. e2e not run (port 5292 held by a dev server) |
| Hosting config | `scripts/security-headers.mjs` (`site`), `apps/site/scripts/serve.ts` | Header and redirect browser test |
| Content rules | `src/content/*` with schema | Unit tests: same shape in 3 locales, wording, scope (no deferred feature), internal terms |

Totals: database tests 259, API unit 76, site unit 6 + build checks 4, card 18, contracts 91, ui 3; browser
tests 16/16 on three consecutive runs; lint and typecheck clean; `npm audit` 0; bundle scan 137 files clean.

## P15.10 acceptance

| Criterion | State |
| --- | --- |
| All pages live at DOMAIN in fr/ar/en; www → apex; staging and previews noindex | Built and tested locally (noindex outside production); **deploy waits for DEC-02** |
| Lighthouse mobile ≥ 95, LCP < 1.2 s on 4G | Done (ADR 0018): 100 in all four categories on Home, Pricing, a category page and Arabic Home; LCP ≈ 0.9 s; in CI |
| Prices on /pricing match GET /plans (automated in CI) | Done (browser test) |
| One click from any page to Register with plan, category and language | Done |
| Every active category has a page, incl. an admin-created one, no category conditionals | Done |
| Contact form → sales inbox; Turnstile and rate limits; nothing stored | Done (needs `CONTACT_INBOX` and an email provider, DEC-13) |
| No cookies; no CSP violations | Done |
| Legal pages carry EXT-06 texts; dashboard, card and emails link to them | Links done; **texts wait for EXT-06** |
| Copy reviewed (Arabic by EXT-13), scope checklist, testimonials with permission | Scope checklist automated; **copy is a draft** (EXT-15, EXT-13); no testimonials |

## To finish P15 (owner inputs)

- ~~DEC-24 product name~~ (PERKORVA, done), DEC-02 domain (then `node scripts/security-headers.mjs --domain …`
  writes `apps/site/vercel.json`), a fourth Vercel project with root `apps/site`.
- EXT-15 copy and per-category texts, EXT-13 Arabic review, EXT-06 legal texts.
- DEC-38 analytics, DEC-39 contact channels (email address, WhatsApp number: `SITE_CONTACT_EMAIL`, `SITE_WHATSAPP`).
- A share image per locale, screenshots from staging.
