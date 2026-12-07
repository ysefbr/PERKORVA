import { useId, type CSSProperties, type ReactNode } from 'react';
import { CategoryIcon } from './category-icons.js';

/**
 * Loyalty-card themes (ADR 0020). Each theme copies the structure of a physical object found at a
 * shop counter (a kraft punch card, a till receipt, a chalkboard…), so themes differ in layout,
 * edges, stamps and type, not only in colour. Every visual derives from the three branding colours,
 * so a business that tweaks its hexes keeps the theme's structure.
 */

export type CardThemeId = 'kraft-punch' | 'zellige' | 'awning' | 'chalkboard' | 'bauhaus' | 'riso' | 'receipt' | 'deco-arch' | 'terrazzo';

export type StampShape = 'ink' | 'star' | 'rosette' | 'tally' | 'geometric' | 'halftone' | 'box' | 'fan' | 'pebble';

export interface CardThemePreset {
  id: CardThemeId;
  name: string;
  tagline: string;
  stampShape: StampShape;
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
}

/** Local copy of CARD_THEMES so `@lp/ui` and `apps/card` never pull `@lp/contracts` / `zod` into the card bundle. */
export const CARD_THEME_SPECS: readonly CardThemePreset[] = [
  { id: 'kraft-punch', name: 'Kraft Punch', tagline: 'Brown paper and inked stamps', stampShape: 'ink', primaryColor: '#C8A578', foregroundColor: '#2B1B0E', labelColor: '#6E1A10' },
  { id: 'zellige', name: 'Zellige', tagline: 'Cobalt tiles and star stamps', stampShape: 'star', primaryColor: '#173A8A', foregroundColor: '#FFFFFF', labelColor: '#F6C453' },
  { id: 'awning', name: 'Awning', tagline: 'Striped shopfront canopy', stampShape: 'rosette', primaryColor: '#B4232C', foregroundColor: '#FFFFFF', labelColor: '#FFE3A3' },
  { id: 'chalkboard', name: 'Chalkboard', tagline: 'Chalk lettering and tally marks', stampShape: 'tally', primaryColor: '#243230', foregroundColor: '#ECEAE2', labelColor: '#F3D774' },
  { id: 'bauhaus', name: 'Bauhaus', tagline: 'Bold shapes in primary colours', stampShape: 'geometric', primaryColor: '#F2C230', foregroundColor: '#000000', labelColor: '#1C3AA9' },
  { id: 'riso', name: 'Riso Print', tagline: 'Two-ink overprint and halftone dots', stampShape: 'halftone', primaryColor: '#F5F1EC', foregroundColor: '#1E2F8C', labelColor: '#C2185B' },
  { id: 'receipt', name: 'Receipt', tagline: 'Till roll with torn edges', stampShape: 'box', primaryColor: '#FFFFFF', foregroundColor: '#232326', labelColor: '#B42318' },
  { id: 'deco-arch', name: 'Deco Arch', tagline: 'Brass sunburst under an arch', stampShape: 'fan', primaryColor: '#0F1B2D', foregroundColor: '#F1E7CF', labelColor: '#D2A64A' },
  { id: 'terrazzo', name: 'Terrazzo', tagline: 'Speckled stone and pebble stamps', stampShape: 'pebble', primaryColor: '#E6E2DC', foregroundColor: '#2A2724', labelColor: '#2F6656' },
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
  stampShape: StampShape;
  primaryColor: string;
  foregroundColor: string;
  labelColor: string;
  isLightBase: boolean;
}

/* ------------------------------------------------------------------ colour helpers */

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** First candidate readable on `bg` at WCAG AA; otherwise black or white, whichever reads better. */
function readable(bg: string, candidates: readonly (string | undefined)[]): string {
  for (const c of candidates) if (c && contrast(bg, c) >= 4.5) return c;
  return contrast(bg, '#000000') >= contrast(bg, '#FFFFFF') ? '#000000' : '#FFFFFF';
}

const isLightHex = (hex: string) => luminance(hex) > 0.35;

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
    stampShape: preset?.stampShape ?? DEFAULT_CARD_THEME.stampShape,
    primaryColor,
    foregroundColor: colors?.foregroundColor ?? preset?.foregroundColor ?? DEFAULT_CARD_THEME.foregroundColor,
    labelColor: colors?.labelColor ?? preset?.labelColor ?? DEFAULT_CARD_THEME.labelColor,
    isLightBase: isLightHex(primaryColor),
  };
}

/* ------------------------------------------------------------------ per-theme look */

type MemberCodeStyle = 'pill' | 'leader' | 'stamp' | 'rule' | 'block';

interface Look {
  /** Outer card shape. */
  frame: string;
  frameStyle?: (t: ResolvedCardTheme) => CSSProperties;
  align: 'start' | 'center';
  title: string;
  titleStyle?: (t: ResolvedCardTheme) => CSSProperties;
  /** Font for the whole card body (receipt runs in mono). */
  bodyFont?: string;
  /** Extra classes on the identity row (e.g. room for header artwork). */
  identity?: string;
  logo: string;
  logoStyle: (t: ResolvedCardTheme) => CSSProperties;
  /** A light paper body below the header instead of the base colour. */
  paper?: { bg: string; ink: string; accentFrom: 'primary' | 'label' };
  stampSize: string;
  code: MemberCodeStyle;
  bar: string;
}

const CHALK = 'lp-font-chalk';
const SERIF = 'font-serif rtl:font-sans';
const MONO = 'font-mono rtl:font-sans';

const LOOKS: Record<CardThemeId, Look> = {
  'kraft-punch': {
    frame: 'lp-punch-hole rounded-[10px]',
    align: 'start',
    title: `${SERIF} text-xl font-bold leading-tight`,
    identity: 'pe-8',
    logo: 'rounded-full border-2 border-dashed',
    logoStyle: (t) => ({ borderColor: t.foregroundColor, color: t.labelColor }),
    stampSize: 'size-8',
    code: 'stamp',
    bar: 'rounded-sm',
  },
  zellige: {
    frame: 'rounded-2xl',
    align: 'start',
    title: 'text-xl font-bold tracking-tight',
    logo: 'rounded-xl ring-1 ring-inset',
    logoStyle: (t) => ({ color: t.labelColor, backgroundColor: `color-mix(in srgb, ${t.foregroundColor} 10%, transparent)`, ['--tw-ring-color' as string]: `color-mix(in srgb, ${t.labelColor} 55%, transparent)` }),
    paper: { bg: '#FFFFFF', ink: '#18213A', accentFrom: 'primary' },
    stampSize: 'size-7',
    code: 'pill',
    bar: 'rounded-full',
  },
  awning: {
    frame: 'rounded-t-lg rounded-b-3xl',
    align: 'start',
    title: `${SERIF} text-xl font-bold italic rtl:not-italic`,
    logo: 'rounded-full',
    logoStyle: (t) => ({ color: t.labelColor, backgroundColor: `color-mix(in srgb, ${t.foregroundColor} 14%, transparent)` }),
    paper: { bg: '#FFF8EC', ink: '#2A1A1A', accentFrom: 'primary' },
    stampSize: 'size-8',
    code: 'pill',
    bar: 'rounded-full',
  },
  chalkboard: {
    frame: 'rounded-md border-[7px]',
    frameStyle: () => ({ borderColor: '#7B5434', boxShadow: 'inset 0 0 28px rgb(0 0 0 / 0.38)' }),
    align: 'start',
    title: `${CHALK} text-2xl leading-tight`,
    logo: 'rounded-full border-2',
    logoStyle: (t) => ({ borderColor: `color-mix(in srgb, ${t.foregroundColor} 65%, transparent)`, color: t.labelColor }),
    stampSize: 'size-7',
    code: 'rule',
    bar: 'rounded-full',
  },
  bauhaus: {
    frame: 'rounded-none border-[3px]',
    frameStyle: (t) => ({ borderColor: t.foregroundColor }),
    align: 'start',
    title: 'text-2xl font-black leading-none tracking-tight line-clamp-2',
    identity: 'pe-24',
    logo: 'rounded-none',
    logoStyle: (t) => ({ backgroundColor: t.foregroundColor, color: t.primaryColor }),
    paper: { bg: '#FFFFFF', ink: '#000000', accentFrom: 'label' },
    stampSize: 'size-7',
    code: 'block',
    bar: 'rounded-none',
  },
  riso: {
    frame: 'rounded-xl',
    align: 'start',
    title: 'text-2xl font-black leading-tight tracking-tight',
    titleStyle: (t) => ({ textShadow: `2px 1.5px 0 color-mix(in srgb, ${t.labelColor} 55%, transparent)` }),
    identity: 'pe-20',
    logo: 'rounded-full border-[1.5px]',
    logoStyle: (t) => ({ borderColor: t.foregroundColor, color: t.labelColor, boxShadow: `2px 2px 0 color-mix(in srgb, ${t.labelColor} 45%, transparent)` }),
    stampSize: 'size-7',
    code: 'pill',
    bar: 'rounded-full',
  },
  receipt: {
    frame: 'rounded-none',
    align: 'center',
    title: `${MONO} text-lg font-bold`,
    bodyFont: MONO,
    logo: 'rounded-none',
    logoStyle: (t) => ({ color: t.foregroundColor }),
    stampSize: 'size-6',
    code: 'leader',
    bar: 'rounded-none',
  },
  'deco-arch': {
    frame: 'rounded-t-[3rem] rounded-b-xl',
    align: 'center',
    title: `${SERIF} text-xl font-semibold tracking-[0.06em] rtl:tracking-normal`,
    bodyFont: '',
    logo: 'rounded-full border',
    logoStyle: (t) => ({ borderColor: t.labelColor, color: t.labelColor, backgroundColor: t.primaryColor }),
    stampSize: 'size-8',
    code: 'rule',
    bar: 'rounded-full',
  },
  terrazzo: {
    frame: 'rounded-[1.75rem]',
    align: 'start',
    title: 'text-xl font-semibold tracking-tight',
    logo: 'rounded-2xl',
    logoStyle: (t) => ({ color: t.labelColor, backgroundColor: `color-mix(in srgb, #FFFFFF 55%, ${t.primaryColor})` }),
    stampSize: 'size-8',
    code: 'pill',
    bar: 'rounded-full',
  },
};

/** Custom colours with no preset borrow the default (receipt) structure. */
const lookId = (theme: ResolvedCardTheme): CardThemeId => (theme.id === 'custom' ? DEFAULT_CARD_THEME.id : theme.id);

export interface CardBodyColors {
  background: string;
  ink: string;
  accent: string;
}

/** Colours of the lower card body: always WCAG-AA readable, whatever hexes the business picked. */
export function cardBodyColors(theme: ResolvedCardTheme): CardBodyColors {
  const paper = LOOKS[lookId(theme)].paper;
  if (paper) {
    const ink = readable(paper.bg, [paper.ink]);
    const preferred = paper.accentFrom === 'primary' ? [theme.primaryColor, theme.labelColor] : [theme.labelColor, theme.primaryColor];
    return { background: paper.bg, ink, accent: readable(paper.bg, [...preferred, theme.foregroundColor, ink]) };
  }
  const ink = readable(theme.primaryColor, [theme.foregroundColor]);
  return { background: theme.primaryColor, ink, accent: readable(theme.primaryColor, [theme.labelColor, ink]) };
}

const onAccent = (accent: string) => (contrast(accent, '#FFFFFF') >= contrast(accent, '#000000') ? '#FFFFFF' : '#000000');

/* ------------------------------------------------------------------ geometry helpers */

function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function starPoints(cx: number, cy: number, outer: number, inner: number, points: number): string {
  return Array.from({ length: points * 2 }, (_, k) => {
    const a = (Math.PI * k) / points - Math.PI / 2;
    const r = k % 2 === 0 ? outer : inner;
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
}

/** A hand-inked circle: radius wobbles a little, differently for every stamp. */
function roughCircle(seed: number, r = 9.4): string {
  const n = 20;
  const pts = Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n;
    const rad = r + (rand(seed * 31 + k) - 0.5) * 1.3;
    return `${(12 + rad * Math.cos(a)).toFixed(2)} ${(12 + rad * Math.sin(a)).toFixed(2)}`;
  });
  return `M${pts.join(' L')}Z`;
}

const PEBBLES = [
  'M12 2.8c5.2 0 9.4 3.6 9.2 8.6-.2 5.4-4.6 9.8-9.6 9.8S2.6 17 2.8 12C3 6.8 6.8 2.8 12 2.8Z',
  'M10.6 2.6c5.6-.8 10.8 3 10.6 8.6-.2 4.8-3.4 9.8-9 10.2-5 .4-9.4-3-9.6-8.2-.2-5 3-9.8 8-10.6Z',
  'M12.8 3c4.6.4 8.4 4.6 8 9.4-.4 5-5.2 9-10.2 8.6C5.8 20.6 2.6 16.4 3 11.8 3.4 6.4 7.8 2.6 12.8 3Z',
];

/* ------------------------------------------------------------------ whole-card surfaces */

/** Texture that runs under header and body alike (paper fibre, chalk dust, stone chips). */
function CardSurface({ theme }: { theme: ResolvedCardTheme }) {
  const uid = useId().replace(/:/g, '');
  switch (lookId(theme)) {
    case 'kraft-punch':
    case 'riso':
      return (
        <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.32] mix-blend-multiply" aria-hidden="true">
          <filter id={`grain-${uid}`}>
            <feTurbulence type="fractalNoise" baseFrequency={lookId(theme) === 'riso' ? '1.1' : '0.75'} numOctaves="2" stitchTiles="stitch" />
            <feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.15  0 0 0 0 0.07  0 0 0 0.6 0" />
          </filter>
          <rect width="100%" height="100%" filter={`url(#grain-${uid})`} />
        </svg>
      );
    case 'chalkboard':
      return (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(ellipse 60% 40% at 25% 30%, color-mix(in srgb, ${theme.foregroundColor} 9%, transparent), transparent 70%), radial-gradient(ellipse 50% 35% at 80% 75%, color-mix(in srgb, ${theme.foregroundColor} 6%, transparent), transparent 70%)`,
          }}
          aria-hidden="true"
        />
      );
    default:
      return null;
  }
}

/** Stone chips on a jittered grid, so they spread evenly like real terrazzo rather than clumping. */
function TerrazzoChips({ theme, cols, rows }: { theme: ResolvedCardTheme; cols: number; rows: number }) {
  const palette = [theme.labelColor, `color-mix(in srgb, ${theme.foregroundColor} 70%, ${theme.primaryColor})`, '#B8694A', `color-mix(in srgb, ${theme.labelColor} 35%, #FFFFFF)`, '#FFFFFF'];
  const shapes = ['polygon(10% 20%, 90% 0, 100% 70%, 30% 100%)', 'polygon(0 40%, 60% 0, 100% 55%, 45% 100%)', 'polygon(20% 0, 100% 30%, 80% 100%, 0 75%)'];
  return (
    <div className="lp-fade-start pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {Array.from({ length: cols * rows }, (_, i) => {
        const size = 4 + Math.round(rand(i + 3) * 9);
        const col = i % cols;
        const row = Math.floor(i / cols);
        return (
          <span
            key={i}
            className="absolute"
            style={{
              left: `${(((col + rand(i * 7 + 1)) / cols) * 100).toFixed(1)}%`,
              top: `${(((row + rand(i * 13 + 5)) / rows) * 100).toFixed(1)}%`,
              width: size,
              height: size * (0.6 + rand(i + 11) * 0.6),
              backgroundColor: palette[Math.floor(rand(i + 29) * palette.length)],
              clipPath: shapes[i % shapes.length],
              transform: `rotate(${Math.round(rand(i + 17) * 180)}deg)`,
              opacity: 0.75,
            }}
          />
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ header artwork */

function HeaderArt({ theme, compact = false }: { theme: ResolvedCardTheme; compact?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const { labelColor: accent, foregroundColor: ink } = theme;
  switch (lookId(theme)) {
    case 'kraft-punch':
      // Reinforcement ring around the punched hole (the hole itself is a mask on the frame).
      return (
        <span
          className="pointer-events-none absolute size-[1.3rem] rounded-full border-2"
          style={{ insetInlineEnd: '0.725rem', top: '0.725rem', borderColor: `color-mix(in srgb, ${ink} 35%, transparent)` }}
          aria-hidden="true"
        />
      );
    case 'zellige':
      return (
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute -end-6 -top-8 size-36 opacity-[0.16]" aria-hidden="true">
          <polygon points={starPoints(50, 50, 46, 34, 8)} fill="none" stroke={accent} strokeWidth="2" />
          <polygon points={starPoints(50, 50, 28, 21, 8)} fill="none" stroke={ink} strokeWidth="1.5" />
          <circle cx="50" cy="50" r="8" fill={accent} />
        </svg>
      );
    case 'chalkboard':
      return null;
    case 'bauhaus':
      return (
        <div className="pointer-events-none absolute inset-y-0 end-0 w-28 overflow-hidden sm:w-32" aria-hidden="true">
          <span className="absolute -end-7 -top-9 size-24 rounded-full" style={{ backgroundColor: accent }} />
          <span className="absolute bottom-0 start-3 h-7 w-14 rounded-t-full" style={{ backgroundColor: ink }} />
          <span className="absolute start-1 top-4 size-4 rotate-12 bg-white" />
        </div>
      );
    case 'riso':
      return (
        <svg viewBox="0 0 100 100" className={`pointer-events-none absolute ${compact ? '-end-8 -top-10 size-24' : '-end-8 -top-12 size-32'}`} aria-hidden="true">
          <defs>
            <pattern id={`ht-a-${uid}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(15)">
              <circle cx="2" cy="2" r="1.35" fill={accent} />
            </pattern>
            <pattern id={`ht-b-${uid}`} width="3.4" height="3.4" patternUnits="userSpaceOnUse" patternTransform="rotate(-20)">
              <circle cx="1.7" cy="1.7" r="1.05" fill={ink} />
            </pattern>
          </defs>
          <circle cx="58" cy="50" r="34" fill={`url(#ht-a-${uid})`} style={{ mixBlendMode: 'multiply' }} />
          <circle cx="38" cy="64" r="24" fill={`url(#ht-b-${uid})`} style={{ mixBlendMode: 'multiply' }} />
          <circle cx="40" cy="62" r="24" fill="none" stroke={accent} strokeWidth="1.4" style={{ mixBlendMode: 'multiply' }} />
        </svg>
      );
    case 'terrazzo':
      return <TerrazzoChips theme={theme} cols={compact ? 9 : 14} rows={compact ? 2 : 4} />;
    case 'deco-arch':
      return (
        <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      );
    default:
      return null;
  }
}

/** The deco arch window with its sunburst; the logo sits at the foot of the rays. */
function DecoArch({ theme, children }: { theme: ResolvedCardTheme; children: ReactNode }) {
  const accent = theme.labelColor;
  return (
    <div className="relative mx-auto flex h-24 w-20 items-end justify-center overflow-hidden rounded-t-full border-[1.5px] pb-2" style={{ borderColor: accent }}>
      <svg viewBox="0 0 80 96" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => {
          const a = Math.PI + (Math.PI * (i + 0.5)) / 11;
          return <line key={i} x1="40" y1="78" x2={40 + 70 * Math.cos(a)} y2={78 + 70 * Math.sin(a)} stroke={accent} strokeWidth="1" strokeOpacity="0.5" />;
        })}
      </svg>
      <div className="relative">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ header identity */

function LogoMark({ theme, iconKey, logoUrl, name, size = 'size-12' }: { theme: ResolvedCardTheme; iconKey: string; logoUrl?: string | null | undefined; name: string; size?: string }) {
  const look = LOOKS[lookId(theme)];
  if (logoUrl) return <img src={logoUrl} alt={name} className={`${size} shrink-0 bg-white object-cover ${look.logo}`} style={look.logoStyle(theme)} />;
  return (
    <div className={`flex ${size} shrink-0 items-center justify-center ${look.logo}`} style={look.logoStyle(theme)}>
      <CategoryIcon iconKey={iconKey} className="size-6" />
    </div>
  );
}

function ChalkUnderline({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 120 8" preserveAspectRatio="none" className="mt-0.5 h-2 w-28" aria-hidden="true">
      <path d="M2 5 C20 2, 34 7, 52 4 S88 2, 118 5" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.85" />
    </svg>
  );
}

function CardIdentity({
  theme,
  name,
  categoryName,
  iconKey,
  logoUrl,
  badge,
}: {
  theme: ResolvedCardTheme;
  name: string;
  categoryName?: string | null | undefined;
  iconKey: string;
  logoUrl?: string | null | undefined;
  badge?: string | null | undefined;
}) {
  const id = lookId(theme);
  const look = LOOKS[id];
  const title = (
    <p className={`${look.title.includes("line-clamp") ? "" : "truncate"} ${look.title}`} style={look.titleStyle?.(theme)}>
      {name}
    </p>
  );
  const category = categoryName ? (
    <p className="truncate text-xs font-medium" style={{ color: theme.labelColor }}>
      {categoryName}
    </p>
  ) : null;
  const badgeEl = badge ? (
    <span className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold" style={{ color: theme.labelColor, borderColor: theme.labelColor }}>
      {badge}
    </span>
  ) : null;

  if (look.align === 'center') {
    const mark = <LogoMark theme={theme} iconKey={iconKey} logoUrl={logoUrl} name={name} size={id === 'deco-arch' ? 'size-11' : 'size-12'} />;
    return (
      <div className="relative z-10 flex flex-col items-center gap-2 text-center">
        {id === 'deco-arch' ? <DecoArch theme={theme}>{mark}</DecoArch> : mark}
        <div className="flex min-w-0 max-w-full flex-col items-center gap-0.5">
          {title}
          {category}
        </div>
        {badgeEl}
      </div>
    );
  }

  return (
    <div className={`relative z-10 flex items-center justify-between gap-3 ${look.identity ?? ''}`}>
      <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
        <LogoMark theme={theme} iconKey={iconKey} logoUrl={logoUrl} name={name} />
        <div className="min-w-0">
          {title}
          {id === 'chalkboard' ? <ChalkUnderline color={theme.labelColor} /> : null}
          {category}
        </div>
      </div>
      {badgeEl}
    </div>
  );
}

/* ------------------------------------------------------------------ dividers */

function CardDivider({ theme, body, compact = false }: { theme: ResolvedCardTheme; body: CardBodyColors; compact?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const { primaryColor: base, labelColor: accent, foregroundColor: ink } = theme;
  switch (lookId(theme)) {
    case 'kraft-punch':
      return (
        <div className="relative z-10 mx-4 border-t-2 border-dashed" style={{ borderColor: `color-mix(in srgb, ${ink} 30%, transparent)` }} aria-hidden="true" />
      );

    case 'zellige': {
      const h = compact ? 18 : 28;
      const c = h / 2;
      return (
        <svg className="relative z-10 block w-full" height={h} aria-hidden="true">
          <defs>
            <pattern id={`tile-${uid}`} width={h} height={h} patternUnits="userSpaceOnUse">
              <rect width={h} height={h} fill="#FFFFFF" />
              <polygon points={starPoints(c, c, h * 0.42, h * 0.3, 8)} fill={base} />
              <circle cx={c} cy={c} r={h * 0.1} fill={accent} />
              {[
                [0, 0],
                [h, 0],
                [0, h],
                [h, h],
              ].map(([x, y]) => (
                <polygon key={`${x}-${y}`} points={`${x},${y! - h * 0.16} ${x! + h * 0.16},${y} ${x},${y! + h * 0.16} ${x! - h * 0.16},${y}`} fill={`color-mix(in srgb, ${base} 40%, #FFFFFF)`} />
              ))}
            </pattern>
          </defs>
          <rect width="100%" height={h} fill={`url(#tile-${uid})`} />
          <rect width="100%" height="1.5" fill={accent} />
          <rect y={h - 1.5} width="100%" height="1.5" fill={accent} />
        </svg>
      );
    }

    case 'awning': {
      const w = compact ? 12 : 18;
      const stripe = compact ? 12 : 22;
      const r = w / 2;
      return (
        <svg className="relative z-10 block w-full" height={stripe + r + 2} style={{ backgroundColor: body.background, filter: 'drop-shadow(0 3px 2px rgb(0 0 0 / 0.18))' }} aria-hidden="true">
          <defs>
            <pattern id={`awn-${uid}`} width={w * 2} height={stripe + r + 2} patternUnits="userSpaceOnUse">
              <rect width={w} height={stripe} fill={base} />
              <circle cx={r} cy={stripe} r={r} fill={base} />
              <rect x={w} width={w} height={stripe} fill={ink} />
              <circle cx={w + r} cy={stripe} r={r} fill={ink} />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#awn-${uid})`} />
        </svg>
      );
    }

    case 'chalkboard':
      return (
        <svg viewBox="0 0 300 10" preserveAspectRatio="none" className="relative z-10 mx-4 block h-2.5 w-[calc(100%-2rem)]" aria-hidden="true">
          <path d="M2 6 C40 3, 70 8, 110 5 S190 3, 230 6 S280 4, 298 5" fill="none" stroke={ink} strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" strokeDasharray="38 3 22 2" />
        </svg>
      );

    case 'bauhaus':
      return <div className="relative z-10 h-2" style={{ backgroundColor: ink }} aria-hidden="true" />;

    case 'riso':
      return (
        <div className="relative z-10 mx-4 h-2" aria-hidden="true">
          <div className="absolute inset-x-0 top-0 h-[1.5px]" style={{ backgroundColor: ink }} />
          <div className="absolute inset-x-0 top-[3px] h-[1.5px] translate-x-0.5 opacity-70" style={{ backgroundColor: accent }} />
        </div>
      );

    case 'receipt':
      return <div className="relative z-10 mx-4 border-t-2 border-dashed" style={{ borderColor: `color-mix(in srgb, ${ink} 40%, transparent)` }} aria-hidden="true" />;

    case 'deco-arch':
      return (
        <div className="relative z-10 flex items-center gap-2 px-6" aria-hidden="true">
          <div className="h-px flex-1" style={{ backgroundColor: `color-mix(in srgb, ${accent} 55%, transparent)` }} />
          <svg viewBox="0 0 40 12" className="h-3 w-10" aria-hidden="true">
            <polyline points="0,11 8,11 8,7 14,7 14,3 26,3 26,7 32,7 32,11 40,11" fill="none" stroke={accent} strokeWidth="1.4" />
          </svg>
          <div className="h-px flex-1" style={{ backgroundColor: `color-mix(in srgb, ${accent} 55%, transparent)` }} />
        </div>
      );

    case 'terrazzo':
      return <div className="relative z-10 mx-5 h-px" style={{ backgroundColor: `color-mix(in srgb, ${ink} 18%, transparent)` }} aria-hidden="true" />;
  }
}

/* ------------------------------------------------------------------ stamps */

function StampIcon({
  shape,
  filled,
  index,
  accent,
  sizeClass,
}: {
  shape: Exclude<StampShape, 'tally'>;
  filled: boolean;
  index: number;
  accent: string;
  sizeClass: string;
}) {
  const uid = useId().replace(/:/g, '');
  const fgOnAccent = onAccent(accent);
  const emptyStroke = 'color-mix(in srgb, currentColor 34%, transparent)';
  const emptyFill = 'color-mix(in srgb, currentColor 5%, transparent)';
  const fill = filled ? accent : emptyFill;
  const stroke = filled ? accent : emptyStroke;

  switch (shape) {
    case 'ink':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} style={{ transform: `rotate(${((index * 7) % 25) - 12}deg)` }} aria-hidden="true">
          {filled ? (
            <>
              <path d={roughCircle(index + 1)} fill={`color-mix(in srgb, ${accent} 14%, transparent)`} stroke={accent} strokeWidth="2.2" strokeLinejoin="round" opacity="0.92" />
              <path d="M7.6 12.6l3 3 5.8-6.6" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" opacity="0.9" />
            </>
          ) : (
            <circle cx="12" cy="12" r="9.4" fill="none" stroke={emptyStroke} strokeWidth="1.3" strokeDasharray="2.5 2.5" />
          )}
        </svg>
      );

    case 'star':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <polygon points={starPoints(12, 12, 11, 8, 8)} fill={fill} stroke={stroke} strokeWidth="1.4" strokeLinejoin="round" />
          {filled ? <circle cx="12" cy="12" r="2.8" fill={fgOnAccent} /> : null}
        </svg>
      );

    case 'rosette':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          {filled ? (
            <>
              {Array.from({ length: 10 }, (_, k) => {
                const a = (2 * Math.PI * k) / 10;
                return <circle key={k} cx={12 + 7.6 * Math.cos(a)} cy={12 + 7.6 * Math.sin(a)} r="3.4" fill={accent} />;
              })}
              <circle cx="12" cy="12" r="7.8" fill={accent} />
              <circle cx="12" cy="12" r="4.4" fill="none" stroke={fgOnAccent} strokeWidth="1.2" strokeDasharray="1.6 1.4" />
            </>
          ) : (
            <circle cx="12" cy="12" r="9.6" fill={emptyFill} stroke={emptyStroke} strokeWidth="1.4" strokeDasharray="3 2" />
          )}
        </svg>
      );

    case 'geometric': {
      const kind = index % 3;
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          {kind === 0 ? <circle cx="12" cy="12" r="9.5" fill={fill} stroke={stroke} strokeWidth="2" /> : null}
          {kind === 1 ? <rect x="3" y="3" width="18" height="18" fill={fill} stroke={stroke} strokeWidth="2" /> : null}
          {kind === 2 ? <polygon points="12,2.5 21.8,20.5 2.2,20.5" fill={fill} stroke={stroke} strokeWidth="2" strokeLinejoin="miter" /> : null}
        </svg>
      );
    }

    case 'halftone':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <defs>
            <pattern id={`hs-${uid}`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(20)">
              <circle cx="1.5" cy="1.5" r="1.05" fill={accent} />
            </pattern>
          </defs>
          {filled ? (
            <>
              <circle cx="11.2" cy="11.2" r="9.4" fill={`url(#hs-${uid})`} />
              <circle cx="12.8" cy="12.8" r="9.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </>
          ) : (
            <circle cx="12" cy="12" r="9.4" fill="none" stroke={emptyStroke} strokeWidth="1.3" />
          )}
        </svg>
      );

    case 'box':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" fill={filled ? accent : 'none'} stroke={filled ? accent : emptyStroke} strokeWidth="1.8" />
          {filled ? <path d="M7.5 7.5l9 9M16.5 7.5l-9 9" stroke={fgOnAccent} strokeWidth="2" strokeLinecap="square" /> : null}
        </svg>
      );

    case 'fan':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <path d="M1.5 19 A10.5 10.5 0 0 1 22.5 19 Z" fill={filled ? accent : emptyFill} stroke={stroke} strokeWidth="1.3" strokeLinejoin="round" />
          {[30, 60, 90, 120, 150].map((deg) => {
            const a = (Math.PI * (180 + deg)) / 180;
            return <line key={deg} x1="12" y1="19" x2={12 + 9 * Math.cos(a)} y2={19 + 9 * Math.sin(a)} stroke={filled ? fgOnAccent : emptyStroke} strokeWidth="0.9" strokeOpacity={filled ? 0.75 : 1} />;
          })}
        </svg>
      );

    case 'pebble':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} style={{ transform: `rotate(${(index * 61) % 360}deg)` }} aria-hidden="true">
          <path d={PEBBLES[index % PEBBLES.length]} fill={fill} stroke={stroke} strokeWidth="1.4" />
          {filled ? <ellipse cx="9" cy="9" rx="2.6" ry="1.5" fill="#FFFFFF" opacity="0.35" /> : null}
        </svg>
      );
  }
}

/** Chalk tallies: four strokes and a slash per group of five. */
function TallyGroups({ earned, required, accent }: { earned: number; required: number; accent: string }) {
  const groups = Math.ceil(required / 5);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-hidden="true">
      {Array.from({ length: groups }, (_, g) => {
        const strokes = Math.min(5, required - g * 5);
        return (
          <span key={g} data-tally-group className="inline-flex">
            <svg viewBox="0 0 36 28" className="h-9 w-12">
              {Array.from({ length: strokes }, (_, j) => {
                const n = g * 5 + j;
                const on = n < earned;
                const style = { stroke: on ? accent : 'currentColor', strokeOpacity: on ? 1 : 0.22 };
                return j < 4 ? (
                  <line key={j} x1={6 + j * 7} y1={3 + (j % 2)} x2={5 + j * 7 + (j % 2)} y2={25} strokeWidth="2.4" strokeLinecap="round" strokeDasharray={on ? undefined : '3 3'} style={style} />
                ) : (
                  <line key={j} x1="1.5" y1="21" x2="34" y2="7" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={on ? undefined : '3 3'} style={style} />
                );
              })}
            </svg>
          </span>
        );
      })}
    </div>
  );
}

/** Stamps / progress display styled to match the card theme's geometry. `theme.labelColor` is the accent. */
export function ThemedProgress({ earned, required, label, theme }: { earned: number; required: number; label: string; theme: ResolvedCardTheme }) {
  const look = LOOKS[lookId(theme)];
  const accent = theme.labelColor;
  const pct = required > 0 ? Math.min(100, Math.round((earned / required) * 100)) : 0;
  const rewardReady = required > 0 && earned >= required;
  const shape = theme.id === 'custom' ? DEFAULT_CARD_THEME.stampShape : theme.stampShape;

  let marks: ReactNode;
  if (required > 20) {
    marks = (
      <div className={`h-3 w-full overflow-hidden bg-current/15 ${look.bar}`} aria-hidden="true">
        <div className={`h-full transition-all duration-500 ${look.bar}`} style={{ width: `${pct}%`, backgroundColor: accent }} />
      </div>
    );
  } else if (shape === 'tally') {
    marks = <TallyGroups earned={earned} required={required} accent={accent} />;
  } else {
    marks = (
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" aria-hidden="true">
        {Array.from({ length: required }, (_, i) => (
          <span key={i} className="inline-flex">
            <StampIcon shape={shape} filled={i < earned} index={i} accent={accent} sizeClass={look.stampSize} />
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      {marks}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium" role="status">
          {label}
        </p>
        {rewardReady ? (
          <span className={`px-2 py-0.5 text-[11px] font-bold ${look.bar === 'rounded-none' ? '' : 'rounded-full'}`} style={{ backgroundColor: accent, color: onAccent(accent) }}>
            ★ 100%
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ QR + member code */

function QrDock({ theme, body, children }: { theme: ResolvedCardTheme; body: CardBodyColors; children: ReactNode }) {
  const id = lookId(theme);
  const { accent, ink } = body;
  let frame = 'rounded-xl';
  let style: CSSProperties | undefined;
  let extra: ReactNode = null;
  switch (id) {
    case 'kraft-punch':
      frame = 'rounded-sm border-2 border-dashed';
      style = { borderColor: `color-mix(in srgb, ${ink} 30%, transparent)` };
      break;
    case 'zellige':
      frame = 'rounded-lg ring-2 ring-offset-4';
      style = { ['--tw-ring-color' as string]: accent, ['--tw-ring-offset-color' as string]: body.background };
      break;
    case 'awning':
      frame = 'rounded-2xl border-2';
      style = { borderColor: accent };
      break;
    case 'chalkboard':
      frame = 'rounded-sm';
      extra = <span className="absolute -top-2.5 start-1/2 h-5 w-16 -translate-x-1/2 -rotate-3 rtl:translate-x-1/2" style={{ backgroundColor: `color-mix(in srgb, ${theme.labelColor} 55%, #FFFFFF)`, opacity: 0.85 }} aria-hidden="true" />;
      break;
    case 'bauhaus':
      frame = 'rounded-none border-[3px]';
      style = { borderColor: ink, boxShadow: `6px 6px 0 ${accent}` };
      break;
    case 'riso':
      frame = 'rounded-lg border-[1.5px]';
      style = { borderColor: ink, boxShadow: `3px 3px 0 color-mix(in srgb, ${accent} 60%, transparent)` };
      break;
    case 'receipt':
      frame = 'rounded-none';
      break;
    case 'deco-arch':
      frame = 'rounded-t-full rounded-b-md border-[1.5px] pt-12';
      style = { borderColor: accent, outline: `1px solid color-mix(in srgb, ${accent} 40%, transparent)`, outlineOffset: '4px' };
      break;
    case 'terrazzo':
      frame = 'rounded-[1.25rem] shadow-sm';
      break;
  }
  const inner = id === 'deco-arch' ? 'rounded-md' : frame.includes('rounded-none') ? 'rounded-none' : 'rounded-lg';
  return (
    <div className="relative flex flex-col items-center">
      <div className={`relative w-full max-w-[260px] p-1.5 ${frame}`} style={style}>
        {extra}
        <div className={`w-full bg-white p-3 text-black ${inner}`}>{children}</div>
      </div>
    </div>
  );
}

function MemberCode({ theme, body, label, code }: { theme: ResolvedCardTheme; body: CardBodyColors; label: string; code: string }) {
  const style = LOOKS[lookId(theme)].code;
  const value = (
    <span className="font-mono text-sm font-bold tracking-[0.16em]" dir="ltr" style={{ color: body.accent }}>
      {code}
    </span>
  );
  switch (style) {
    case 'leader':
      return (
        <p className="flex items-baseline gap-2 text-xs">
          <span className="shrink-0 opacity-75">{label}</span>
          <span className="min-w-4 flex-1 border-b-2 border-dotted border-current/35" aria-hidden="true" />
          {value}
        </p>
      );
    case 'stamp':
      return (
        <div className="flex justify-center">
          <p className="inline-flex -rotate-2 items-center gap-2 rounded-sm border-2 px-3 py-1.5 text-xs" style={{ borderColor: body.accent }}>
            <span className="opacity-80">{label}</span>
            {value}
          </p>
        </div>
      );
    case 'rule':
      return (
        <div className="flex items-center gap-3 text-xs">
          <span className="h-px flex-1 bg-current/25" aria-hidden="true" />
          <span className="opacity-75">{label}</span>
          {value}
          <span className="h-px flex-1 bg-current/25" aria-hidden="true" />
        </div>
      );
    case 'block':
      return (
        <p className="flex items-stretch text-xs">
          <span className="flex items-center px-2.5 py-1.5 font-bold" style={{ backgroundColor: body.ink, color: body.background }}>
            {label}
          </span>
          <span className="flex items-center border-2 px-2.5" style={{ borderColor: body.ink }}>
            {value}
          </span>
        </p>
      );
    default:
      return (
        <div className="flex justify-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-current/15 bg-current/[0.06] px-3.5 py-1.5 text-xs">
            <span className="opacity-75">{label}</span>
            {value}
          </p>
        </div>
      );
  }
}

/* ------------------------------------------------------------------ frames */

/** Torn till-roll edge: a strip of triangles in the card colour. */
function ZigzagEdge({ color, side }: { color: string; side: 'top' | 'bottom' }) {
  return (
    <div
      className={`h-2 w-full ${side === 'bottom' ? 'rotate-180' : ''}`}
      style={{
        backgroundImage: `linear-gradient(-45deg, ${color} 5.5px, transparent 0), linear-gradient(45deg, ${color} 5.5px, transparent 0)`,
        backgroundSize: '11px 11px',
        backgroundPosition: 'left bottom',
        backgroundRepeat: 'repeat-x',
      }}
      aria-hidden="true"
    />
  );
}

/** Outer card: shadow wrapper (drop-shadow survives the punch-hole mask), frame, surface texture. */
function CardFrame({ theme, compact = false, className = '', children }: { theme: ResolvedCardTheme; compact?: boolean; className?: string; children: ReactNode }) {
  const id = lookId(theme);
  const look = LOOKS[id];
  const body = cardBodyColors(theme);
  const card = (
    <div data-card-theme={theme.id} className={`relative overflow-hidden ${look.frame} ${look.bodyFont ?? ''} ${className}`} style={{ backgroundColor: body.background, color: body.ink, ...look.frameStyle?.(theme) }}>
      <CardSurface theme={theme} />
      {children}
    </div>
  );
  return (
    <div className="relative" style={{ filter: compact ? 'drop-shadow(0 2px 4px rgb(0 0 0 / 0.16))' : 'drop-shadow(0 10px 18px rgb(0 0 0 / 0.2))' }}>
      {id === 'receipt' ? <ZigzagEdge color={body.background} side="top" /> : null}
      {card}
      {id === 'receipt' ? <ZigzagEdge color={body.background} side="bottom" /> : null}
    </div>
  );
}

function headerStyle(theme: ResolvedCardTheme): CSSProperties {
  const body = cardBodyColors(theme);
  // Base-coloured bodies share the frame colour, so the header stays transparent over the surface texture.
  return LOOKS[lookId(theme)].paper ? { backgroundColor: theme.primaryColor, color: theme.foregroundColor } : { color: body.ink };
}

/* ------------------------------------------------------------------ public components */

/** Header banner only: theme surface, artwork, logo/icon and title treatment. */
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
  return (
    <CardFrame theme={theme}>
      <div className="relative p-4 sm:p-5" style={headerStyle(theme)}>
        <HeaderArt theme={theme} />
        <CardIdentity theme={theme} name={name} categoryName={categoryName} iconKey={iconKey} logoUrl={logoUrl} badge={badge} />
      </div>
    </CardFrame>
  );
}

/**
 * Full themed loyalty card: header, the theme's divider, QR, member code and stamps.
 * Shared 1:1 between the customer card (CardHome) and the Settings preview.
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
  const id = lookId(theme);
  const body = cardBodyColors(theme);
  const centered = LOOKS[id].align === 'center';

  return (
    <CardFrame theme={theme}>
      <div className={`relative p-4 sm:p-5 ${id === 'deco-arch' ? 'pt-6 sm:pt-7' : ''}`} style={headerStyle(theme)}>
        <HeaderArt theme={theme} />
        <CardIdentity theme={theme} name={businessName} categoryName={categoryName} iconKey={iconKey} logoUrl={logoUrl} />
      </div>

      <CardDivider theme={theme} body={body} />

      <div className={`relative z-10 flex flex-col gap-3.5 p-4 sm:gap-4 sm:p-5 ${centered ? 'text-center' : ''}`}>
        {greeting ? <p className={`text-base font-medium ${id === 'chalkboard' ? `${CHALK} text-lg` : id === 'deco-arch' ? SERIF : ''}`}>{greeting}</p> : null}
        {statusSlot}
        {qrSlot ? (
          <QrDock theme={theme} body={body}>
            {qrSlot}
          </QrDock>
        ) : null}

        <MemberCode theme={theme} body={body} label={memberCodeLabel} code={memberCode} />

        {progress ? (
          <div className={`flex flex-col gap-2 pt-4 text-start ${id === 'receipt' ? 'border-t-2 border-dashed border-current/30' : 'border-t border-current/15'}`}>
            <ThemedProgress earned={progress.earned} required={progress.required} label={progress.label} theme={{ ...theme, labelColor: body.accent }} />
            {remainingText ? (
              <p className="text-sm font-semibold" style={{ color: body.accent }}>
                {remainingText}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </CardFrame>
  );
}

/** Miniature of the real card structure, for the theme picker in Settings. */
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
  const look = LOOKS[theme.id];
  const body = cardBodyColors(resolved);
  const centered = look.align === 'center';

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`group relative flex cursor-pointer flex-col rounded-2xl p-2 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${
        selected ? 'bg-brand-50 ring-2 ring-brand-600 dark:bg-white/5 dark:ring-accent-cyan' : 'ring-1 ring-transparent hover:ring-charcoal/15 dark:hover:ring-white/15'
      }`}
    >
      <CardFrame theme={resolved} compact>
        <div className={`relative px-3 pb-2.5 pt-3 ${centered ? 'text-center' : ''} ${look.identity === 'pe-24' ? 'pe-14' : look.identity === 'pe-20' ? 'pe-12' : ''}`} style={headerStyle(resolved)}>
          <HeaderArt theme={resolved} compact />
          <p className={`relative z-10 truncate text-sm font-bold leading-tight ${look.title.replace(/text-(xl|2xl|lg)/g, '')}`} style={look.titleStyle?.(resolved)}>
            {displayName ?? theme.name}
          </p>
        </div>
        <CardDivider theme={resolved} body={body} compact />
        <div className={`relative z-10 flex items-center gap-1 px-3 pb-3 pt-2.5 ${centered ? 'justify-center' : ''}`}>
          {theme.stampShape === 'tally' ? (
            <TallyGroups earned={3} required={5} accent={body.accent} />
          ) : (
            [0, 1, 2, 3, 4].map((i) => <StampIcon key={i} shape={theme.stampShape as Exclude<StampShape, 'tally'>} filled={i < 3} index={i} accent={body.accent} sizeClass="size-4" />)
          )}
        </div>
      </CardFrame>
      <span className="mt-2 truncate px-1 text-xs text-neutral-600 dark:text-neutral-300">{displayTagline ?? theme.tagline}</span>
    </button>
  );
}
