/**
 * Loyalty-card themes (ADR 0020, ADR 0021). Each theme copies the structure of a physical object found at a
 * shop counter (a kraft punch card, a till receipt, a chalkboard…), so themes differ in layout,
 * edges, stamps and type, not only in colour. Every visual derives from the three branding colours,
 * so a business that tweaks its hexes keeps the theme's structure.
 */

/** Theme ids are data (see CARD_THEME_SPECS); legacy ids resolve through LEGACY_THEME_IDS. */
export type CardThemeId = string;

/** Theme groups: the seeded business categories plus `general` (shown to every business). */
export type ThemeCategory =
  | 'general'
  | 'barbershop'
  | 'hair_beauty_salon'
  | 'nail_studio'
  | 'spa_wellness'
  | 'massage_center'
  | 'car_wash_detailing'
  | 'fitness_studio'
  | 'coffee_shop';

/** Card structures implemented in layouts.tsx; grows as the kit grows (ADR 0021). */
export type LayoutId =
  | 'kraft'
  | 'tile-band'
  | 'awning'
  | 'chalkboard'
  | 'bauhaus'
  | 'riso'
  | 'receipt'
  | 'deco-arch'
  | 'terrazzo'
  | 'ticket'
  | 'label'
  | 'enamel'
  | 'stencil'
  | 'sticker'
  | 'hang-tag';

/** Key into MOTIFS (motifs/index.ts); `none` = the layout's own artwork. */
export type MotifId = string;

export type StampShape =
  | 'ink'
  | 'star'
  | 'rosette'
  | 'tally'
  | 'geometric'
  | 'halftone'
  | 'box'
  | 'fan'
  | 'pebble'
  // Trade glyphs (ADR 0021)
  | 'scissors'
  | 'razor'
  | 'pole'
  | 'towel'
  | 'stud'
  | 'foam'
  | 'cup'
  | 'bean'
  | 'heart'
  | 'curl'
  | 'sparkle'
  | 'mirror'
  | 'polish-drop'
  | 'nail-tip'
  | 'swatch'
  | 'stone'
  | 'leaf'
  | 'droplet'
  | 'palm'
  | 'bubble'
  | 'tyre'
  | 'plate'
  | 'dumbbell'
  | 'check';

export interface CardThemePreset {
  id: CardThemeId;
  category: ThemeCategory;
  layout: LayoutId;
  motif: MotifId;
  name: string;
  tagline: string;
  stampShape: StampShape;
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
}

/**
 * Local copy of CARD_THEMES so `@lp/ui` and `apps/card` never pull `@lp/contracts` / `zod` into the card bundle.
 * test/card-themes.test.ts keeps both lists identical.
 */
export const CARD_THEME_SPECS: readonly CardThemePreset[] = [
  { id: 'kraft-punch', category: 'general', layout: 'kraft', motif: 'none', name: 'Kraft Punch', tagline: 'Brown paper and inked stamps', stampShape: 'ink', primaryColor: '#C8A578', foregroundColor: '#2B1B0E', labelColor: '#6E1A10' },
  { id: 'zellige', category: 'general', layout: 'tile-band', motif: 'none', name: 'Zellige', tagline: 'Cobalt tiles and star stamps', stampShape: 'star', primaryColor: '#173A8A', foregroundColor: '#FFFFFF', labelColor: '#F6C453' },
  { id: 'awning', category: 'general', layout: 'awning', motif: 'none', name: 'Awning', tagline: 'Striped shopfront canopy', stampShape: 'rosette', primaryColor: '#B4232C', foregroundColor: '#FFFFFF', labelColor: '#FFE3A3' },
  { id: 'chalkboard', category: 'general', layout: 'chalkboard', motif: 'none', name: 'Chalkboard', tagline: 'Chalk lettering and tally marks', stampShape: 'tally', primaryColor: '#243230', foregroundColor: '#ECEAE2', labelColor: '#F3D774' },
  { id: 'bauhaus', category: 'general', layout: 'bauhaus', motif: 'none', name: 'Bauhaus', tagline: 'Bold shapes in primary colours', stampShape: 'geometric', primaryColor: '#F2C230', foregroundColor: '#000000', labelColor: '#1C3AA9' },
  { id: 'riso', category: 'general', layout: 'riso', motif: 'none', name: 'Riso Print', tagline: 'Two-ink overprint and halftone dots', stampShape: 'halftone', primaryColor: '#F5F1EC', foregroundColor: '#1E2F8C', labelColor: '#C2185B' },
  { id: 'receipt', category: 'general', layout: 'receipt', motif: 'none', name: 'Receipt', tagline: 'Till roll with torn edges', stampShape: 'box', primaryColor: '#FFFFFF', foregroundColor: '#232326', labelColor: '#B42318' },
  { id: 'deco-arch', category: 'general', layout: 'deco-arch', motif: 'none', name: 'Deco Arch', tagline: 'Brass sunburst under an arch', stampShape: 'fan', primaryColor: '#0F1B2D', foregroundColor: '#F1E7CF', labelColor: '#D2A64A' },
  { id: 'terrazzo', category: 'general', layout: 'terrazzo', motif: 'none', name: 'Terrazzo', tagline: 'Speckled stone and pebble stamps', stampShape: 'pebble', primaryColor: '#E6E2DC', foregroundColor: '#2A2724', labelColor: '#2F6656' },
  { id: 'barber-pole', category: 'barbershop', layout: 'enamel', motif: 'barber-pole', name: 'Spiral Pole', tagline: 'Spiral pole on an enamel sign', stampShape: 'pole', primaryColor: '#FFFFFF', foregroundColor: '#1B2A4A', labelColor: '#B3261E' },
  { id: 'barber-checker', category: 'barbershop', layout: 'tile-band', motif: 'checker-floor', name: 'Checker Floor', tagline: 'Black-and-white shop floor', stampShape: 'scissors', primaryColor: '#1B2A4A', foregroundColor: '#FFFFFF', labelColor: '#C9A54C' },
  { id: 'barber-razor', category: 'barbershop', layout: 'deco-arch', motif: 'straight-razor', name: 'Straight Razor', tagline: 'Brass razor under an arch', stampShape: 'razor', primaryColor: '#4A1C1C', foregroundColor: '#F5EBDD', labelColor: '#C9A54C' },
  { id: 'barber-comb', category: 'barbershop', layout: 'receipt', motif: 'comb-edge', name: 'Comb Edge', tagline: 'Till roll with comb teeth', stampShape: 'scissors', primaryColor: '#FFFFFF', foregroundColor: '#000000', labelColor: '#1B2A4A' },
  { id: 'barber-towel', category: 'barbershop', layout: 'ticket', motif: 'hot-towel', name: 'Hot Towel', tagline: 'Steaming towel on a ticket', stampShape: 'towel', primaryColor: '#EEF3F6', foregroundColor: '#1B2A4A', labelColor: '#B3261E' },
  { id: 'barber-leather', category: 'barbershop', layout: 'kraft', motif: 'leather-chair', name: 'Leather Chair', tagline: 'Stitched leather and brass studs', stampShape: 'stud', primaryColor: '#5A2A1E', foregroundColor: '#F7EBDD', labelColor: '#E0B25A' },
  { id: 'barber-sign', category: 'barbershop', layout: 'label', motif: 'gold-leaf', name: 'Sign Painter', tagline: 'Gold-leaf window lettering', stampShape: 'scissors', primaryColor: '#1B2A4A', foregroundColor: '#F5EBDD', labelColor: '#D4AF37' },
  { id: 'barber-brush', category: 'barbershop', layout: 'sticker', motif: 'shaving-brush', name: 'Shaving Brush', tagline: 'Chrome sticker and foam', stampShape: 'foam', primaryColor: '#D9DCE0', foregroundColor: '#1B2A4A', labelColor: '#8E1B14' },
  { id: 'barber-clipper', category: 'barbershop', layout: 'stencil', motif: 'clipper-guard', name: 'Clipper Guard', tagline: 'Steel plate and guard comb', stampShape: 'razor', primaryColor: '#2B2F36', foregroundColor: '#F2F2F2', labelColor: '#F2B33D' },
  { id: 'coffee-sleeve', category: 'coffee_shop', layout: 'kraft', motif: 'cup-sleeve', name: 'Cup Sleeve', tagline: 'Corrugated sleeve and beans', stampShape: 'bean', primaryColor: '#B88A5A', foregroundColor: '#2B1A12', labelColor: '#4A1C1C' },
  { id: 'coffee-ring', category: 'coffee_shop', layout: 'receipt', motif: 'ring-stain', name: 'Ring Stain', tagline: 'Coffee rings on a till roll', stampShape: 'cup', primaryColor: '#FFFFFF', foregroundColor: '#2B1A12', labelColor: '#8A4B22' },
  { id: 'coffee-sack', category: 'coffee_shop', layout: 'stencil', motif: 'jute-sack', name: 'Bean Sack', tagline: 'Jute weave and a stencilled name', stampShape: 'bean', primaryColor: '#5C4128', foregroundColor: '#F3E6D0', labelColor: '#E8C9A0' },
  { id: 'coffee-latte', category: 'coffee_shop', layout: 'sticker', motif: 'latte-heart', name: 'Latte Art', tagline: 'Crema sticker and a rosetta heart', stampShape: 'heart', primaryColor: '#E8C9A0', foregroundColor: '#2B1A12', labelColor: '#7A3B1A' },
  { id: 'coffee-menu', category: 'coffee_shop', layout: 'chalkboard', motif: 'chalk-cups', name: 'Menu Board', tagline: 'Chalk cups and tally marks', stampShape: 'tally', primaryColor: '#22302A', foregroundColor: '#F4F1E8', labelColor: '#E8C9A0' },
  { id: 'coffee-terrace', category: 'coffee_shop', layout: 'awning', motif: 'cafe-terrace', name: 'Café Terrace', tagline: 'Mint awning over a bistro table', stampShape: 'cup', primaryColor: '#2E7D5B', foregroundColor: '#FFFFFF', labelColor: '#FFFFFF' },
  { id: 'coffee-sidi', category: 'coffee_shop', layout: 'tile-band', motif: 'blue-door', name: 'Sidi Bou Saïd', tagline: 'Blue door and white tiles', stampShape: 'cup', primaryColor: '#1F4E8C', foregroundColor: '#FFFFFF', labelColor: '#FFFFFF' },
  { id: 'coffee-espresso', category: 'coffee_shop', layout: 'deco-arch', motif: 'cezve', name: 'Espresso Bar', tagline: 'Brass cezve under an arch', stampShape: 'cup', primaryColor: '#2B1A12', foregroundColor: '#F3E6D0', labelColor: '#C9A54C' },
  { id: 'coffee-roast', category: 'coffee_shop', layout: 'label', motif: 'roast-dots', name: 'Roast Label', tagline: 'Bag label with roast-level dots', stampShape: 'bean', primaryColor: '#F3E6D0', foregroundColor: '#2B1A12', labelColor: '#7A3B1A' },
  { id: 'salon-vanity', category: 'hair_beauty_salon', layout: 'deco-arch', motif: 'vanity-bulbs', name: 'Vanity Mirror', tagline: 'An arch ringed with bulbs', stampShape: 'mirror', primaryColor: '#4A2040', foregroundColor: '#F8E8EE', labelColor: '#F2C6D6' },
  { id: 'salon-ribbon', category: 'hair_beauty_salon', layout: 'riso', motif: 'ribbon-curl', name: 'Ribbon Curl', tagline: 'Two-ink curls and ringlets', stampShape: 'curl', primaryColor: '#FBEFF3', foregroundColor: '#5B1F45', labelColor: '#B0306A' },
  { id: 'salon-appointment', category: 'hair_beauty_salon', layout: 'ticket', motif: 'appointment', name: 'Appointment', tagline: 'Blush ticket and sparkles', stampShape: 'sparkle', primaryColor: '#F7DDE2', foregroundColor: '#4A2040', labelColor: '#A3264F' },
  { id: 'salon-terrazzo', category: 'hair_beauty_salon', layout: 'terrazzo', motif: 'blush-chips', name: 'Blush Terrazzo', tagline: 'Rose and champagne chips', stampShape: 'pebble', primaryColor: '#F1E1DA', foregroundColor: '#3A2232', labelColor: '#9C3B5A' },
  { id: 'salon-tag', category: 'hair_beauty_salon', layout: 'hang-tag', motif: 'hair-ribbon', name: 'Hair Ribbon', tagline: 'A tag tied with a ribbon', stampShape: 'curl', primaryColor: '#FBF6F0', foregroundColor: '#3A2232', labelColor: '#B0306A' },
  { id: 'salon-perfume', category: 'hair_beauty_salon', layout: 'label', motif: 'perfume-bottle', name: 'Perfume Label', tagline: 'Champagne cartouche and bottles', stampShape: 'mirror', primaryColor: '#EFE3CF', foregroundColor: '#3A2A1E', labelColor: '#7A5A2A' },
  { id: 'salon-compact', category: 'hair_beauty_salon', layout: 'sticker', motif: 'powder-compact', name: 'Powder Compact', tagline: 'Compact sticker with puff texture', stampShape: 'sparkle', primaryColor: '#F3D3D8', foregroundColor: '#4A2040', labelColor: '#8E2A4F' },
  { id: 'salon-blowout', category: 'hair_beauty_salon', layout: 'awning', motif: 'blowout', name: 'Blowout', tagline: 'Plum stripes and warm air', stampShape: 'curl', primaryColor: '#6B2D5C', foregroundColor: '#F7DDE2', labelColor: '#FFFFFF' },
  { id: 'salon-sign', category: 'hair_beauty_salon', layout: 'enamel', motif: 'salon-comb', name: 'Salon Sign', tagline: 'Rose rim and a wide comb', stampShape: 'mirror', primaryColor: '#FFFFFF', foregroundColor: '#4A2040', labelColor: '#B0306A' },
  { id: 'nails-swatch', category: 'nail_studio', layout: 'bauhaus', motif: 'swatch-wheel', name: 'Swatch Wheel', tagline: 'A half wheel of shades', stampShape: 'swatch', primaryColor: '#F2E3DA', foregroundColor: '#1A1A1F', labelColor: '#B3261E' },
  { id: 'nails-polish', category: 'nail_studio', layout: 'label', motif: 'polish-drip', name: 'Polish Bottle', tagline: 'Bottle label and polish drips', stampShape: 'polish-drop', primaryColor: '#1A1A1F', foregroundColor: '#F5E9E2', labelColor: '#E8A0B4' },
  { id: 'nails-french', category: 'nail_studio', layout: 'receipt', motif: 'french-tip', name: 'French Tip', tagline: 'White tips on a till roll', stampShape: 'nail-tip', primaryColor: '#FFFFFF', foregroundColor: '#2A2226', labelColor: '#A3264F' },
  { id: 'nails-glitter', category: 'nail_studio', layout: 'riso', motif: 'glitter', name: 'Glitter Top Coat', tagline: 'Two-ink glitter specks', stampShape: 'sparkle', primaryColor: '#F4EEF8', foregroundColor: '#3B2A5C', labelColor: '#B0306A' },
  { id: 'nails-chrome', category: 'nail_studio', layout: 'enamel', motif: 'chrome-powder', name: 'Chrome Powder', tagline: 'Chrome rim and a mirror sheen', stampShape: 'nail-tip', primaryColor: '#E6E8EC', foregroundColor: '#23262B', labelColor: '#4A4F59' },
  { id: 'nails-chart', category: 'nail_studio', layout: 'tile-band', motif: 'nail-chart', name: 'Nail Chart', tagline: 'A row of graded tips', stampShape: 'swatch', primaryColor: '#E9CDBE', foregroundColor: '#3A2A26', labelColor: '#8E2A4F' },
  { id: 'nails-gel', category: 'nail_studio', layout: 'deco-arch', motif: 'gel-lamp', name: 'Gel Lamp', tagline: 'Lilac arch and lamp rays', stampShape: 'polish-drop', primaryColor: '#3B2A5C', foregroundColor: '#F1E9FA', labelColor: '#C8B6E2' },
  { id: 'nails-press', category: 'nail_studio', layout: 'sticker', motif: 'press-on', name: 'Press-On', tagline: 'A die-cut set of tips', stampShape: 'nail-tip', primaryColor: '#F9D6DE', foregroundColor: '#3A1F2C', labelColor: '#A3264F' },
  { id: 'nails-lacquer', category: 'nail_studio', layout: 'terrazzo', motif: 'lacquer-drops', name: 'Lilac Lacquer', tagline: 'Lilac and nude lacquer drops', stampShape: 'polish-drop', primaryColor: '#E8DFF2', foregroundColor: '#2E2340', labelColor: '#6B4C9A' },
  { id: 'hammam-dome', category: 'spa_wellness', layout: 'deco-arch', motif: 'hammam-dome', name: 'Hammam Dome', tagline: 'A dome pierced with star skylights', stampShape: 'droplet', primaryColor: '#1F4E52', foregroundColor: '#F7F7F4', labelColor: '#F2D9B8' },
  { id: 'hammam-tassa', category: 'spa_wellness', layout: 'enamel', motif: 'copper-tassa', name: 'Copper Tassa', tagline: 'Hammered copper rim and bowl', stampShape: 'droplet', primaryColor: '#F7F7F4', foregroundColor: '#2A2420', labelColor: '#8E4F28' },
  { id: 'hammam-savon', category: 'spa_wellness', layout: 'kraft', motif: 'savon-beldi', name: 'Savon Beldi', tagline: 'Olive soap and leaf stamps', stampShape: 'leaf', primaryColor: '#4F5A2A', foregroundColor: '#F7F5EA', labelColor: '#F2E3B0' },
  { id: 'hammam-stones', category: 'spa_wellness', layout: 'terrazzo', motif: 'river-stones', name: 'River Stones', tagline: 'Smooth stones, stacked', stampShape: 'stone', primaryColor: '#D8D2C6', foregroundColor: '#2A2724', labelColor: '#1F5559' },
  { id: 'hammam-eucalyptus', category: 'spa_wellness', layout: 'hang-tag', motif: 'eucalyptus', name: 'Eucalyptus', tagline: 'A sprig on a linen tag', stampShape: 'leaf', primaryColor: '#F4F1E8', foregroundColor: '#24332D', labelColor: '#3F6B5B' },
  { id: 'hammam-steam', category: 'spa_wellness', layout: 'riso', motif: 'steam', name: 'Steam Room', tagline: 'Misty steam in two inks', stampShape: 'droplet', primaryColor: '#F7F7F4', foregroundColor: '#1F4E52', labelColor: '#8E4F28' },
  { id: 'hammam-tile', category: 'spa_wellness', layout: 'tile-band', motif: 'hammam-tile', name: 'Bath Tile', tagline: 'Teal tiles and arched niches', stampShape: 'stone', primaryColor: '#2C6E73', foregroundColor: '#FFFFFF', labelColor: '#FFF3E0' },
  { id: 'hammam-towel', category: 'spa_wellness', layout: 'ticket', motif: 'towel-stack', name: 'Folded Towel', tagline: 'Striped towels on a ticket', stampShape: 'leaf', primaryColor: '#EEF2EF', foregroundColor: '#24332D', labelColor: '#2C6E73' },
  { id: 'hammam-clay', category: 'spa_wellness', layout: 'sticker', motif: 'ghassoul', name: 'Clay Mask', tagline: 'Ghassoul clay sticker', stampShape: 'droplet', primaryColor: '#C9A38A', foregroundColor: '#2E1E16', labelColor: '#5A2E1E' },
  { id: 'relax-stones', category: 'massage_center', layout: 'bauhaus', motif: 'hot-stones', name: 'Hot Stones', tagline: 'Stacked basalt, one glowing', stampShape: 'stone', primaryColor: '#EFE7DA', foregroundColor: '#2E2E2C', labelColor: '#8C4A1C' },
  { id: 'relax-argan', category: 'massage_center', layout: 'label', motif: 'argan-oil', name: 'Argan Oil', tagline: 'Amber bottle label and a drop', stampShape: 'droplet', primaryColor: '#3A2414', foregroundColor: '#F6E7CF', labelColor: '#D99A3A' },
  { id: 'relax-bamboo', category: 'massage_center', layout: 'stencil', motif: 'bamboo', name: 'Bamboo Mat', tagline: 'Bamboo slats on deep teal', stampShape: 'palm', primaryColor: '#1E4D4F', foregroundColor: '#EFE7DA', labelColor: '#D9C27A' },
  { id: 'relax-points', category: 'massage_center', layout: 'riso', motif: 'pressure-points', name: 'Pressure Points', tagline: 'Concentric circles in two inks', stampShape: 'stone', primaryColor: '#EFE7DA', foregroundColor: '#1E4D4F', labelColor: '#8E4522' },
  { id: 'relax-linen', category: 'massage_center', layout: 'ticket', motif: 'linen', name: 'Linen Towel', tagline: 'A linen stub and palm stamps', stampShape: 'palm', primaryColor: '#EFE7DA', foregroundColor: '#3A2A1E', labelColor: '#8C5A3C' },
  { id: 'relax-sandalwood', category: 'massage_center', layout: 'kraft', motif: 'sandalwood', name: 'Sandalwood', tagline: 'Warm wood grain', stampShape: 'stone', primaryColor: '#6E4428', foregroundColor: '#FBF1E4', labelColor: '#F2C27A' },
  { id: 'relax-lotus', category: 'massage_center', layout: 'deco-arch', motif: 'lotus', name: 'Lotus Pool', tagline: 'A lotus in a teal arch', stampShape: 'droplet', primaryColor: '#1E4D4F', foregroundColor: '#EFE7DA', labelColor: '#E8B86A' },
  { id: 'relax-tide', category: 'massage_center', layout: 'awning', motif: 'calm-tide', name: 'Calm Tide', tagline: 'Scallops turned into waves', stampShape: 'droplet', primaryColor: '#1E4D4F', foregroundColor: '#EFE7DA', labelColor: '#FFFFFF' },
  { id: 'relax-meridian', category: 'massage_center', layout: 'receipt', motif: 'body-map', name: 'Body Map', tagline: 'Dotted meridians on a till roll', stampShape: 'palm', primaryColor: '#FFFFFF', foregroundColor: '#2E2E2C', labelColor: '#1E4D4F' },
  { id: 'auto-plate', category: 'car_wash_detailing', layout: 'enamel', motif: 'plate-frame', name: 'Plate Frame', tagline: 'A chrome frame with four screws', stampShape: 'tyre', primaryColor: '#FFFFFF', foregroundColor: '#0B1F3A', labelColor: '#0E5DB8' },
  { id: 'auto-tread', category: 'car_wash_detailing', layout: 'stencil', motif: 'tyre-tread', name: 'Tyre Tread', tagline: 'A tread band and tyre stamps', stampShape: 'tyre', primaryColor: '#1E1E1E', foregroundColor: '#F2F2F2', labelColor: '#F5C400' },
  { id: 'auto-foam', category: 'car_wash_detailing', layout: 'sticker', motif: 'foam-bubbles', name: 'Foam Bubbles', tagline: 'A sticker full of suds', stampShape: 'bubble', primaryColor: '#DCEBFA', foregroundColor: '#0B2F5C', labelColor: '#0E5DB8' },
  { id: 'auto-squeegee', category: 'car_wash_detailing', layout: 'riso', motif: 'squeegee', name: 'Squeegee', tagline: 'A wet streak in two inks', stampShape: 'droplet', primaryColor: '#F2F7FC', foregroundColor: '#0B2F5C', labelColor: '#B42318' },
  { id: 'auto-bay', category: 'car_wash_detailing', layout: 'ticket', motif: 'wash-bay', name: 'Service Ticket', tagline: 'A bay ticket under falling drops', stampShape: 'droplet', primaryColor: '#EAF2FB', foregroundColor: '#0B1F3A', labelColor: '#0E5DB8' },
  { id: 'auto-hazard', category: 'car_wash_detailing', layout: 'bauhaus', motif: 'hazard-bay', name: 'Hazard Bay', tagline: 'Yellow and black stripes', stampShape: 'tyre', primaryColor: '#F5C400', foregroundColor: '#000000', labelColor: '#1A1A1A' },
  { id: 'auto-chrome', category: 'car_wash_detailing', layout: 'deco-arch', motif: 'chrome-shine', name: 'Chrome Badge', tagline: 'A chrome arch and wax glints', stampShape: 'bubble', primaryColor: '#2B2F36', foregroundColor: '#F2F2F2', labelColor: '#C9CDD3' },
  { id: 'auto-wax', category: 'car_wash_detailing', layout: 'label', motif: 'wax-swirl', name: 'Wax & Shine', tagline: 'A wax-tin label and buffing swirls', stampShape: 'bubble', primaryColor: '#B42318', foregroundColor: '#FFFFFF', labelColor: '#FFE3A3' },
  { id: 'auto-tunnel', category: 'car_wash_detailing', layout: 'awning', motif: 'tunnel-brush', name: 'Wash Tunnel', tagline: 'Blue and white brushes', stampShape: 'droplet', primaryColor: '#0E5DB8', foregroundColor: '#FFFFFF', labelColor: '#FFFFFF' },
  { id: 'train-bumper', category: 'fitness_studio', layout: 'deco-arch', motif: 'bumper-plate', name: 'Bumper Plate', tagline: 'A red plate beside the arch', stampShape: 'plate', primaryColor: '#1C1C1C', foregroundColor: '#F2F2EE', labelColor: '#F26A5F' },
  { id: 'train-rubber', category: 'fitness_studio', layout: 'terrazzo', motif: 'rubber-floor', name: 'Rubber Floor', tagline: 'Black rubber and coloured flecks', stampShape: 'plate', primaryColor: '#1C1C1C', foregroundColor: '#F2F2EE', labelColor: '#6FB1FF' },
  { id: 'train-tape', category: 'fitness_studio', layout: 'stencil', motif: 'floor-tape', name: 'Floor Tape', tagline: 'A taped name on turf green', stampShape: 'check', primaryColor: '#2F5E3A', foregroundColor: '#F2F2EE', labelColor: '#F5C400' },
  { id: 'train-track', category: 'fitness_studio', layout: 'awning', motif: 'track-lanes', name: 'Track Lanes', tagline: 'Lane lines instead of stripes', stampShape: 'check', primaryColor: '#B5321E', foregroundColor: '#FFFFFF', labelColor: '#FFFFFF' },
  { id: 'train-chalk', category: 'fitness_studio', layout: 'chalkboard', motif: 'chalk-bucket', name: 'Chalk Bucket', tagline: 'Chalk dust and tally marks', stampShape: 'tally', primaryColor: '#2A2A2A', foregroundColor: '#F2F2EE', labelColor: '#9EC8FF' },
  { id: 'train-stopwatch', category: 'fitness_studio', layout: 'receipt', motif: 'stopwatch', name: 'Stopwatch', tagline: 'Split times on a till roll', stampShape: 'check', primaryColor: '#FFFFFF', foregroundColor: '#111111', labelColor: '#C4211A' },
  { id: 'train-kettlebell', category: 'fitness_studio', layout: 'sticker', motif: 'kettlebell', name: 'Kettlebell', tagline: 'A kettlebell sticker', stampShape: 'dumbbell', primaryColor: '#F2F2EE', foregroundColor: '#111111', labelColor: '#1F4FB5' },
  { id: 'train-tag', category: 'fitness_studio', layout: 'hang-tag', motif: 'lanyard', name: 'Member Tag', tagline: 'A tag on a lanyard', stampShape: 'dumbbell', primaryColor: '#FFFFFF', foregroundColor: '#111111', labelColor: '#C4211A' },
  { id: 'train-bench', category: 'fitness_studio', layout: 'bauhaus', motif: 'barbell', name: 'Bench Press', tagline: 'Bar and plates as bold shapes', stampShape: 'plate', primaryColor: '#F2F2EE', foregroundColor: '#000000', labelColor: '#1F4FB5' },
];

/** Ids saved before the redesign → closest current theme (mirrors LEGACY_CARD_THEME_IDS in contracts). */
const LEGACY_THEME_IDS: Readonly<Record<string, CardThemeId>> = {
  'obsidian-cyan': 'chalkboard',
  'emerald-lounge': 'terrazzo',
  'midnight-gold': 'deco-arch',
  'espresso-leather': 'kraft-punch',
  'ocean-deep': 'zellige',
  'crimson-velvet': 'awning',
  'arctic-minimal': 'receipt',
  'graphite-copper': 'bauhaus',
  'forest-sage': 'terrazzo',
};

export const DEFAULT_CARD_THEME = CARD_THEME_SPECS.find((t) => t.id === 'receipt') ?? CARD_THEME_SPECS[0]!;

export interface CardThemeColors {
  themeId?: string | undefined;
  primaryColor?: string | undefined;
  foregroundColor?: string | undefined;
  labelColor?: string | undefined;
}

export interface ResolvedCardTheme {
  id: CardThemeId | 'custom';
  layout: LayoutId;
  motif: MotifId;
  stampShape: StampShape;
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
  isLightBase: boolean;
}

/* ------------------------------------------------------------------ colour helpers */

export function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** First candidate readable on `bg` at WCAG AA; otherwise black or white, whichever reads better. */
export function readable(bg: string, candidates: readonly (string | undefined)[]): string {
  for (const c of candidates) if (c && contrast(bg, c) >= 4.5) return c;
  return contrast(bg, '#000000') >= contrast(bg, '#FFFFFF') ? '#000000' : '#FFFFFF';
}

export const isLightHex = (hex: string) => luminance(hex) > 0.35;

/** Resolves theme preset and colours, preserving theme structure when a tenant tweaks custom hexes. */
export function resolveCardTheme(colors: CardThemeColors | null | undefined): ResolvedCardTheme {
  const savedId = colors?.themeId;
  const canonicalId = savedId ? (CARD_THEME_SPECS.some((t) => t.id === savedId) ? savedId : LEGACY_THEME_IDS[savedId]) : undefined;
  const byId = canonicalId ? CARD_THEME_SPECS.find((t) => t.id === canonicalId) : undefined;
  const byColors =
    !byId && colors?.primaryColor
      ? CARD_THEME_SPECS.find(
          (t) =>
            t.primaryColor.toLowerCase() === colors.primaryColor!.toLowerCase() &&
            (!colors.foregroundColor || t.foregroundColor.toLowerCase() === colors.foregroundColor.toLowerCase()),
        )
      : undefined;
  const preset = byId ?? byColors;
  const primaryColor = colors?.primaryColor ?? preset?.primaryColor ?? DEFAULT_CARD_THEME.primaryColor;
  return {
    id: preset?.id ?? (colors?.primaryColor ? 'custom' : DEFAULT_CARD_THEME.id),
    // Custom colours with no preset borrow the default (receipt) structure.
    layout: preset?.layout ?? DEFAULT_CARD_THEME.layout,
    motif: preset?.motif ?? 'none',
    stampShape: preset?.stampShape ?? DEFAULT_CARD_THEME.stampShape,
    primaryColor,
    foregroundColor: colors?.foregroundColor ?? preset?.foregroundColor ?? DEFAULT_CARD_THEME.foregroundColor,
    labelColor: colors?.labelColor ?? preset?.labelColor ?? DEFAULT_CARD_THEME.labelColor,
    isLightBase: isLightHex(primaryColor),
  };
}


export const onAccent = (accent: string) => (contrast(accent, '#FFFFFF') >= contrast(accent, '#000000') ? '#FFFFFF' : '#000000');

/** Theme groups in picker order after the business's own category. */
export const CATEGORY_ORDER: readonly ThemeCategory[] = [
  'barbershop',
  'hair_beauty_salon',
  'nail_studio',
  'spa_wellness',
  'massage_center',
  'car_wash_detailing',
  'fitness_studio',
  'coffee_shop',
  'general',
];

/** Picker order: own category, then General, then the rest. Unknown codes start with General. */
export function themesForCategory(code: string | null | undefined): readonly CardThemePreset[] {
  const own = CATEGORY_ORDER.includes(code as ThemeCategory) && code !== 'general' ? (code as ThemeCategory) : undefined;
  const order: ThemeCategory[] = [...(own ? [own] : []), 'general', ...CATEGORY_ORDER.filter((c) => c !== own && c !== 'general')];
  return order.flatMap((c) => CARD_THEME_SPECS.filter((t) => t.category === c));
}
