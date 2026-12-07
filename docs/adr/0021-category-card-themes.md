# ADR 0021: Card themes by business category

- Status: accepted
- Date: 2026-12-07
- Context: after the ADR 0020 redesign, the owner asked for nine themes per business type (barbers, coffee
  shops and the other categories). Every business may pick any theme, with its own category's themes
  listed first. Design: [spec](../superpowers/specs/2026-12-07-category-card-themes-design.md); plan:
  [plan](../superpowers/plans/2026-12-07-category-card-themes.md).

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Model | A theme is data: `id, category, layout, motif, stamp, name, tagline` plus the three colours. `@lp/contracts` (`CARD_THEMES`) and `@lp/ui` (`CARD_THEME_SPECS`) each hold the list, and a sync test keeps them identical | The card bundle must not pull in zod; specs as data mean a new theme adds no code path |
| 2 | Layout kit | 15 layouts own the card structure (frame, surface, header art, divider, QR dock, member code). The 9 from ADR 0020 are joined by `ticket`, `label`, `enamel`, `stencil`, `sticker` and `hang-tag` | Shared structure keeps the code bounded; per-trade art carries the identity |
| 3 | Motif packs | One module per category in `packages/ui/src/card-themes/motifs/` (barbershop, coffee, salon, nails, spa, massage, carwash, fitness). A motif fills fixed slots: `header` replaces the layout's header art, `band` replaces the divider, `surface` draws over the texture. Trade stamp glyphs (scissors, cup, polish drop, tyre, dumbbell, …) are drawn inside a round token | Slots keep motifs from breaking layout rules (QR, code, stamps stay where the layout puts them) |
| 4 | Catalogue | 81 themes: 9 General (ADR 0020, ids unchanged) + 9 for each of barbershop, coffee_shop, hair_beauty_salon, nail_studio, spa_wellness, massage_center, car_wash_detailing, fitness_studio. Category `other` sees General first | Owner's request: nine per category |
| 5 | Picker | Settings groups themes by category with chips; the business's own category comes first, then General, then the rest. The current theme is marked. Thumbnails resolve by theme id, because several themes share a palette | Any business may pick any theme (owner's call) |
| 6 | Coffee category | Migration `0019_coffee_shop_category.sql` adds `coffee_shop` with five services and a stamp-card template (9 stamps, free espresso, 60-day expiry, 30-minute cooldown); category icon and public-site copy in fr/ar/en | Owner chose to add the category |
| 7 | Names | Display names and taglines avoid trade words ("Spiral Pole", not "Barber Pole"; no spa/massage/gym/lavage/حلاق/غسيل); ids use neutral prefixes (`hammam-`, `relax-`, `auto-`, `train-`) where the trade word is banned | The dashboard forbidden-terms test (§28 P7) applies to every string |
| 8 | Readability | Every preset meets 4.5:1 for foreground and label against the base; palettes from the spec were darkened where they failed (spa dome, tile, olive, copper; sandalwood) | Contrast rule binds over the spec's hexes |
| 9 | RTL | Stencil cut is disabled under `dir=rtl` / `:lang(ar)` (it struck through joined Arabic letters); directional art mirrors with `rtl:-scale-x-100`; hang-tag corner and eyelet mirror | Arabic cards must stay legible |
| 10 | Bundle | Packs are bundled statically. Card initial JS: 77.24 KB gzip (main 19.66 + components 57.58), up from ≈ 62 KB; budget 90 KB (ADR 0010). Each pack cost 1.4–2.9 KB | Under budget, so no lazy `import()` per pack |
| 11 | Tests | `packages/ui/test/card-themes.test.ts` renders every theme and thumbnail and checks the contracts/ui sync; `packages/contracts/test/tenant.test.ts` checks 4.5:1 contrast, nine themes per category, no colour swaps within a category, unique ids and the picker ordering; `apps/api/test/db/coffee-category.test.ts` checks the migration | Visual work guarded by behaviour tests |

Calls made during the build (rulings): comb teeth and cup-sleeve ribs drawn as divider bands; ticket
notches via a `detached` layout flag; a motif header redraws any layout art it still needs (deco inner
frame); Checker Floor and Nail Chart use an empty header; Menu Board and Chalk Bucket use tally stamps;
Plate Frame is a chrome rim with four screws, never a real plate format; Blush Terrazzo and Rubber Floor
keep their chips to the inline-end 45 % of the header.

Wallet passes (Apple/Google) still carry only the three colours.
