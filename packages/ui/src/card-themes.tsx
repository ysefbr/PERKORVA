import { useId, type CSSProperties, type ReactNode } from 'react';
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

export type StampShape = 'circle' | 'check' | 'diamond' | 'ring' | 'pill' | 'gem' | 'square' | 'chamfer' | 'soft';

export interface CardThemePreset {
  id: CardThemeId;
  name: string;
  tagline: string;
  stampShape: StampShape;
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
}

/** Local copy so `@lp/ui` and `apps/card` never pull `@lp/contracts` / `zod` into the card bundle. */
export const CARD_THEME_SPECS: readonly CardThemePreset[] = [
  { id: 'obsidian-cyan', name: 'Obsidian Cyber', tagline: 'Precision grid & neon reticle', stampShape: 'circle', primaryColor: '#0B0E14', foregroundColor: '#F5F7FA', labelColor: '#00F5D4' },
  { id: 'emerald-lounge', name: 'Botanical Silk', tagline: 'Guilloché arcs & wax seal', stampShape: 'check', primaryColor: '#053B2F', foregroundColor: '#ECFDF5', labelColor: '#34D399' },
  { id: 'midnight-gold', name: 'Noir Privé VIP', tagline: 'Brushed metal & gilded diamond', stampShape: 'diamond', primaryColor: '#11151E', foregroundColor: '#FAF9F5', labelColor: '#F5B841' },
  { id: 'espresso-leather', name: 'Atelier Ticket', tagline: 'Cream stub & brass grommet', stampShape: 'ring', primaryColor: '#291D16', foregroundColor: '#FAF5F0', labelColor: '#E5A35D' },
  { id: 'ocean-deep', name: 'Riviera Glass', tagline: 'Coastal crest & frosted capsules', stampShape: 'pill', primaryColor: '#0B2B45', foregroundColor: '#F0F9FF', labelColor: '#38BDF8' },
  { id: 'crimson-velvet', name: 'Atelier Rouge', tagline: 'Quilted satin & ruby gem', stampShape: 'gem', primaryColor: '#4C0519', foregroundColor: '#FFF1F2', labelColor: '#FB7185' },
  { id: 'arctic-minimal', name: 'Swiss Specimen', tagline: 'Editorial rules & grid tiles', stampShape: 'square', primaryColor: '#F6F5F1', foregroundColor: '#111317', labelColor: '#0F766E' },
  { id: 'graphite-copper', name: 'Forge Carbon', tagline: 'Micro weave & copper slash', stampShape: 'chamfer', primaryColor: '#1B2029', foregroundColor: '#F8FAFC', labelColor: '#FB923C' },
  { id: 'forest-sage', name: 'Nordic Paper', tagline: 'Organic sprig & leaf stamps', stampShape: 'soft', primaryColor: '#133129', foregroundColor: '#F3FAF7', labelColor: '#6EE7B7' },
];

export const DEFAULT_CARD_THEME = CARD_THEME_SPECS.find((t) => t.id === 'arctic-minimal') ?? CARD_THEME_SPECS[0]!;

export interface CardThemeColors {
  themeId?: string | undefined;
  primaryColor?: string | undefined;
  foregroundColor?: string | undefined;
  labelColor?: string | undefined;
}

export interface ResolvedCardTheme {
  id: CardThemeId | 'custom';
  stampShape: StampShape;
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
  isLightBase: boolean;
}

interface ThemeVisualProfile {
  outerRadius: string;
  headerTitleClass: string;
  logoRadius: string;
  divider: 'glow' | 'filigree' | 'diamond-rule' | 'perforation' | 'wave' | 'crest' | 'double-rule' | 'chevron' | 'botanical';
  surfaceMode: 'monolith' | 'split-paper' | 'editorial-white' | 'botanical-dual';
  qrDock: 'cyber' | 'gold' | 'stitch' | 'glass' | 'swiss' | 'velvet' | 'carbon' | 'botanical' | 'silk';
}

const PROFILES: Record<CardThemeId | 'custom', ThemeVisualProfile> = {
  'obsidian-cyan': {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'text-lg font-bold tracking-tight sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'glow',
    surfaceMode: 'monolith',
    qrDock: 'cyber',
  },
  'emerald-lounge': {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'font-serif rtl:font-sans text-lg font-bold tracking-wide rtl:tracking-normal sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'filigree',
    surfaceMode: 'monolith',
    qrDock: 'silk',
  },
  'midnight-gold': {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'font-serif rtl:font-sans text-lg font-bold tracking-wide rtl:tracking-normal sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'diamond-rule',
    surfaceMode: 'monolith',
    qrDock: 'gold',
  },
  'espresso-leather': {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'text-lg font-bold tracking-tight sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'perforation',
    surfaceMode: 'split-paper',
    qrDock: 'stitch',
  },
  'ocean-deep': {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'text-lg font-bold tracking-tight sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'wave',
    surfaceMode: 'monolith',
    qrDock: 'glass',
  },
  'crimson-velvet': {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'font-serif rtl:font-sans text-lg font-bold tracking-wide rtl:tracking-normal sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'crest',
    surfaceMode: 'monolith',
    qrDock: 'velvet',
  },
  'arctic-minimal': {
    outerRadius: 'rounded-none',
    headerTitleClass: 'font-mono rtl:font-sans text-lg font-bold uppercase rtl:normal-case tracking-tight rtl:tracking-normal sm:text-xl',
    logoRadius: 'rounded-none',
    divider: 'double-rule',
    surfaceMode: 'editorial-white',
    qrDock: 'swiss',
  },
  'graphite-copper': {
    outerRadius: 'rounded-xl',
    headerTitleClass: 'text-lg font-bold tracking-tight sm:text-xl',
    logoRadius: 'rounded-lg',
    divider: 'chevron',
    surfaceMode: 'monolith',
    qrDock: 'carbon',
  },
  'forest-sage': {
    outerRadius: 'rounded-3xl',
    headerTitleClass: 'text-lg font-bold tracking-tight sm:text-xl',
    logoRadius: 'rounded-2xl',
    divider: 'botanical',
    surfaceMode: 'botanical-dual',
    qrDock: 'botanical',
  },
  custom: {
    outerRadius: 'rounded-2xl',
    headerTitleClass: 'text-lg font-bold tracking-tight sm:text-xl',
    logoRadius: 'rounded-xl',
    divider: 'glow',
    surfaceMode: 'monolith',
    qrDock: 'glass',
  },
};

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

/** Resolves theme preset and colors, preserving theme structure when a tenant tweaks custom hexes. */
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
  const primaryColor = colors?.primaryColor ?? preset?.primaryColor ?? DEFAULT_CARD_THEME.primaryColor;
  const foregroundColor = colors?.foregroundColor ?? preset?.foregroundColor ?? DEFAULT_CARD_THEME.foregroundColor;
  const labelColor = colors?.labelColor ?? preset?.labelColor ?? DEFAULT_CARD_THEME.labelColor;
  return {
    id: preset?.id ?? (colors?.primaryColor ? 'custom' : DEFAULT_CARD_THEME.id),
    stampShape: preset?.stampShape ?? 'circle',
    primaryColor,
    foregroundColor,
    labelColor,
    isLightBase: isLightHex(primaryColor),
  };
}

/** Rich multi-stop material gradient derived from the theme base & accent so custom colors still have depth. */
function surfaceGradient(theme: ResolvedCardTheme): CSSProperties {
  const base = theme.primaryColor;
  const accent = theme.labelColor;
  switch (theme.id) {
    case 'obsidian-cyan':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 92% -8%, color-mix(in srgb, ${accent} 24%, transparent) 0%, transparent 55%), linear-gradient(155deg, color-mix(in srgb, #ffffff 4%, ${base}) 0%, ${base} 52%, color-mix(in srgb, #000000 18%, ${base}) 100%)`,
        color: theme.foregroundColor,
      };
    case 'emerald-lounge':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 10% 0%, color-mix(in srgb, ${accent} 16%, transparent) 0%, transparent 50%), linear-gradient(145deg, color-mix(in srgb, #ffffff 6%, ${base}) 0%, ${base} 60%, color-mix(in srgb, #000000 24%, ${base}) 100%)`,
        color: theme.foregroundColor,
      };
    case 'midnight-gold':
      return {
        backgroundColor: base,
        backgroundImage: `linear-gradient(125deg, ${base} 0%, color-mix(in srgb, #ffffff 8%, ${base}) 34%, ${base} 56%, color-mix(in srgb, ${accent} 14%, ${base}) 100%)`,
        color: theme.foregroundColor,
      };
    case 'espresso-leather':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 80% 10%, color-mix(in srgb, ${accent} 16%, transparent) 0%, transparent 55%), linear-gradient(180deg, color-mix(in srgb, #ffffff 5%, ${base}) 0%, ${base} 100%)`,
        color: theme.foregroundColor,
      };
    case 'ocean-deep':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 50% -15%, color-mix(in srgb, ${accent} 32%, transparent) 0%, transparent 62%), linear-gradient(170deg, color-mix(in srgb, ${accent} 10%, ${base}) 0%, ${base} 55%, color-mix(in srgb, #000000 22%, ${base}) 100%)`,
        color: theme.foregroundColor,
      };
    case 'crimson-velvet':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(ellipse at 18% 12%, color-mix(in srgb, ${accent} 22%, transparent) 0%, transparent 58%), linear-gradient(140deg, color-mix(in srgb, #ffffff 6%, ${base}) 0%, ${base} 58%, color-mix(in srgb, #000000 28%, ${base}) 100%)`,
        color: theme.foregroundColor,
      };
    case 'arctic-minimal':
      return {
        backgroundColor: base,
        backgroundImage: `linear-gradient(180deg, color-mix(in srgb, #ffffff 50%, ${base}) 0%, ${base} 100%)`,
        color: theme.foregroundColor,
      };
    case 'graphite-copper':
      return {
        backgroundColor: base,
        backgroundImage: `linear-gradient(135deg, color-mix(in srgb, #ffffff 5%, ${base}) 0%, ${base} 65%, color-mix(in srgb, ${accent} 12%, ${base}) 100%)`,
        color: theme.foregroundColor,
      };
    case 'forest-sage':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 88% 85%, color-mix(in srgb, ${accent} 18%, transparent) 0%, transparent 55%), linear-gradient(160deg, color-mix(in srgb, #ffffff 5%, ${base}) 0%, ${base} 100%)`,
        color: theme.foregroundColor,
      };
    default:
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(circle at 90% 0%, color-mix(in srgb, ${accent} 18%, transparent) 0%, transparent 55%), linear-gradient(160deg, color-mix(in srgb, #ffffff 4%, ${base}) 0%, ${base} 100%)`,
        color: theme.foregroundColor,
      };
  }
}

/** Unique-ID safe surface textures & signature geometry rendered inside headers, cards, and thumbs. */
function ThemeArtwork({ theme, compact = false }: { theme: ResolvedCardTheme; compact?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const accent = theme.labelColor;
  const ink = theme.foregroundColor;

  switch (theme.id) {
    case 'obsidian-cyan':
      return (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.14]" aria-hidden="true">
            <defs>
              <pattern id={`oc-${uid}`} width={compact ? 14 : 20} height={compact ? 14 : 20} patternUnits="userSpaceOnUse">
                <path d={`M ${compact ? 14 : 20} 0 L 0 0 0 ${compact ? 14 : 20}`} fill="none" stroke={accent} strokeWidth="0.65" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#oc-${uid})`} />
          </svg>
          <span className="pointer-events-none absolute start-2.5 top-2.5 size-3 border-s-2 border-t-2 opacity-90" style={{ borderColor: accent }} aria-hidden="true" />
          <span className="pointer-events-none absolute end-2.5 top-2.5 size-3 border-e-2 border-t-2 opacity-90" style={{ borderColor: accent }} aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-2.5 start-2.5 size-3 border-b-2 border-s-2 opacity-90" style={{ borderColor: accent }} aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-2.5 end-2.5 size-3 border-b-2 border-e-2 opacity-90" style={{ borderColor: accent }} aria-hidden="true" />
        </>
      );

    case 'emerald-lounge':
      return (
        <>
          <svg viewBox="0 0 220 130" className="pointer-events-none absolute end-0 top-0 h-full w-44 opacity-20" aria-hidden="true">
            <circle cx="184" cy="54" r="30" fill="none" stroke={accent} strokeWidth="1.2" />
            <circle cx="184" cy="54" r="52" fill="none" stroke={accent} strokeWidth="1" />
            <circle cx="184" cy="54" r="76" fill="none" stroke={accent} strokeWidth="0.9" strokeDasharray="3 4" />
            <circle cx="184" cy="54" r="100" fill="none" stroke={accent} strokeWidth="0.7" opacity="0.6" />
          </svg>
          <div className="pointer-events-none absolute inset-2 rounded-[12px] border opacity-35" style={{ borderColor: accent }} aria-hidden="true" />
        </>
      );

    case 'midnight-gold':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.14]"
            style={{ backgroundImage: `repeating-linear-gradient(0deg, transparent, transparent 2px, ${ink} 2px, ${ink} 3px)` }}
            aria-hidden="true"
          />
          <div className="pointer-events-none absolute inset-1.5 rounded-[12px] border opacity-60" style={{ borderColor: accent }} aria-hidden="true" />
          <div className="pointer-events-none absolute inset-2.5 rounded-lg border opacity-25" style={{ borderColor: accent }} aria-hidden="true" />
          {!compact ? (
            <svg viewBox="0 0 64 64" className="pointer-events-none absolute end-3.5 top-3.5 size-11 opacity-25" aria-hidden="true">
              <polygon points="32,4 58,24 32,60 6,24" fill="none" stroke={accent} strokeWidth="2.2" />
              <polyline points="6,24 58,24" fill="none" stroke={accent} strokeWidth="1.6" />
              <polyline points="20,24 32,60 44,24" fill="none" stroke={accent} strokeWidth="1.5" />
            </svg>
          ) : null}
        </>
      );

    case 'espresso-leather':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-2 rounded-[10px] border-[1.5px] border-dashed opacity-50"
            style={{ borderColor: accent }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.14]"
            style={{ backgroundImage: `radial-gradient(${ink} 0.75px, transparent 0.75px)`, backgroundSize: '9px 9px' }}
            aria-hidden="true"
          />
        </>
      );

    case 'ocean-deep':
      return (
        <>
          <svg viewBox="0 0 400 84" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full opacity-25" aria-hidden="true">
            <path d="M0,40 C85,78 165,12 245,44 C315,72 365,24 400,40 L400,84 L0,84 Z" fill={accent} />
            <path d="M0,60 C105,22 195,80 295,48 C345,32 378,56 400,50 L400,84 L0,84 Z" fill={ink} fillOpacity="0.32" />
          </svg>
        </>
      );

    case 'crimson-velvet':
      return (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.16]" aria-hidden="true">
            <defs>
              <pattern id={`cv-${uid}`} width={compact ? 18 : 26} height={compact ? 18 : 26} patternUnits="userSpaceOnUse">
                <path
                  d={`M${compact ? 9 : 13} 0 L${compact ? 18 : 26} ${compact ? 9 : 13} L${compact ? 9 : 13} ${compact ? 18 : 26} L0 ${compact ? 9 : 13} Z`}
                  fill="none"
                  stroke={accent}
                  strokeWidth="0.85"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#cv-${uid})`} />
          </svg>
          <div className="pointer-events-none absolute inset-2 rounded-[10px] border opacity-30" style={{ borderColor: accent }} aria-hidden="true" />
        </>
      );

    case 'arctic-minimal':
      return (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.06]" aria-hidden="true">
            <defs>
              <pattern id={`am-${uid}`} width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke={ink} strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#am-${uid})`} />
          </svg>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: accent }} aria-hidden="true" />
          {!compact ? (
            <>
              <div className="pointer-events-none absolute inset-y-0 end-14 w-px opacity-15" style={{ backgroundColor: ink }} aria-hidden="true" />
              <span className="pointer-events-none absolute end-3.5 top-4 size-2" style={{ backgroundColor: accent }} aria-hidden="true" />
            </>
          ) : null}
        </>
      );

    case 'graphite-copper':
      return (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.2]" aria-hidden="true">
            <defs>
              <pattern id={`gc-${uid}`} width="10" height="10" patternUnits="userSpaceOnUse">
                <rect width="5" height="5" fill={ink} fillOpacity="0.28" />
                <rect x="5" y="5" width="5" height="5" fill={ink} fillOpacity="0.28" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#gc-${uid})`} />
          </svg>
          <div className="pointer-events-none absolute -end-5 inset-y-0 w-14 -skew-x-12 opacity-20" style={{ backgroundColor: accent }} aria-hidden="true" />
          <div className="pointer-events-none absolute end-5 inset-y-0 w-1 -skew-x-12 opacity-80" style={{ backgroundColor: accent }} aria-hidden="true" />
        </>
      );

    case 'forest-sage':
      return (
        <>
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.18]"
            style={{ backgroundImage: `radial-gradient(${accent} 1px, transparent 1px)`, backgroundSize: '13px 13px' }}
            aria-hidden="true"
          />
          <svg viewBox="0 0 88 88" className="pointer-events-none absolute bottom-0 end-1.5 size-16 opacity-25" aria-hidden="true">
            <path d="M12,74 C24,44 46,26 74,14" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M28,52 C22,38 29,26 42,28 C40,41 35,48 28,52 Z" fill={accent} />
            <path d="M47,36 C58,29 69,36 65,47 C54,47 50,42 47,36 Z" fill={accent} />
          </svg>
        </>
      );

    default:
      return (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 opacity-85" style={{ backgroundColor: accent }} aria-hidden="true" />
      );
  }
}

/** Custom lightweight inline SVG stamp icons matched to each theme's geometry. */
function StampIcon({
  shape,
  filled,
  index,
  accent,
  fgOnAccent,
  sizeClass,
}: {
  shape: StampShape;
  filled: boolean;
  index: number;
  accent: string;
  fgOnAccent: string;
  sizeClass: string;
}) {
  const emptyStroke = 'color-mix(in srgb, currentColor 32%, transparent)';
  const emptyFill = 'color-mix(in srgb, currentColor 5%, transparent)';

  switch (shape) {
    case 'square':
      return (
        <span
          className={`inline-flex items-center justify-center border-[1.5px] font-mono text-[10px] font-bold tabular-nums transition-transform ${sizeClass}`}
          style={{
            borderColor: filled ? accent : emptyStroke,
            backgroundColor: filled ? accent : emptyFill,
            color: filled ? fgOnAccent : 'color-mix(in srgb, currentColor 55%, transparent)',
          }}
        >
          {index + 1}
        </span>
      );

    case 'pill':
      return (
        <span
          className="inline-flex h-4 w-7 items-center justify-center rounded-full border-[1.5px] transition-all"
          style={{
            borderColor: filled ? accent : emptyStroke,
            backgroundColor: filled ? accent : emptyFill,
            backgroundImage: filled ? `linear-gradient(90deg, ${accent}, color-mix(in srgb, #ffffff 25%, ${accent}))` : undefined,
          }}
        >
          {filled ? <span className="size-1.5 rounded-full opacity-90" style={{ backgroundColor: fgOnAccent }} /> : null}
        </span>
      );

    case 'diamond':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <polygon
            points="12,2 22,12 12,22 2,12"
            fill={filled ? accent : emptyFill}
            stroke={filled ? accent : emptyStroke}
            strokeWidth="1.8"
          />
          {filled ? <polygon points="12,6 17,12 12,18 7,12" fill="none" stroke={fgOnAccent} strokeWidth="1.2" opacity="0.8" /> : null}
        </svg>
      );

    case 'gem':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <polygon
            points="7,3 17,3 22,9 12,21 2,9"
            fill={filled ? accent : emptyFill}
            stroke={filled ? accent : emptyStroke}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {filled ? <polyline points="2,9 22,9" fill="none" stroke={fgOnAccent} strokeWidth="1.1" opacity="0.75" /> : null}
        </svg>
      );

    case 'chamfer':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <polygon
            points="7,2 17,2 22,7 22,17 17,22 7,22 2,17 2,7"
            fill={filled ? accent : emptyFill}
            stroke={filled ? accent : emptyStroke}
            strokeWidth="1.7"
          />
          {filled ? <rect x="9" y="9" width="6" height="6" rx="1" fill={fgOnAccent} /> : null}
        </svg>
      );

    case 'ring':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill={filled ? `color-mix(in srgb, ${accent} 20%, transparent)` : emptyFill} stroke={filled ? accent : emptyStroke} strokeWidth="2" />
          <circle cx="12" cy="12" r="4.5" fill={filled ? accent : 'none'} stroke={filled ? accent : emptyStroke} strokeWidth="1.4" strokeDasharray={filled ? undefined : '2 2'} />
        </svg>
      );

    case 'check':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill={filled ? accent : emptyFill} stroke={filled ? accent : emptyStroke} strokeWidth="1.8" strokeDasharray={filled ? undefined : '3 2'} />
          {filled ? <path d="M8 12.4l2.7 2.7 5.5-5.6" fill="none" stroke={fgOnAccent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /> : null}
        </svg>
      );

    case 'soft':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <path
            d="M12 2.5C17 2.5 21 6.8 21 12.2C21 17.2 16.8 21.5 12 21.5C7.2 21.5 3 17.2 3 12.2C3 6.8 7 2.5 12 2.5Z"
            fill={filled ? accent : emptyFill}
            stroke={filled ? accent : emptyStroke}
            strokeWidth="1.7"
          />
          {filled ? <path d="M8.5 14.5C9.5 10.5 12.5 8.5 15.8 8C15.2 11.5 13 14 8.5 14.5Z" fill={fgOnAccent} /> : null}
        </svg>
      );

    case 'circle':
    default:
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill={filled ? `color-mix(in srgb, ${accent} 18%, transparent)` : emptyFill} stroke={filled ? accent : emptyStroke} strokeWidth="1.8" />
          <circle cx="12" cy="12" r={filled ? 5.2 : 2} fill={filled ? accent : emptyStroke} />
        </svg>
      );
  }
}

/** Stamps / progress display styled to match the card theme's bespoke geometry. */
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
  const accent = theme.labelColor;
  const fgOnAccent = isLightHex(accent) ? '#0B0E14' : '#FFFFFF';
  const rewardReady = required > 0 && earned >= required;

  return (
    <div className="flex flex-col gap-2.5">
      {required <= 20 ? (
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" aria-hidden="true">
          {Array.from({ length: required }, (_, i) => {
            const filled = i < earned;
            const isNext = !filled && i === earned;
            return (
              <span key={i} className={`inline-flex transition-transform duration-300 ${isNext ? 'scale-105' : ''}`}>
                <StampIcon
                  shape={theme.stampShape}
                  filled={filled}
                  index={i}
                  accent={accent}
                  fgOnAccent={fgOnAccent}
                  sizeClass="size-6 sm:size-[26px]"
                />
              </span>
            );
          })}
        </div>
      ) : (
        <div className={`h-3 w-full overflow-hidden bg-current/15 ${theme.stampShape === 'square' ? 'rounded-none' : 'rounded-full'}`} aria-hidden="true">
          <div
            className={`h-full transition-all duration-500 ${theme.stampShape === 'square' ? 'rounded-none' : 'rounded-full'}`}
            style={{ width: `${pct}%`, backgroundColor: accent }}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium" role="status">
          {label}
        </p>
        {rewardReady ? (
          <span
            className={`px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider rtl:normal-case rtl:tracking-normal ${theme.stampShape === 'square' ? 'rounded-none' : 'rounded-full'}`}
            style={{ backgroundColor: accent, color: fgOnAccent }}
          >
            ★ 100%
          </span>
        ) : null}
      </div>
    </div>
  );
}

function CardHeaderIdentity({
  name,
  categoryName,
  iconKey,
  logoUrl,
  theme,
  profile,
  badge,
}: {
  name: string;
  categoryName?: string | null | undefined;
  iconKey: string;
  logoUrl?: string | null | undefined;
  theme: ResolvedCardTheme;
  profile: ThemeVisualProfile;
  badge?: string | null | undefined;
}) {
  const isSwiss = theme.id === 'arctic-minimal';
  return (
    <div className="relative z-10 flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
        {logoUrl ? (
          <img
            src={logoUrl}
            alt={name}
            className={`size-12 shrink-0 object-cover ${profile.logoRadius} ${isSwiss ? 'border-2 border-current/25 bg-white' : 'bg-white/10 ring-1 ring-white/20'}`}
          />
        ) : (
          <div
            className={`flex size-12 shrink-0 items-center justify-center ${profile.logoRadius} ${isSwiss ? 'border-2 bg-transparent' : 'bg-white/10 ring-1 ring-white/15'}`}
            style={isSwiss ? { borderColor: theme.foregroundColor, color: theme.labelColor } : { color: theme.labelColor }}
          >
            <CategoryIcon iconKey={iconKey} className="size-6" />
          </div>
        )}
        <div className="min-w-0">
          {categoryName ? (
            <p className="truncate text-[11px] font-semibold uppercase tracking-widest rtl:normal-case rtl:tracking-normal" style={{ color: theme.labelColor }}>
              {categoryName}
            </p>
          ) : null}
          <p className={`truncate ${profile.headerTitleClass}`}>{name}</p>
        </div>
      </div>
      {badge ? (
        <span
          className={`shrink-0 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider rtl:normal-case rtl:tracking-normal ${isSwiss ? 'rounded-none border' : 'rounded-full bg-white/10'}`}
          style={{ color: theme.labelColor, borderColor: theme.labelColor }}
        >
          {badge}
        </span>
      ) : null}
    </div>
  );
}

/** Header banner with full theme material surface, artwork, logo/icon, and typography treatment. */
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
  const profile = PROFILES[theme.id];
  const isSwiss = theme.id === 'arctic-minimal';

  return (
    <div
      className={`relative overflow-hidden p-4 shadow-md sm:p-5 ${profile.outerRadius} ${isSwiss ? 'border-2 border-charcoal dark:border-white/75' : 'ring-1 ring-inset ring-white/12'}`}
      style={surfaceGradient(theme)}
    >
      <ThemeArtwork theme={theme} />
      <CardHeaderIdentity name={name} categoryName={categoryName} iconKey={iconKey} logoUrl={logoUrl} theme={theme} profile={profile} badge={badge} />
    </div>
  );
}

/** Theme-specific divider between the card identity header and lower pass body. */
function CardDivider({ theme, profile, stubBg }: { theme: ResolvedCardTheme; profile: ThemeVisualProfile; stubBg?: string | undefined }) {
  const accent = theme.labelColor;
  switch (profile.divider) {
    case 'perforation': {
      const bg = stubBg ?? '#FAF5F0';
      return (
        <div className="relative flex h-5 items-center" aria-hidden="true">
          <div
            className="h-full w-1/2"
            style={{ background: `radial-gradient(circle 9px at 0 50%, transparent 9px, ${bg} 9.5px)` }}
          />
          <div
            className="h-full w-1/2"
            style={{ background: `radial-gradient(circle 9px at 100% 50%, transparent 9px, ${bg} 9.5px)` }}
          />
          <div className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-[#291D16]/25" />
        </div>
      );
    }

    case 'wave':
      return (
        <div className="relative -mt-3 h-4 overflow-hidden leading-none" style={{ backgroundColor: theme.primaryColor }} aria-hidden="true">
          <svg viewBox="0 0 400 20" preserveAspectRatio="none" className="h-full w-full">
            <path d="M0,10 C100,22 210,-2 400,12 L400,20 L0,20 Z" fill={`color-mix(in srgb, ${accent} 22%, ${theme.primaryColor})`} />
            <path d="M0,14 C120,2 250,22 400,8" fill="none" stroke={accent} strokeWidth="1.2" strokeOpacity="0.65" />
          </svg>
        </div>
      );

    case 'double-rule':
      return (
        <div className="flex flex-col gap-0.5" style={{ backgroundColor: theme.primaryColor }} aria-hidden="true">
          <div className="h-[2px] w-full opacity-80" style={{ backgroundColor: theme.foregroundColor }} />
          <div className="h-px w-full opacity-20" style={{ backgroundColor: theme.foregroundColor }} />
        </div>
      );

    case 'diamond-rule':
    case 'filigree':
    case 'crest':
      return (
        <div className="relative flex items-center gap-3 px-5 py-0.5" style={{ backgroundColor: theme.primaryColor }} aria-hidden="true">
          <div className="h-px flex-1 opacity-30" style={{ backgroundColor: accent }} />
          <svg viewBox="0 0 16 16" className="size-3 opacity-80" aria-hidden="true">
            <polygon points="8,1 15,8 8,15 1,8" fill={accent} />
          </svg>
          <div className="h-px flex-1 opacity-30" style={{ backgroundColor: accent }} />
        </div>
      );

    case 'chevron':
      return (
        <div className="relative flex items-center" style={{ backgroundColor: theme.primaryColor }} aria-hidden="true">
          <div className="h-0.5 flex-1 opacity-35" style={{ backgroundColor: accent }} />
          <div className="h-1 w-14 -skew-x-12 opacity-90" style={{ backgroundColor: accent }} />
          <div className="h-0.5 w-8 opacity-35" style={{ backgroundColor: accent }} />
        </div>
      );

    case 'botanical':
      return (
        <div className="relative h-2.5 overflow-hidden" style={{ backgroundColor: stubBg ?? '#F0F7F4' }} aria-hidden="true">
          <svg viewBox="0 0 400 12" preserveAspectRatio="none" className="h-full w-full">
            <path d="M0,0 Q200,12 400,0 L400,0 L0,0 Z" fill={theme.primaryColor} />
          </svg>
        </div>
      );

    case 'glow':
    default:
      return (
        <div
          className="h-[2px] w-full opacity-75"
          style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
          aria-hidden="true"
        />
      );
  }
}

/** Wraps the pure-white QR quiet zone inside a theme-matched frame without hurting scan reliability. */
function QrDock({ dock, theme, children }: { dock: ThemeVisualProfile['qrDock']; theme: ResolvedCardTheme; children: ReactNode }) {
  const accent = theme.labelColor;
  const isSwiss = dock === 'swiss';

  const outerClass =
    dock === 'glass'
      ? 'rounded-3xl bg-white/12 p-2.5 backdrop-blur-xs ring-1 ring-white/25'
      : dock === 'stitch'
        ? 'rounded-2xl border-2 border-dashed p-2'
        : dock === 'swiss'
          ? 'rounded-none border-2 border-charcoal p-2'
          : dock === 'carbon'
            ? 'rounded-xl p-2 ring-1'
            : 'rounded-2xl p-1.5';

  const outerStyle: CSSProperties | undefined =
    dock === 'stitch'
      ? { borderColor: `color-mix(in srgb, ${theme.primaryColor} 35%, transparent)` }
      : dock === 'carbon' || dock === 'gold' || dock === 'silk' || dock === 'velvet'
        ? { boxShadow: `0 0 0 1px color-mix(in srgb, ${accent} 45%, transparent)` }
        : dock === 'cyber'
          ? { boxShadow: `0 0 24px -6px color-mix(in srgb, ${accent} 45%, transparent)` }
          : undefined;

  return (
    <div className="relative flex flex-col items-center">
      <div className={`relative w-full max-w-[260px] ${outerClass}`} style={outerStyle}>
        {dock === 'cyber' ? (
          <>
            <span className="pointer-events-none absolute start-0 top-0 size-3.5 border-s-2 border-t-2" style={{ borderColor: accent }} aria-hidden="true" />
            <span className="pointer-events-none absolute end-0 top-0 size-3.5 border-e-2 border-t-2" style={{ borderColor: accent }} aria-hidden="true" />
            <span className="pointer-events-none absolute bottom-0 start-0 size-3.5 border-b-2 border-s-2" style={{ borderColor: accent }} aria-hidden="true" />
            <span className="pointer-events-none absolute bottom-0 end-0 size-3.5 border-b-2 border-e-2" style={{ borderColor: accent }} aria-hidden="true" />
          </>
        ) : null}
        <div className={`w-full bg-white p-3.5 text-black shadow-xs ${isSwiss ? 'rounded-none' : 'rounded-xl'}`}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Full themed loyalty card shell combining the textured header, signature divider,
 * QR dock, member code badge, and bespoke stamp progress — shared 1:1 between CardHome and Settings preview.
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
  const profile = PROFILES[theme.id];
  const isSwiss = theme.id === 'arctic-minimal';

  // Derive lower-body surface from profile & light/dark compatibility
  const isSplitPaper = profile.surfaceMode === 'split-paper';
  const isEditorialLight = profile.surfaceMode === 'editorial-white';
  const isBotanicalDual = profile.surfaceMode === 'botanical-dual';

  const stubBg = isSplitPaper
    ? '#FAF5F0'
    : isBotanicalDual
      ? theme.isLightBase
        ? theme.primaryColor
        : '#EDF7F2'
      : undefined;

  const bodyStyle: CSSProperties = isSplitPaper
    ? { backgroundColor: '#FAF5F0', color: '#291D16' }
    : isBotanicalDual
      ? theme.isLightBase
        ? { backgroundColor: theme.primaryColor, color: theme.foregroundColor }
        : { backgroundColor: '#EDF7F2', color: '#133129' }
      : isEditorialLight
        ? { backgroundColor: theme.primaryColor, color: theme.foregroundColor }
        : { backgroundColor: theme.primaryColor, color: theme.foregroundColor };

  // Contrast-safe accent on the body (cream/mist stubs need a dark ink/accent rather than light gold on cream!)
  const bodyAccent = isSplitPaper || (isBotanicalDual && !theme.isLightBase)
    ? isLightHex(theme.primaryColor)
      ? theme.labelColor
      : theme.primaryColor
    : theme.labelColor;

  const badgeBg = isSwiss
    ? 'rounded-none border border-current/25 bg-black/[0.03]'
    : 'rounded-full border border-current/15 bg-current/[0.06]';

  return (
    <div
      className={`relative overflow-hidden shadow-lg ${profile.outerRadius} ${isSwiss ? 'border-2 border-charcoal dark:border-white/75' : 'ring-1 ring-charcoal/12 dark:ring-white/15'}`}
    >
      {/* Top textured material header */}
      <div className="relative overflow-hidden p-4 sm:p-5" style={surfaceGradient(theme)}>
        <ThemeArtwork theme={theme} />
        <CardHeaderIdentity
          name={businessName}
          categoryName={categoryName}
          iconKey={iconKey}
          logoUrl={logoUrl}
          theme={theme}
          profile={profile}
        />
      </div>

      {/* Signature divider */}
      <CardDivider theme={theme} profile={profile} stubBg={stubBg} />

      {/* Lower card body */}
      <div className="relative flex flex-col gap-3.5 p-4 sm:gap-4 sm:p-5" style={bodyStyle}>
        {greeting ? <p className="text-base font-medium">{greeting}</p> : null}
        {statusSlot}
        {qrSlot ? (
          <QrDock dock={profile.qrDock} theme={theme}>
            {qrSlot}
          </QrDock>
        ) : null}

        <div className="flex justify-center">
          <p className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs ${badgeBg}`}>
            <span className="opacity-75">{memberCodeLabel}</span>
            <span className="font-mono text-sm font-bold tracking-[0.18em]" dir="ltr" style={{ color: bodyAccent }}>
              {memberCode}
            </span>
          </p>
        </div>

        {progress ? (
          <div className="flex flex-col gap-2 border-t border-current/15 pt-4">
            <ThemedProgress
              earned={progress.earned}
              required={progress.required}
              label={progress.label}
              theme={{ ...theme, labelColor: bodyAccent }}
            />
            {remainingText ? (
              <p className="text-sm font-semibold" style={{ color: bodyAccent }}>
                {remainingText}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Rich miniature textured loyalty card preview for the 9-theme selector grid in Settings. */
export function ThemePreviewThumb({
  theme,
  selected,
  disabled,
  onClick,
  displayName,
  displayTagline,
}: {
  theme: CardThemePreset;
  selected: boolean;
  disabled?: boolean | undefined;
  onClick: () => void;
  displayName?: string | undefined;
  displayTagline?: string | undefined;
}) {
  const resolved = resolveCardTheme(theme);
  const profile = PROFILES[theme.id];
  const fgOnAccent = isLightHex(theme.labelColor) ? '#0B0E14' : '#FFFFFF';
  const name = displayName ?? theme.name;
  const tagline = displayTagline ?? theme.tagline;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`group relative flex cursor-pointer flex-col justify-between gap-3 overflow-hidden p-4 text-start transition duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 ${profile.outerRadius} ${selected
        ? 'ring-2 ring-brand-600 ring-offset-2 dark:ring-accent-cyan dark:ring-offset-charcoal'
        : 'ring-1 ring-charcoal/15 hover:ring-brand-500 dark:ring-white/15'
        }`}
      style={surfaceGradient(resolved)}
    >
      <ThemeArtwork theme={resolved} compact />
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`truncate text-sm font-bold leading-tight ${theme.id === 'midnight-gold' || theme.id === 'emerald-lounge' || theme.id === 'crimson-velvet' ? 'font-serif rtl:font-sans' : theme.id === 'arctic-minimal' ? 'font-mono rtl:font-sans uppercase rtl:normal-case' : ''}`}>
            {name}
          </p>
          <p className="mt-0.5 truncate text-[11px] opacity-75">{tagline}</p>
        </div>
        {/* Miniature QR badge hint + color dot */}
        <span
          className={`flex size-6 shrink-0 items-center justify-center border border-current/20 ${theme.id === 'arctic-minimal' ? 'rounded-none' : 'rounded-md'}`}
          style={{ backgroundColor: `color-mix(in srgb, ${theme.labelColor} 18%, transparent)`, borderColor: `color-mix(in srgb, ${theme.labelColor} 55%, transparent)` }}
          aria-hidden="true"
        >
          <span className="size-2.5 rounded-full" style={{ backgroundColor: theme.labelColor }} />
        </span>
      </div>

      {/* Mini signature strip / divider cue */}
      <div
        className={`relative z-10 h-px w-full opacity-40 ${profile.divider === 'perforation' ? 'border-t border-dashed' : ''}`}
        style={profile.divider === 'perforation' ? { borderColor: theme.labelColor } : { backgroundColor: theme.labelColor }}
        aria-hidden="true"
      />

      <div className="relative z-10 flex items-center gap-1.5" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <StampIcon
            key={i}
            shape={theme.stampShape}
            filled={i < 3}
            index={i}
            accent={theme.labelColor}
            fgOnAccent={fgOnAccent}
            sizeClass="size-3.5"
          />
        ))}
      </div>
    </button>
  );
}
