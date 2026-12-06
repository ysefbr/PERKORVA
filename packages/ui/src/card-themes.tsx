import type { ReactNode } from 'react';
import { CategoryIcon } from './category-icons.js';

export type CardThemeId =
  | 'obsidian-cyan'
  | 'emerald-lounge'
  | 'midnight-gold'
  | 'espresso-leather'
  | 'ocean-deep'
  | 'crimson-velvet'
  | 'arctic-minimal'
  | 'graphite-copper'
  | 'forest-sage';

export interface CardThemePreset {
  id: CardThemeId;
  name: string;
  tagline: string;
  stampShape: 'circle' | 'check' | 'diamond' | 'ring' | 'pill' | 'gem' | 'square' | 'chamfer' | 'soft';
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
}

/** Local copy so `@lp/ui` and `apps/card` never pull `@lp/contracts` / `zod` into the card bundle. */
export const CARD_THEME_SPECS: readonly CardThemePreset[] = [
  { id: 'obsidian-cyan', name: 'Obsidian Neon', tagline: 'Cyber grid & glowing reticle', stampShape: 'circle', primaryColor: '#0B0C10', foregroundColor: '#F5F5F5', labelColor: '#00F5D4' },
  { id: 'emerald-lounge', name: 'Botanical Velvet', tagline: 'Ornate arcs & framed silk', stampShape: 'check', primaryColor: '#064E3B', foregroundColor: '#ECFDF5', labelColor: '#34D399' },
  { id: 'midnight-gold', name: 'Black Card VIP', tagline: 'Brushed metal & gold filigree', stampShape: 'diamond', primaryColor: '#111827', foregroundColor: '#F9FAFB', labelColor: '#F59E0B' },
  { id: 'espresso-leather', name: 'Artisan Stitch', tagline: 'Stitched leather & ticket notches', stampShape: 'ring', primaryColor: '#291D16', foregroundColor: '#FAF5F0', labelColor: '#E09F5A' },
  { id: 'ocean-deep', name: 'Riviera Wave', tagline: 'Layered coastal waves & glass', stampShape: 'pill', primaryColor: '#0C2D48', foregroundColor: '#F0F9FF', labelColor: '#38BDF8' },
  { id: 'crimson-velvet', name: 'Atelier Rouge', tagline: 'Quilted satin & editorial crest', stampShape: 'gem', primaryColor: '#4C0519', foregroundColor: '#FFF1F2', labelColor: '#FB7185' },
  { id: 'arctic-minimal', name: 'Swiss Editorial', tagline: 'Architectural grid & stark lines', stampShape: 'square', primaryColor: '#F5F5F5', foregroundColor: '#0B0C10', labelColor: '#0F766E' },
  { id: 'graphite-copper', name: 'Carbon Forge', tagline: 'Carbon weave & copper stripe', stampShape: 'chamfer', primaryColor: '#1F242D', foregroundColor: '#F8FAFC', labelColor: '#F97316' },
  { id: 'forest-sage', name: 'Nordic Paper', tagline: 'Organic sprig & tactile grain', stampShape: 'soft', primaryColor: '#14332B', foregroundColor: '#F3FAF7', labelColor: '#6EE7B7' },
];

export interface CardThemeColors {
  themeId?: string | undefined;
  primaryColor?: string | undefined;
  foregroundColor?: string | undefined;
  labelColor?: string | undefined;
}

export interface ResolvedCardTheme {
  id: CardThemeId | 'custom';
  stampShape: CardThemePreset['stampShape'];
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
  isLightBase: boolean;
}

const DEFAULT_THEME = CARD_THEME_SPECS.find((t) => t.id === 'arctic-minimal') ?? CARD_THEME_SPECS[0]!;

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

/** Resolves theme preset and colors, keeping fallback safe when tenant has no custom branding. */
export function resolveCardTheme(colors: CardThemeColors | null | undefined): ResolvedCardTheme {
  const byId = colors?.themeId ? CARD_THEME_SPECS.find((t) => t.id === colors.themeId) : undefined;
  const byColors =
    !byId && colors?.primaryColor
      ? CARD_THEME_SPECS.find(
        (t) =>
          t.primaryColor.toLowerCase() === colors.primaryColor!.toLowerCase() &&
          (!colors.foregroundColor || t.foregroundColor.toLowerCase() === colors.foregroundColor.toLowerCase()),
      )
      : undefined;
  const preset = byId ?? byColors;
  const primaryColor = colors?.primaryColor ?? preset?.primaryColor ?? DEFAULT_THEME.primaryColor;
  const foregroundColor = colors?.foregroundColor ?? preset?.foregroundColor ?? DEFAULT_THEME.foregroundColor;
  const labelColor = colors?.labelColor ?? preset?.labelColor ?? DEFAULT_THEME.labelColor;
  return {
    id: preset?.id ?? (colors?.primaryColor ? 'custom' : DEFAULT_THEME.id),
    stampShape: preset?.stampShape ?? 'circle',
    primaryColor,
    foregroundColor,
    labelColor,
    isLightBase: isLightHex(primaryColor),
  };
}

/** Theme-specific background pattern & architectural framing rendered inside the card surface. */
function ThemeArtwork({ theme, compact = false }: { theme: ResolvedCardTheme; compact?: boolean }) {
  const accent = theme.labelColor;
  const ink = theme.foregroundColor;

  switch (theme.id) {
    case 'obsidian-cyan':
      return (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.14]" aria-hidden="true">
            <defs>
              <pattern id={compact ? 'oc-g-s' : 'oc-g'} width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke={accent} strokeWidth="0.7" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${compact ? 'oc-g-s' : 'oc-g'})`} />
          </svg>
          <div
            className="pointer-events-none absolute -end-10 -top-10 size-36 rounded-full opacity-25 blur-2xl"
            style={{ backgroundColor: accent }}
            aria-hidden="true"
          />
          <span className="pointer-events-none absolute start-2.5 top-2.5 size-3 border-s-2 border-t-2" style={{ borderColor: accent }} aria-hidden="true" />
          <span className="pointer-events-none absolute end-2.5 top-2.5 size-3 border-e-2 border-t-2" style={{ borderColor: accent }} aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-2.5 start-2.5 size-3 border-b-2 border-s-2" style={{ borderColor: accent }} aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-2.5 end-2.5 size-3 border-b-2 border-e-2" style={{ borderColor: accent }} aria-hidden="true" />
        </>
      );

    case 'emerald-lounge':
      return (
        <>
          <svg viewBox="0 0 200 120" className="pointer-events-none absolute end-0 top-0 h-full w-40 opacity-20" aria-hidden="true">
            <circle cx="170" cy="60" r="35" fill="none" stroke={accent} strokeWidth="1.2" />
            <circle cx="170" cy="60" r="58" fill="none" stroke={accent} strokeWidth="1.2" />
            <circle cx="170" cy="60" r="82" fill="none" stroke={accent} strokeWidth="1" strokeDasharray="4 4" />
          </svg>
          <div className="pointer-events-none absolute inset-2 rounded-xl border opacity-35" style={{ borderColor: accent }} aria-hidden="true" />
        </>
      );

    case 'midnight-gold':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{ backgroundImage: `repeating-linear-gradient(0deg, transparent, transparent 3px, ${ink} 3px, ${ink} 4px)` }}
            aria-hidden="true"
          />
          <div className="pointer-events-none absolute inset-1.5 rounded-xl border opacity-55" style={{ borderColor: accent }} aria-hidden="true" />
          <div className="pointer-events-none absolute inset-2.5 rounded-lg border opacity-25" style={{ borderColor: accent }} aria-hidden="true" />
          <svg viewBox="0 0 64 64" className="pointer-events-none absolute end-3 top-3 size-12 opacity-20" aria-hidden="true">
            <polygon points="32,4 58,24 32,60 6,24" fill="none" stroke={accent} strokeWidth="2.5" />
            <polyline points="6,24 58,24" fill="none" stroke={accent} strokeWidth="2" />
            <polyline points="20,24 32,60 44,24" fill="none" stroke={accent} strokeWidth="1.8" />
          </svg>
        </>
      );

    case 'espresso-leather':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-2 rounded-xl border-2 border-dashed opacity-45"
            style={{ borderColor: accent }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-0 opacity-15"
            style={{ backgroundImage: `radial-gradient(${ink} 0.8px, transparent 0.8px)`, backgroundSize: '10px 10px' }}
            aria-hidden="true"
          />
        </>
      );

    case 'ocean-deep':
      return (
        <>
          <div
            className="pointer-events-none absolute -top-12 start-1/3 size-44 rounded-full opacity-25 blur-2xl"
            style={{ backgroundColor: accent }}
            aria-hidden="true"
          />
          <svg viewBox="0 0 400 90" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full opacity-25" aria-hidden="true">
            <path d="M0,45 C80,85 160,10 240,48 C310,80 360,25 400,45 L400,90 L0,90 Z" fill={accent} />
            <path d="M0,65 C100,25 190,85 290,52 C340,36 375,62 400,55 L400,90 L0,90 Z" fill={ink} fillOpacity="0.35" />
          </svg>
        </>
      );

    case 'crimson-velvet':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-0 opacity-30"
            style={{ background: `linear-gradient(135deg, transparent 25%, ${accent}33 50%, transparent 75%)` }}
            aria-hidden="true"
          />
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.14]" aria-hidden="true">
            <defs>
              <pattern id={compact ? 'cv-d-s' : 'cv-d'} width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M12 0 L24 12 L12 24 L0 12 Z" fill="none" stroke={accent} strokeWidth="0.9" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${compact ? 'cv-d-s' : 'cv-d'})`} />
          </svg>
        </>
      );

    case 'arctic-minimal':
      return (
        <>
          <div className="pointer-events-none absolute inset-0 border-2" style={{ borderColor: ink }} aria-hidden="true" />
          <div className="pointer-events-none absolute inset-y-0 end-14 w-px opacity-15" style={{ backgroundColor: ink }} aria-hidden="true" />
          <div className="pointer-events-none absolute inset-x-0 top-3 h-px opacity-15" style={{ backgroundColor: ink }} aria-hidden="true" />
          <span className="pointer-events-none absolute end-3 top-3 size-2.5" style={{ backgroundColor: accent }} aria-hidden="true" />
        </>
      );

    case 'graphite-copper':
      return (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.18]" aria-hidden="true">
            <defs>
              <pattern id={compact ? 'gc-w-s' : 'gc-w'} width="12" height="12" patternUnits="userSpaceOnUse">
                <rect width="6" height="6" fill={ink} fillOpacity="0.35" />
                <rect x="6" y="6" width="6" height="6" fill={ink} fillOpacity="0.35" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${compact ? 'gc-w-s' : 'gc-w'})`} />
          </svg>
          <div
            className="pointer-events-none absolute -end-6 inset-y-0 w-16 -skew-x-12 opacity-20"
            style={{ backgroundColor: accent }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute end-4 inset-y-0 w-1 -skew-x-12 opacity-75"
            style={{ backgroundColor: accent }}
            aria-hidden="true"
          />
        </>
      );

    case 'forest-sage':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{ backgroundImage: `radial-gradient(${accent} 1px, transparent 1px)`, backgroundSize: '14px 14px' }}
            aria-hidden="true"
          />
          <svg viewBox="0 0 80 80" className="pointer-events-none absolute bottom-1 end-2 size-16 opacity-25" aria-hidden="true">
            <path d="M12,68 C22,40 44,24 68,14" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" />
            <path d="M28,48 C22,36 28,24 40,26 C38,38 34,44 28,48 Z" fill={accent} />
            <path d="M44,34 C54,28 64,34 60,44 C50,44 46,40 44,34 Z" fill={accent} />
          </svg>
        </>
      );

    default:
      return (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-1"
          style={{ backgroundColor: accent }}
          aria-hidden="true"
        />
      );
  }
}

/** Stamps / progress display styled to match the card theme's stamp geometry. */
export function ThemedProgress({
  earned,
  required,
  label,
  theme,
}: {
  earned: number;
  required: number;
  label: string;
  theme: ResolvedCardTheme;
}) {
  const pct = required > 0 ? Math.min(100, Math.round((earned / required) * 100)) : 0;
  const fill = theme.id === 'arctic-minimal' ? theme.labelColor : theme.labelColor;
  const shapeClass =
    theme.stampShape === 'square'
      ? 'rounded-none'
      : theme.stampShape === 'diamond'
        ? 'rotate-45 rounded-[3px] scale-90'
        : theme.stampShape === 'pill'
          ? 'rounded-full w-6'
          : theme.stampShape === 'gem'
            ? 'rounded-md'
            : theme.stampShape === 'chamfer'
              ? 'rounded-xs'
              : theme.stampShape === 'soft'
                ? 'rounded-xl w-5'
                : 'rounded-full';

  return (
    <div className="flex flex-col gap-2">
      {required <= 20 ? (
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" aria-hidden="true">
          {Array.from({ length: required }, (_, i) => {
            const filled = i < earned;
            const ringOnly = theme.stampShape === 'ring' && filled;
            return (
              <span
                key={i}
                className={`inline-flex size-5 items-center justify-center border-2 text-[10px] font-bold transition ${shapeClass}`}
                style={{
                  borderColor: filled ? fill : 'color-mix(in srgb, currentColor 28%, transparent)',
                  backgroundColor: filled && !ringOnly ? fill : 'transparent',
                  color: ringOnly ? fill : isLightHex(fill) ? '#0B0C10' : '#FFFFFF',
                }}
              >
                {filled && theme.stampShape === 'check' ? '✓' : filled && theme.stampShape === 'ring' ? '●' : null}
              </span>
            );
          })}
        </div>
      ) : (
        <div className={`h-3 w-full overflow-hidden bg-current/15 ${theme.stampShape === 'square' ? 'rounded-none' : 'rounded-full'}`} aria-hidden="true">
          <div className={`h-full ${theme.stampShape === 'square' ? 'rounded-none' : 'rounded-full'}`} style={{ width: `${pct}%`, backgroundColor: fill }} />
        </div>
      )}
      <p className="text-sm font-medium" role="status">
        {label}
      </p>
    </div>
  );
}

/** Header banner with full theme artwork, logo/icon, and typography treatment. */
export function ThemedCardHeader({
  name,
  iconKey,
  colors,
  categoryName,
  logoUrl,
  badge,
}: {
  name: string;
  iconKey: string;
  colors: CardThemeColors | null;
  categoryName?: string | null | undefined;
  logoUrl?: string | null | undefined;
  badge?: string | null | undefined;
}) {
  const theme = resolveCardTheme(colors);
  const radius = theme.id === 'arctic-minimal' ? 'rounded-none' : theme.id === 'forest-sage' ? 'rounded-3xl' : 'rounded-2xl';
  const titleClass =
    theme.id === 'midnight-gold'
      ? 'font-serif text-xl font-bold tracking-wide'
      : theme.id === 'arctic-minimal'
        ? 'font-mono text-xl font-bold uppercase tracking-tight'
        : 'text-xl font-bold tracking-tight';

  return (
    <div
      className={`relative overflow-hidden p-4 shadow-md sm:p-5 ${radius}`}
      style={{ backgroundColor: theme.primaryColor, color: theme.foregroundColor }}
    >
      <ThemeArtwork theme={theme} />
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={name}
              className={`size-12 shrink-0 object-cover ${theme.id === 'arctic-minimal' ? 'rounded-none border border-current/20' : 'rounded-xl bg-white/10 ring-1 ring-white/15'}`}
            />
          ) : (
            <div
              className={`flex size-12 shrink-0 items-center justify-center ${theme.id === 'arctic-minimal' ? 'rounded-none border-2' : 'rounded-xl bg-white/10'}`}
              style={theme.id === 'arctic-minimal' ? { borderColor: theme.foregroundColor, color: theme.labelColor } : { color: theme.labelColor }}
            >
              <CategoryIcon iconKey={iconKey} className="size-6" />
            </div>
          )}
          <div className="min-w-0">
            {categoryName ? (
              <p className="truncate text-[11px] font-semibold uppercase tracking-widest" style={{ color: theme.labelColor }}>
                {categoryName}
              </p>
            ) : null}
            <h1 className={`truncate ${titleClass}`}>{name}</h1>
          </div>
        </div>
        {badge ? (
          <span
            className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${theme.id === 'arctic-minimal' ? 'rounded-none border' : 'rounded-full bg-white/10'}`}
            style={{ color: theme.labelColor, borderColor: theme.labelColor }}
          >
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Full themed loyalty card shell combining the textured header, ticket/divider treatment,
 * QR dock, member code, and themed stamp progress — shared 1:1 between CardHome and Settings preview.
 */
export function LoyaltyCardShell({
  businessName,
  categoryName,
  iconKey,
  logoUrl,
  colors,
  greeting,
  memberCodeLabel,
  memberCode,
  qrSlot,
  progress,
  remainingText,
  statusSlot,
}: {
  businessName: string;
  categoryName?: string | null | undefined;
  iconKey: string;
  logoUrl?: string | null | undefined;
  colors: CardThemeColors | null;
  greeting?: string | null | undefined;
  memberCodeLabel: string;
  memberCode: string;
  qrSlot?: ReactNode | undefined;
  progress?: { earned: number; required: number; label: string } | null | undefined;
  remainingText?: string | null | undefined;
  statusSlot?: ReactNode | undefined;
}) {
  const theme = resolveCardTheme(colors);
  const outerRadius = theme.id === 'arctic-minimal' ? 'rounded-none' : theme.id === 'forest-sage' ? 'rounded-3xl' : 'rounded-2xl';
  const darkCardSurface = !theme.isLightBase && theme.id !== 'espresso-leather' && theme.id !== 'forest-sage';
  const bodySurface =
    theme.id === 'espresso-leather'
      ? 'bg-[#FAF5F0] text-[#291D16]'
      : theme.id === 'forest-sage'
        ? 'bg-[#EEF7F3] text-[#14332B] dark:bg-[#0F2620] dark:text-[#F3FAF7]'
        : darkCardSurface
          ? 'text-white'
          : 'bg-white text-charcoal';

  const bodyBgStyle = darkCardSurface
    ? { backgroundColor: theme.primaryColor, color: theme.foregroundColor }
    : undefined;

  return (
    <div
      className={`relative overflow-hidden shadow-lg ${outerRadius} ${theme.id === 'arctic-minimal' ? 'border-2 border-charcoal dark:border-white' : 'border border-charcoal/10 dark:border-white/15'
        }`}
    >
      {/* Top textured header */}
      <div className="relative overflow-hidden p-4 sm:p-5" style={{ backgroundColor: theme.primaryColor, color: theme.foregroundColor }}>
        <ThemeArtwork theme={theme} />
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={businessName}
                className={`size-12 shrink-0 object-cover ${theme.id === 'arctic-minimal' ? 'rounded-none border border-current/25' : 'rounded-xl bg-white/10 ring-1 ring-white/15'}`}
              />
            ) : (
              <div
                className={`flex size-12 shrink-0 items-center justify-center ${theme.id === 'arctic-minimal' ? 'rounded-none border-2' : 'rounded-xl bg-white/10'}`}
                style={theme.id === 'arctic-minimal' ? { borderColor: theme.foregroundColor, color: theme.labelColor } : { color: theme.labelColor }}
              >
                <CategoryIcon iconKey={iconKey} className="size-6" />
              </div>
            )}
            <div className="min-w-0">
              {categoryName ? (
                <p className="truncate text-[11px] font-semibold uppercase tracking-widest" style={{ color: theme.labelColor }}>
                  {categoryName}
                </p>
              ) : null}
              <p className={`truncate ${theme.id === 'midnight-gold' ? 'font-serif text-lg font-bold tracking-wide sm:text-xl' : theme.id === 'arctic-minimal' ? 'font-mono text-lg font-bold uppercase sm:text-xl' : 'text-lg font-bold tracking-tight sm:text-xl'}`}>
                {businessName}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Ticket perforation divider for Artisan Stitch */}
      {theme.id === 'espresso-leather' ? (
        <div className="relative flex items-center bg-[#FAF5F0]" aria-hidden="true">
          <span className="-ms-2.5 size-5 rounded-full bg-offwhite dark:bg-charcoal" />
          <div className="mx-2 flex-1 border-t-2 border-dashed border-[#291D16]/25" />
          <span className="-me-2.5 size-5 rounded-full bg-offwhite dark:bg-charcoal" />
        </div>
      ) : (
        <div className="h-px w-full opacity-20" style={{ backgroundColor: theme.labelColor }} aria-hidden="true" />
      )}

      {/* Lower card body: greeting, QR stage, member code, progress */}
      <div className={`relative flex flex-col gap-3.5 p-4 sm:gap-4 sm:p-5 ${bodySurface}`} style={bodyBgStyle}>
        {greeting ? <p className="text-base font-medium">{greeting}</p> : null}
        {statusSlot}
        {qrSlot ? (
          <div className="flex flex-col items-center gap-2">
            <div
              className={`relative w-full max-w-[248px] bg-white p-3.5 text-black shadow-sm ${theme.id === 'arctic-minimal' ? 'rounded-none border-2 border-charcoal' : 'rounded-2xl'
                }`}
              style={
                theme.id === 'obsidian-cyan' || theme.id === 'midnight-gold' || theme.id === 'graphite-copper'
                  ? { boxShadow: `0 0 0 2px ${theme.labelColor}55` }
                  : undefined
              }
            >
              {qrSlot}
            </div>
          </div>
        ) : null}
        <p className="text-center text-sm opacity-85">
          {memberCodeLabel}{' '}
          <span
            className="font-mono text-base font-bold tracking-widest"
            style={{ color: darkCardSurface ? theme.labelColor : undefined }}
          >
            {memberCode}
          </span>
        </p>
        {progress ? (
          <div className="flex flex-col gap-1.5 border-t border-current/15 pt-4">
            <ThemedProgress earned={progress.earned} required={progress.required} label={progress.label} theme={theme} />
            {remainingText ? (
              <p className="text-sm font-medium" style={{ color: darkCardSurface ? theme.labelColor : theme.primaryColor }}>
                {remainingText}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Miniature textured card preview for the 9-theme selector grid in Settings. */
export function ThemePreviewThumb({
  theme,
  selected,
  disabled,
  onClick,
}: {
  theme: CardThemePreset;
  selected: boolean;
  disabled?: boolean | undefined;
  onClick: () => void;
}) {
  const resolved = resolveCardTheme(theme);
  const radius = theme.id === 'arctic-minimal' ? 'rounded-none' : theme.id === 'forest-sage' ? 'rounded-3xl' : 'rounded-2xl';

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`group relative flex cursor-pointer flex-col justify-between gap-3 overflow-hidden p-4 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${radius} ${selected
        ? 'ring-2 ring-brand-600 ring-offset-2 dark:ring-accent-cyan dark:ring-offset-charcoal'
        : 'ring-1 ring-charcoal/15 hover:ring-brand-500 dark:ring-white/15'
        }`}
      style={{ backgroundColor: theme.primaryColor, color: theme.foregroundColor }}
    >
      <ThemeArtwork theme={resolved} compact />
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div>
          <p className={`text-sm font-bold leading-tight ${theme.id === 'midnight-gold' ? 'font-serif' : theme.id === 'arctic-minimal' ? 'font-mono uppercase' : ''}`}>
            {theme.name}
          </p>
          <p className="mt-0.5 text-[11px] opacity-75">{theme.tagline}</p>
        </div>
        <span
          className="size-3.5 shrink-0 rounded-full ring-2 ring-white/20"
          style={{ backgroundColor: theme.labelColor }}
          aria-hidden="true"
        />
      </div>
      <div className="relative z-10 flex items-center gap-1.5" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => {
          const filled = i < 3;
          const shape =
            theme.stampShape === 'square'
              ? 'rounded-none'
              : theme.stampShape === 'diamond'
                ? 'rotate-45 rounded-[2px] scale-90'
                : theme.stampShape === 'pill'
                  ? 'rounded-full w-4'
                  : 'rounded-full';
          return (
            <span
              key={i}
              className={`size-2.5 border ${shape}`}
              style={{
                borderColor: filled ? theme.labelColor : 'currentColor',
                backgroundColor: filled && theme.stampShape !== 'ring' ? theme.labelColor : 'transparent',
                opacity: filled ? 1 : 0.3,
              }}
            />
          );
        })}
      </div>
    </button>
  );
}
