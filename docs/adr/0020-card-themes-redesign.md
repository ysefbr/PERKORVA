# ADR 0020: Loyalty-card themes redesigned around counter objects

- Status: accepted
- Date: 2026-12-07
- Context: the owner found that the nine card themes "all look the same" and asked for new designs.
  Seven of the nine shared one recipe (dark base, one bright accent, a faint pattern, the same
  header/divider/QR/stamps layout), so only the colours told them apart.

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Concept | Each theme copies a physical object from a shop counter and takes its **structure** from it, not just its colours: Kraft Punch (punched hole, inked stamps), Zellige (cobalt tile band, 8-point stars), Awning (striped scalloped canopy over a cream body), Chalkboard (wooden frame, chalk type, tally marks), Bauhaus (flat shapes, circle/square/triangle stamps), Riso Print (two-ink halftone overprint), Receipt (centred, torn zigzag edges, ✕ boxes, dotted leader), Deco Arch (arch-topped card, sunburst, fan stamps), Terrazzo (stone chips, pebble stamps) | Themes must be told apart at a glance and suit local shops (barbers, cafés, salons). Zellige nods to Tunisian ceramics |
| 2 | Variation axes | Per theme: card shape (mask, arch, zigzag, frame), whole-card surface texture, header artwork, divider, body (base colour or a light "paper" stub), title type, QR frame, member-code style (pill, rubber stamp, dotted leader, rule, block) and stamp geometry | Colour-only variation is what made the old set look alike |
| 3 | Ids and default | New ids `kraft-punch`, `zellige`, `awning`, `chalkboard`, `bauhaus`, `riso`, `receipt`, `deco-arch`, `terrazzo`; default `receipt` (was `arctic-minimal`) | The old names described the old visuals |
| 4 | Saved legacy ids | `LEGACY_CARD_THEME_IDS` / `canonicalCardThemeId` (contracts) and the same map in `@lp/ui` resolve old ids to the nearest new theme (`arctic-minimal` → `receipt`, `midnight-gold` → `deco-arch`, …). The business's saved colours are kept; Settings opens on the mapped theme and saves the new id | No data migration; wallet passes keep using the stored colours until the business picks again |
| 5 | Readability | `cardBodyColors()` picks body text and accent that reach 4.5:1 on the body background, falling back to black/white, for every preset **and** any custom hexes (unit-tested); fixed paper stubs (white, cream) draw their accent from the business colours | Paper bodies would otherwise put a pale accent on cream |
| 6 | Fonts and bundle | System stacks only (`font-serif`, `font-mono`, `.lp-font-chalk` with a sans fallback in RTL); textures are inline SVG/CSS (feTurbulence grain, patterns). Card initial JS stays ≈ 62 KB gzip (budget 90 KB, ADR 0010) | No web-font requests on the card |
| 7 | Tests | `packages/ui/test/card-themes.test.ts` renders every theme (and its picker thumbnail) to static markup, checks legacy-id mapping, tally grouping and body contrast; `@lp/ui` gains `react-dom` as a dev dependency for this | Visual work still guarded by behaviour tests |

Wallet passes (Apple/Google) carry only the three colours, so they show none of the structure above.
