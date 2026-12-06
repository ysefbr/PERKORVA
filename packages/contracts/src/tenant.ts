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

export const CARD_THEMES = [
  { id: 'obsidian-cyan', name: 'Obsidian Neon', tagline: 'Cyber grid & glowing reticle', stampShape: 'circle', primaryColor: '#0B0C10', foregroundColor: '#F5F5F5', labelColor: '#00F5D4' },
  { id: 'emerald-lounge', name: 'Botanical Velvet', tagline: 'Ornate arcs & framed silk', stampShape: 'check', primaryColor: '#064E3B', foregroundColor: '#ECFDF5', labelColor: '#34D399' },
  { id: 'midnight-gold', name: 'Black Card VIP', tagline: 'Brushed metal & gold filigree', stampShape: 'diamond', primaryColor: '#111827', foregroundColor: '#F9FAFB', labelColor: '#F59E0B' },
  { id: 'espresso-leather', name: 'Artisan Stitch', tagline: 'Stitched leather & ticket notches', stampShape: 'ring', primaryColor: '#291D16', foregroundColor: '#FAF5F0', labelColor: '#E09F5A' },
  { id: 'ocean-deep', name: 'Riviera Wave', tagline: 'Layered coastal waves & glass', stampShape: 'pill', primaryColor: '#0C2D48', foregroundColor: '#F0F9FF', labelColor: '#38BDF8' },
  { id: 'crimson-velvet', name: 'Atelier Rouge', tagline: 'Quilted satin & editorial crest', stampShape: 'gem', primaryColor: '#4C0519', foregroundColor: '#FFF1F2', labelColor: '#FB7185' },
  { id: 'arctic-minimal', name: 'Swiss Editorial', tagline: 'Architectural grid & stark lines', stampShape: 'square', primaryColor: '#F5F5F5', foregroundColor: '#0B0C10', labelColor: '#0F766E' },
  { id: 'graphite-copper', name: 'Carbon Forge', tagline: 'Carbon weave & copper stripe', stampShape: 'chamfer', primaryColor: '#1F242D', foregroundColor: '#F8FAFC', labelColor: '#F97316' },
  { id: 'forest-sage', name: 'Nordic Paper', tagline: 'Organic sprig & tactile grain', stampShape: 'soft', primaryColor: '#14332B', foregroundColor: '#F3FAF7', labelColor: '#6EE7B7' },
] as const;

export type CardThemeId = (typeof CARD_THEMES)[number]['id'];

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
