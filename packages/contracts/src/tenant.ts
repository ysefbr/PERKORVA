import { z } from 'zod';

/** Shared tenant schemas (plan §9.3, §14.5). Used by the API for validation and by the web app for forms. */

export const LOCALES = ['fr', 'ar', 'en'] as const;
export type AppLocale = (typeof LOCALES)[number];

export type LocalizedText = { fr: string; ar?: string; en?: string };
export const pickLocalized = (t: LocalizedText | null | undefined, locale: AppLocale): string | null =>
  t ? (t[locale] ?? t.fr) : null;

export const SLUG = /^[a-z0-9](-?[a-z0-9]){2,39}$/;

export const AddressSchema = z.strictObject({
  line1: z.string().trim().min(1).max(120).optional(),
  line2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1).max(80),
  postalCode: z.string().trim().max(12).optional(),
  governorate: z.string().trim().max(60).optional(),
});
export type Address = z.infer<typeof AddressSchema>;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** WCAG 2.x contrast ratio between two #RRGGBB colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}
export const MIN_CONTRAST = 4.5;

/**
 * Card themes, each modelled on a physical object from a shop counter (ADR 0020). Keep in sync with
 * CARD_THEME_SPECS in packages/ui/src/card-themes.tsx, which carries the visuals.
 */
export const CARD_THEMES = [
  { id: 'kraft-punch', name: 'Kraft Punch', tagline: 'Brown paper and inked stamps', stampShape: 'ink', primaryColor: '#C8A578', foregroundColor: '#2B1B0E', labelColor: '#6E1A10' },
  { id: 'zellige', name: 'Zellige', tagline: 'Cobalt tiles and star stamps', stampShape: 'star', primaryColor: '#173A8A', foregroundColor: '#FFFFFF', labelColor: '#F6C453' },
  { id: 'awning', name: 'Awning', tagline: 'Striped shopfront canopy', stampShape: 'rosette', primaryColor: '#B4232C', foregroundColor: '#FFFFFF', labelColor: '#FFE3A3' },
  { id: 'chalkboard', name: 'Chalkboard', tagline: 'Chalk lettering and tally marks', stampShape: 'tally', primaryColor: '#243230', foregroundColor: '#ECEAE2', labelColor: '#F3D774' },
  { id: 'bauhaus', name: 'Bauhaus', tagline: 'Bold shapes in primary colours', stampShape: 'geometric', primaryColor: '#F2C230', foregroundColor: '#000000', labelColor: '#1C3AA9' },
  { id: 'riso', name: 'Riso Print', tagline: 'Two-ink overprint and halftone dots', stampShape: 'halftone', primaryColor: '#F5F1EC', foregroundColor: '#1E2F8C', labelColor: '#C2185B' },
  { id: 'receipt', name: 'Receipt', tagline: 'Till roll with torn edges', stampShape: 'box', primaryColor: '#FFFFFF', foregroundColor: '#232326', labelColor: '#B42318' },
  { id: 'deco-arch', name: 'Deco Arch', tagline: 'Brass sunburst under an arch', stampShape: 'fan', primaryColor: '#0F1B2D', foregroundColor: '#F1E7CF', labelColor: '#D2A64A' },
  { id: 'terrazzo', name: 'Terrazzo', tagline: 'Speckled stone and pebble stamps', stampShape: 'pebble', primaryColor: '#E6E2DC', foregroundColor: '#2A2724', labelColor: '#2F6656' },
] as const;

export type CardThemeId = (typeof CARD_THEMES)[number]['id'];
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

/** Card/pass colours (plan §14.1 step 4). Text must stay readable: WCAG AA contrast ≥ 4.5. */
export const BrandingColorsSchema = z
  .strictObject({
    themeId: z.string().min(1).max(40).optional(),
    primaryColor: z.string().regex(HEX),
    foregroundColor: z.string().regex(HEX),
    labelColor: z.string().regex(HEX).optional(),
  })
  .superRefine((b, ctx) => {
    for (const key of ['foregroundColor', 'labelColor'] as const) {
      const c = b[key];
      if (c !== undefined && contrastRatio(b.primaryColor, c) < MIN_CONTRAST) {
        ctx.addIssue({ code: 'custom', path: [key], message: `contrast with primaryColor below ${MIN_CONTRAST}:1` });
      }
    }
  });
export type BrandingColors = z.infer<typeof BrandingColorsSchema>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const interval = z.strictObject({ open: z.string().regex(HHMM), close: z.string().regex(HHMM) }).refine((i) => i.open < i.close, {
  message: 'open must be before close',
});
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
/** Informational opening hours (no booking, plan §1.5): up to 3 intervals per day. */
export const OpeningHoursSchema = z.partialRecord(z.enum(WEEKDAYS), z.array(interval).max(3));
export type OpeningHours = z.infer<typeof OpeningHoursSchema>;

const channelToggles = z.strictObject({ email: z.boolean(), sms: z.boolean(), whatsapp: z.boolean() });

/** Business settings, schema version 2 (plan §14.5). */
export const TenantSettingsV2Schema = z.strictObject({
  schemaVersion: z.literal(2),
  selfSignupEnabled: z.boolean(),
  staffVoidWindowMinutes: z.number().int().min(0).max(60),
  inactiveCustomerDays: z.number().int().min(7).max(365),
  visitForm: z.strictObject({
    requirePerformer: z.boolean(),
    allowAmountEntry: z.boolean(),
    defaultServiceIds: z.array(z.uuid()).max(10),
  }),
  notifications: z.strictObject({ rewardUnlocked: channelToggles, rewardExpiring: channelToggles }),
  cardDisplay: z.strictObject({ showPhone: z.boolean(), showAddress: z.boolean(), showOpeningHours: z.boolean() }),
});
export type TenantSettingsV2 = z.infer<typeof TenantSettingsV2Schema>;

const off = { email: false, sms: false, whatsapp: false };
export const DEFAULT_TENANT_SETTINGS: TenantSettingsV2 = {
  schemaVersion: 2,
  selfSignupEnabled: false,
  staffVoidWindowMinutes: 15,
  inactiveCustomerDays: 45,
  visitForm: { requirePerformer: false, allowAmountEntry: false, defaultServiceIds: [] },
  notifications: { rewardUnlocked: { ...off }, rewardExpiring: { ...off } },
  cardDisplay: { showPhone: true, showAddress: true, showOpeningHours: false },
};

/** Partial settings update: each top-level group may be sent alone; groups are merged server-side. */
export const TenantSettingsPatchSchema = TenantSettingsV2Schema.omit({ schemaVersion: true }).partial();
