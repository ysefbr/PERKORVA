/**
 * Loyalty-card themes (ADR 0020, ADR 0021). A theme is data: a business category, a card layout,
 * a motif pack (trade artwork) and three colours. Keep in sync with CARD_THEME_SPECS in
 * packages/ui/src/card-themes/specs.ts (a test compares both lists).
 */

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

/** Chip order in the theme picker after the business's own category; General is listed right after it. */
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

export type CardLayoutId =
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
  | 'hang-tag'
  | 'label'
  | 'enamel'
  | 'stencil'
  | 'sticker';

export interface CardThemeSpec {
  readonly id: string;
  readonly category: ThemeCategory;
  readonly layout: CardLayoutId;
  readonly motif: string;
  readonly name: string;
  readonly tagline: string;
  readonly stampShape: string;
  readonly primaryColor: string;
  readonly foregroundColor: string;
  readonly labelColor: string;
}

export const CARD_THEMES = [
  { id: 'kraft-punch', category: 'general', layout: 'kraft', motif: 'none', name: 'Kraft Punch', tagline: 'Brown paper and inked stamps', stampShape: 'ink', primaryColor: '#C8A578', foregroundColor: '#2B1B0E', labelColor: '#6E1A10' },
  { id: 'zellige', category: 'general', layout: 'tile-band', motif: 'none', name: 'Zellige', tagline: 'Cobalt tiles and star stamps', stampShape: 'star', primaryColor: '#173A8A', foregroundColor: '#FFFFFF', labelColor: '#F6C453' },
  { id: 'awning', category: 'general', layout: 'awning', motif: 'none', name: 'Awning', tagline: 'Striped shopfront canopy', stampShape: 'rosette', primaryColor: '#B4232C', foregroundColor: '#FFFFFF', labelColor: '#FFE3A3' },
  { id: 'chalkboard', category: 'general', layout: 'chalkboard', motif: 'none', name: 'Chalkboard', tagline: 'Chalk lettering and tally marks', stampShape: 'tally', primaryColor: '#243230', foregroundColor: '#ECEAE2', labelColor: '#F3D774' },
  { id: 'bauhaus', category: 'general', layout: 'bauhaus', motif: 'none', name: 'Bauhaus', tagline: 'Bold shapes in primary colours', stampShape: 'geometric', primaryColor: '#F2C230', foregroundColor: '#000000', labelColor: '#1C3AA9' },
  { id: 'riso', category: 'general', layout: 'riso', motif: 'none', name: 'Riso Print', tagline: 'Two-ink overprint and halftone dots', stampShape: 'halftone', primaryColor: '#F5F1EC', foregroundColor: '#1E2F8C', labelColor: '#C2185B' },
  { id: 'receipt', category: 'general', layout: 'receipt', motif: 'none', name: 'Receipt', tagline: 'Till roll with torn edges', stampShape: 'box', primaryColor: '#FFFFFF', foregroundColor: '#232326', labelColor: '#B42318' },
  { id: 'deco-arch', category: 'general', layout: 'deco-arch', motif: 'none', name: 'Deco Arch', tagline: 'Brass sunburst under an arch', stampShape: 'fan', primaryColor: '#0F1B2D', foregroundColor: '#F1E7CF', labelColor: '#D2A64A' },
  { id: 'terrazzo', category: 'general', layout: 'terrazzo', motif: 'none', name: 'Terrazzo', tagline: 'Speckled stone and pebble stamps', stampShape: 'pebble', primaryColor: '#E6E2DC', foregroundColor: '#2A2724', labelColor: '#2F6656' },
] as const satisfies readonly CardThemeSpec[];

export type CardTheme = (typeof CARD_THEMES)[number];
export type CardThemeId = CardTheme['id'];
export const DEFAULT_CARD_THEME_ID: CardThemeId = 'receipt';

/** Theme ids saved by businesses before the redesign, mapped to the closest current theme. */
export const LEGACY_CARD_THEME_IDS: Readonly<Record<string, CardThemeId>> = {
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

/** Current theme id for a stored id (legacy ids included); undefined when it names no theme. */
export function canonicalCardThemeId(id: string | null | undefined): CardThemeId | undefined {
  if (!id) return undefined;
  if (CARD_THEMES.some((t) => t.id === id)) return id as CardThemeId;
  return LEGACY_CARD_THEME_IDS[id];
}

/**
 * Themes in picker order: the business's own category, then General, then the other categories.
 * An unknown category code (e.g. one created later by an admin) starts with General.
 */
export function themesForCategory(code: string | null | undefined): readonly CardTheme[] {
  const own = CATEGORY_ORDER.includes(code as ThemeCategory) && code !== 'general' ? (code as ThemeCategory) : undefined;
  const order: ThemeCategory[] = [...(own ? [own] : []), 'general', ...CATEGORY_ORDER.filter((c) => c !== own && c !== 'general')];
  return order.flatMap((c) => CARD_THEMES.filter((t) => t.category === c));
}
