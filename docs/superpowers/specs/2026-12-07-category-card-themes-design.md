# Category card themes: design

Date: 2026-12-07. Status: draft for owner approval. Builds on ADR 0020 (the nine "counter object" themes).

## Intent

The owner wants each kind of business to get card themes that look made for its trade: nine for
barbershops, nine for coffee shops, nine for each other business type. Any business may still pick
any theme. A barber should open Settings and see barber themes first, but a barber who loves a
coffee-shop theme can take it.

Success: a customer looking at a card can tell the trade before reading the name, the nine themes
in one category look clearly different from each other, and the card app stays fast.

## Decisions taken with the owner

| Topic | Decision |
| --- | --- |
| Coffee shops | Add a `coffee_shop` business category (it does not exist today) |
| How themes are built | A shared kit of card **layouts** dressed with category **motifs** (trade artwork, stamp glyphs, palettes), not 72 one-off designs |
| The nine themes from ADR 0020 | Kept as the **General** set: the themes of `other`, available to all, and the first layouts of the kit |
| Who can pick what | Every business can pick any theme; its own category is listed first |

## Goals, non-goals, anti-goals

- Goals: 9 categories × 9 themes (8 trade sets + General) = 81 themes; own-category-first picker;
  coffee-shop category end to end (data, dashboard, card, public site); stored theme ids keep working.
- Non-goals: wallet passes showing the artwork (they keep using the three colours); per-business
  custom artwork; web fonts.
- Anti-goals (failure even if it works): themes within a category that differ only in colour (the
  original complaint); trade clichés applied as clip-art stickers; a card bundle over budget; text
  under 4.5:1 contrast; a picker that dumps 81 tiles on one screen.

## Constraints

- Card app initial JS ≤ 90 KB gzip (ADR 0010); today ≈ 62 KB.
- Categories are data: admins can add categories later (A-15). Themes are keyed by the seeded
  category codes; an unknown code sees General first.
- `themeId` is a free string ≤ 40 characters in `BrandingColorsSchema`; the API stores it as is.
- `@lp/ui` must not import `@lp/contracts` (keeps zod out of the card bundle), so theme specs exist
  twice; a test must keep both lists identical.
- RTL (Arabic) and dark dashboard must work. Motifs never carry text, so they need no translation.

## Approaches considered

1. **Shared kit + trade motifs (chosen).** About 15 layouts × per-category motif packs. Trade
   identity comes from artwork, stamp glyph and palette; structure variety comes from the layouts.
   Manageable code, predictable bundle cost.
2. 72 fully bespoke designs. Most distinctive, several times the work, and the bundle grows past
   budget unless every theme is lazy-loaded. Rejected by the owner.
3. Fewer per category (4–5). Rejected: the owner asked for nine.

## Design

### Model

A theme is a combination, defined as data:

```
ThemeSpec {
  id            'barber-pole'            // ≤ 40 chars, unique
  category      'barbershop' | … | 'general'
  name, tagline English defaults; translated in the dashboard locales
  layout        LayoutId                 // card structure (frame, divider, QR frame, member code, surface)
  motif         MotifId                  // trade artwork for header/divider, from the category's pack
  stamp         StampGlyph               // progress mark
  primaryColor, foregroundColor, labelColor   // validated ≥ 4.5:1 like today
}
```

`CARD_THEMES` (contracts) and `CARD_THEME_SPECS` (ui) gain `category`, `layout` and `motif`.
`stampShape` becomes `stamp` (glyph); the existing nine keep their values. A helper
`themesForCategory(code)` returns the category's nine, then General, then the rest in category
order; it is shared by the picker and tested.

### Layout kit (15)

The nine from ADR 0020 become layouts: `kraft`, `tile-band`, `awning`, `chalkboard`, `bauhaus`,
`riso`, `receipt`, `deco-arch`, `terrazzo`. Six new ones:

| Layout | Object | Structure |
| --- | --- | --- |
| `ticket` | Appointment / service ticket | Horizontal stub with two side notches and a perforated tear line; member code sits on the stub |
| `hang-tag` | Price or garment tag | Tag with a clipped top corner pair and an eyelet with a short string; content in a narrow column |
| `label` | Apothecary / roast-bag label | Oval cartouche around the name, double rule frame, centred |
| `enamel` | Enamel shop sign | Thick rounded rim in the accent, four rivets, solid field, bold sign lettering |
| `stencil` | Crate / plate stencil | Stencilled title with bridged letters (via a mask), hazard or slat band divider |
| `sticker` | Die-cut sticker | Very round silhouette with a white die-cut border and a peeled corner |

Each layout owns: frame shape, surface texture, divider, QR frame, member-code style, title type,
alignment, whether the body is a paper stub, and where the motif sits. Motif art is drawn from the
theme's three colours, so custom hexes keep working, as today.

### Motif packs and themes per category

Palettes are listed as families; each theme takes `primary / foreground / label` from its family,
then the contract test enforces contrast. Stamp glyphs are new SVGs, one or two per trade.

**Barbershop**: pole red `#B3261E`, pole navy `#1B2A4A`, white `#FFFFFF`, brass `#C9A54C`,
oxblood leather `#4A1C1C`, chrome `#D9DCE0`. Motifs: spiral pole stripe, comb-tooth edge, straight
razor, shaving brush, checker floor, hot-towel steam. Stamps: open scissors, razor, pole capsule.

| Theme | Layout | Look |
| --- | --- | --- |
| Barber Pole | enamel | White field, spiral red/navy pole as divider, pole-capsule stamps |
| Checker Floor | tile-band | Black/white checker band, navy body, scissors stamps |
| Straight Razor | deco-arch | Oxblood, brass razor inside the arch, razor stamps |
| Comb Edge | receipt | Comb teeth replace the torn edge, scissors in boxes |
| Hot Towel | ticket | White stub, rolled-towel steam lines, round towel stamps |
| Leather Chair | kraft | Oxblood leather grain, stitched border, brass stud stamps |
| Sign Painter | label | Navy with gold-leaf cartouche like window lettering |
| Shaving Brush | sticker | Chrome sticker, brush silhouette, foam-dot stamps |
| Clipper Guard | stencil | Charcoal steel, numbered guard-comb band, scissors stamps |

**Coffee shop** (new): espresso `#2B1A12`, crema `#E8C9A0`, kraft sleeve `#B88A5A`, Sidi Bou Saïd
blue `#1F4E8C`, mint `#2E7D5B`, white ceramic `#FFFFFF`. Motifs: cup rings, bean field, latte heart,
steam curl, corrugated sleeve, cezve/dallah. Stamps: cup, bean, heart.

| Theme | Layout | Look |
| --- | --- | --- |
| Cup Sleeve | kraft | Corrugated sleeve ribs across the header, bean stamps |
| Ring Stain | receipt | Coffee rings printed over the till roll, cup boxes |
| Bean Sack | stencil | Jute weave, stencilled name, bean stamps |
| Latte Art | sticker | Crema sticker, heart rosetta, heart stamps |
| Menu Board | chalkboard | Chalk cup doodles, cups drawn as tallies |
| Café Terrace | awning | Mint/white awning, cup stamps |
| Sidi Bou Saïd | tile-band | Blue/white tile band and blue door arch, cup stamps |
| Espresso Bar | deco-arch | Espresso and brass, cezve in the arch |
| Roast Label | label | Bag label with roast-level dots, bean stamps |

**Hair & beauty salon**: plum `#4B1D3F`, rose `#B83A64`, blush `#F6D6DC`, champagne `#E9D8B8`,
mirror silver `#C9CDD3`. Motifs: vanity-mirror bulbs, ribbon curl, hair-dryer, comb, sparkle.
Stamps: curl, sparkle, mirror.

| Theme | Layout | Look |
| --- | --- | --- |
| Vanity Mirror | deco-arch | Arch ringed with bulbs, plum body |
| Ribbon Curl | riso | Two-ink curl ribbons, curl stamps |
| Appointment | ticket | Blush ticket stub, sparkle stamps |
| Blush Terrazzo | terrazzo | Rose and champagne chips |
| Hair Ribbon | hang-tag | Tag tied with a ribbon, curl stamps |
| Perfume Label | label | Champagne cartouche, mirror stamps |
| Powder Compact | sticker | Round compact sticker with puff texture |
| Blowout | awning | Plum/blush stripes, dryer-air lines |
| Salon Sign | enamel | Rose rim, white field, comb motif |

**Nail studio**: polish red `#C8102E`, nude `#E7C1A6`, lilac `#8E6CC4`, chrome `#C0C4CA`,
black `#000000`. Motifs: polish drops, swatch wheel, nail tips, glitter, bottle cap. Stamps: polish
drop, nail tip, swatch dot.

| Theme | Layout | Look |
| --- | --- | --- |
| Swatch Wheel | bauhaus | Half swatch wheel as header shape, swatch-dot stamps |
| Polish Bottle | label | Bottle-label cartouche, drop stamps |
| French Tip | receipt | White tips along the top edge, nail-tip boxes |
| Glitter Top Coat | riso | Halftone glitter, sparkle-drop stamps |
| Chrome Powder | enamel | Chrome rim, mirror sheen, tip stamps |
| Nail Chart | tile-band | Band of tip swatches, nude body |
| Gel Lamp | deco-arch | Lilac arch with lamp rays |
| Press-On | sticker | Die-cut tip sticker set |
| Lilac Lacquer | terrazzo | Lilac and nude chips, drop stamps |

**Spa & wellness** (hammam): hammam teal `#2C6E73`, stone `#D8D2C6`, copper `#B0683A`, olive soap
`#6B7A3A`, steam white `#F7F7F4`, eucalyptus `#5E8C7A`. Motifs: dome with star skylights, river
stones, copper tassa, savon beldi block, eucalyptus sprig, steam. Stamps: stone, leaf, droplet.

| Theme | Layout | Look |
| --- | --- | --- |
| Hammam Dome | deco-arch | Dome pierced with star skylights |
| Copper Tassa | enamel | Hammered copper rim and bowl |
| Savon Beldi | kraft | Olive soap texture, leaf stamps |
| River Stones | terrazzo | Large smooth stones, stone stamps |
| Eucalyptus | hang-tag | Sprig on a linen tag |
| Steam Room | riso | Misty two-ink steam |
| Bath Tile | tile-band | Teal hammam tile band |
| Folded Towel | ticket | Towel-fold stripes on the stub |
| Clay Mask | sticker | Ghassoul-clay sticker, droplet stamps |

**Massage center**: sandalwood `#8C5A3C`, amber oil `#D99A3A`, linen `#EFE7DA`, deep teal
`#1E4D4F`, basalt `#2E2E2C`. Motifs: hot-stone stack, oil drop, bamboo slats, pressure-point
circles, tide lines, lotus. Stamps: stone, drop, palm.

| Theme | Layout | Look |
| --- | --- | --- |
| Hot Stones | bauhaus | Stacked basalt stones as header shapes |
| Argan Oil | label | Amber bottle label, drop stamps |
| Bamboo Mat | stencil | Bamboo slat band |
| Pressure Points | riso | Concentric pressure circles |
| Linen Towel | ticket | Linen stub, palm stamps |
| Sandalwood | kraft | Wood grain, stone stamps |
| Lotus Pool | deco-arch | Lotus in a teal arch |
| Calm Tide | awning | Scallops become waves |
| Body Map | receipt | Dotted meridian lines, drop boxes |

**Car wash & detailing**: wash blue `#0E5DB8`, foam white `#FFFFFF`, hazard yellow `#F5C400`,
tyre black `#000000`, chrome `#C9CDD3`, wax red `#B42318`. Motifs: suds bubbles, tyre tread,
squeegee streak, hazard stripes, drips, plate frame. Stamps: bubble, droplet, tyre.

| Theme | Layout | Look |
| --- | --- | --- |
| Plate Frame | enamel | Number-plate frame with screws (no real plate format or country marks) |
| Tyre Tread | stencil | Tread band, tyre stamps |
| Foam Bubbles | sticker | Bubble cluster sticker |
| Squeegee | riso | Wet streak across two inks |
| Service Ticket | ticket | Wash-bay ticket, droplet stamps |
| Hazard Bay | bauhaus | Yellow/black hazard stripes |
| Chrome Badge | deco-arch | Chrome arch, wax shine rays |
| Wax & Shine | label | Wax-tin label, bubble stamps |
| Wash Tunnel | awning | Blue/white brushes as scallops |

**Fitness studio**: rubber black `#000000`, plate red `#D7261E`, plate blue `#1F4FB5`, chalk
`#F2F2EE`, turf green `#2F5E3A`. Motifs: bumper plates, dumbbell, rubber-floor flecks, lane lines,
gym tape, stopwatch. Stamps: plate, dumbbell, check.

| Theme | Layout | Look |
| --- | --- | --- |
| Bumper Plate | deco-arch | Plate rings in the arch |
| Rubber Floor | terrazzo | Black rubber with coloured flecks |
| Gym Tape | stencil | Taped name, tape band |
| Track Lanes | awning | Lane lines instead of stripes |
| Chalk Bucket | chalkboard | Chalk dust, tallies |
| Stopwatch | receipt | Split-time rows, check boxes |
| Kettlebell | sticker | Kettlebell sticker, plate stamps |
| Member Tag | hang-tag | Gym tag on a lanyard |
| Bench Press | bauhaus | Bar and plates as header shapes |

**General** (`other`, available to all): the nine ADR 0020 themes, unchanged ids.

### Review against the brief (frontend-design pass)

Revised from a first draft: barbers' "neon sign" (dark base + one glowing accent, the generic
default) became **Sign Painter** (gold-leaf lettering); coffee's cream-and-terracotta direction was
dropped for kraft sleeve, espresso and Sidi Bou Saïd blue; "spa" was grounded in the Tunisian hammam
(dome skylights, tassa, savon beldi, ghassoul) instead of generic lotus-and-candles; the car-wash
plate is a generic frame so it never imitates an official number plate.

### Theme picker (dashboard Settings)

- A row of category chips: own category first (pre-selected), then General, then the others.
  Arabic order follows the same logic in RTL.
- Under the chips, the selected category's nine thumbnails (same component as today, 3 columns).
- The currently saved theme shows a "Current" marker even when browsing another category's chips.
- The live preview (header / full card, 3/8 and 8/8 as today) stays.

### Card app bundle

Layouts and stamp glyphs ship in the main bundle. Motif packs are one module per category. Measure
after the first two packs: if the projected total keeps initial JS under 90 KB gzip, keep them
static; otherwise load the pack with `import()` once the card data names the theme, and render the
layout without its motif until the pack arrives (no layout shift: motifs are absolutely positioned).

### Coffee-shop category

- Migration `0019_coffee_shop_category.sql`: category row (fr "Café", ar "مقهى", en "Coffee shop";
  unit "café/cafés", "قهوة/قهوات", "coffee/coffees"), service templates (espresso, cappuccino,
  filter coffee, tea, pastry), one loyalty template (10th coffee free after 9), sort order between
  fitness and other. Follows `0006_seed_categories.sql` conventions.
- `category-icons.tsx`: `coffee` → lucide `Coffee`.
- Public site: `coffee_shop` copy in fr/ar/en in `content/categories.ts`, snapshot refreshed, so the
  category page is built (forbidden-terms test still applies).
- Wording rules for templates follow the existing seed (reward unlocks at a threshold).

### Legacy and storage

- ADR 0020 ids are unchanged (now `category: 'general'`); older legacy ids still map through
  `canonicalCardThemeId`.
- No database change for themes: `themeId` stays a string.

### Testing

- Contracts: 81 themes; ids unique and ≤ 40 chars; every seeded category code has exactly nine;
  all pass 4.5:1; `themesForCategory` order; legacy mapping.
- UI: ui and contracts lists identical (ids, category, layout, motif, colours: a test that imports
  both, run from the web app or a root test); every theme renders card and thumbnail; body contrast
  for presets and custom colours; motif packs never emit text.
- Web: picker shows own category first (if a web test runner is added; otherwise covered by the
  shared `themesForCategory` test).
- API DB tests: the coffee category seeds, onboarding with `coffee_shop` works.
- Visual: screenshot sheet per category in LTR and RTL, light and dark dashboard, reviewed before
  each category is marked done.

## Calls I made (check these)

- Exact theme names, palettes and motif choices above (the owner chose the approach, not each theme).
- Coffee unit label "coffee" and its templates and reward.
- Picker as category chips rather than one long scroll.
- Lazy-loading motif packs only if the budget requires it.
- Build order: kit and model first, then one category end to end (barbershop) for review, then the
  remaining seven.

## Left to the builder

Exact SVG artwork, hex values inside each palette family (within the contrast rule), stamp glyph
drawings, chip styling, and the ADR (0021) and status-doc entries.
