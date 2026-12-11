# ADR 0025 — Landing page redesign (3D and motion) with the UI/UX review fixes

- Status: accepted
- Date: 2026-12-11
- Context: the owner asked for a premium 3D and motion redesign of the public website's Home page, keeping
  the business logic, routes and integrations, with no invented claims. They approved: approach A (keep the
  architecture, no new dependency), folding in the pending UI/UX review fixes (2026-12-09 spec and plan, now
  superseded), scope = Home plus the shared header, footer and design tokens, and a light page with dark "How
  it works" and final-CTA chapters. Spec: `docs/superpowers/specs/2026-12-11-landing-redesign-design.md`.
  Plan: `docs/superpowers/plans/2026-12-11-landing-redesign.md`. Supersedes ADR 0019 R4 (story cycling) and
  R7 (system theme default).

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Approach | Same stack: React templates pre-rendered at build time, one islands script, three.js loaded lazily for the hero. No new dependency; every Home section is its own file under `src/pages/home/` | The site already meets its budgets (Home JS ≤ 50 KB gzip, Lighthouse); a framework change would put them at risk for no visible gain |
| 2 | Night chapters | `.night` sections (night background, chalk text, ember accents in both themes) for "How it works" and the final CTA, joined to the light page by decorative gradient strips that are flat in dark theme | Contrast and rhythm on a long light page without a dark-theme default |
| 3 | Before → after | Replaces the benefits strip: three struck-through "before" lines (clay) each paired with the benefit that replaces it, beside a worn paper card that the digital card wipes over as it scrolls in (`animation-timeline: view()`; the finished frame where unsupported or with reduced motion) | Sells the change, not a feature list |
| 4 | Owner section | "Behind the counter": a browser-frame dashboard drawing with four tiles and a week chart, labelled "Sample data" | The page sold the customer's card more than the owner's tool (review finding) |
| 5 | Recommended label | The middle of three or more plans is drawn as featured with "Recommended"; higher plans list their limits, then "Everything in {previous}", then only what they add | No popularity claim we cannot back; shorter cards |
| 6 | Quotes | A quotes section is built but renders nothing while `home.proof.items` is empty; quotes only from pilot businesses with written permission | No invented social proof |
| 7 | Footer | Navy ink in light theme (night-2 in dark), language links to the same page in each locale | Closes the page; the language switch is reachable on phones |
| 8 | Theme colour | Light unless the visitor chose dark; one `theme-color` meta (`#f5f5f5`), switched to `#14161b` by the islands when dark. Supersedes ADR 0019 R7 | One brand look by default; browser chrome follows the choice |
| 9 | Story | Steps are stacked at every width (no carousel); the step crossing the middle of the viewport picks the phone screen and fills a progress rail; nothing advances on its own. Supersedes the "cycles on small screens" part of ADR 0019 R4 | Auto-advancing content moved while people read it |
| 10 | Phones | Language links in the menu drawer; a sign-up bar appears once the hero buttons scroll away and hides over the final CTA and the footer; business types become wrapping chips; earning tickets stack; the plan carousel opens on the featured plan | Review findings on 390 px screens |
| 11 | Interactions | Marquee pause button (outside the decorative band); colour swatches as a radiogroup re-tinting the front card; a business-type preview card on desktop; tilt (≤ 6°), magnetic CTAs and a spotlight on plan cards for fine pointers with motion allowed only. Pure helpers in `src/client/motion.ts`, unit-tested; the islands write CSS custom properties only | Motion that responds to the visitor, never required to read the page |
| 12 | 3D hero | Clearcoat card lit by a key light that follows the pointer; tilt within ±8° (touch: idle float); one InstancedMesh (150 dots) for a ring around each new stamp and the burst at 8/8; the camera pulls back as the hero scrolls away; pixel ratio ≤ 1.75 (1.25 and no shadows below 900 px), cut by a quarter once if frames average over 20 ms. Lazy chunk 145.7 KB gzip (budget 165 KB) | More depth and feedback within the same loading rules (ADR 0019 R3/S5) |
| 13 | Copy | Outcome headline ("Bring your regulars back more often"), a talk-first link (WhatsApp when `SITE_WHATSAPP` is set, else the contact page), plural-correct card counters (`Intl.PluralRules`) | Review findings; Arabic plural forms |

## Dropped

| Item | Reason |
| --- | --- |
| Changing the price format | The site formats TND exactly like the dashboard (3 decimals); a different format on the site would disagree with invoices |
| Keyboard access to decorative clicks (fan cards, 3D card taps) | They repeat what the page already says in text; the swatches, story dots and every link remain keyboard operable |

## Verification (2026-12-11)

Site unit 25 + build checks 18 pass on a production build; lint and typecheck clean; Home JS 4.4 KB gzip for the
islands. Browser checks at 1440×900, 768/820 and 390×844 in en and ar, light and dark, JS off and reduced motion:
no horizontal overflow, no console error. Lighthouse mobile: accessibility, best practices and SEO 100 on Home,
Pricing, a category page and Arabic Home; performance in the "Performance" line of `docs/phase-15-status.md`.
