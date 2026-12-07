import { useId, type CSSProperties, type ReactNode } from 'react';
import { CategoryIcon } from '../category-icons.js';
import { rand, starPoints } from './geometry.js';
import { motifOf } from './motifs/index.js';
import { readable, type LayoutId, type ResolvedCardTheme } from './specs.js';

/**
 * Card layout kit (ADR 0021): each layout owns the card's frame, surface texture, header art,
 * divider, QR frame and member-code style. Motif packs plug trade artwork into three slots:
 * `surface`, `header` and `band` (the divider fill).
 */


type MemberCodeStyle = 'pill' | 'leader' | 'stamp' | 'rule' | 'block';

export interface Layout {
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
  /** Header, divider and body paint their own backgrounds so the divider can cut real notches (ticket). */
  detached?: boolean;
}

export const CHALK = 'lp-font-chalk';
export const SERIF = 'font-serif rtl:font-sans';
const MONO = 'font-mono rtl:font-sans';

export const LAYOUTS: Record<LayoutId, Layout> = {
  'kraft': {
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
  'tile-band': {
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
  'awning': {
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
  'chalkboard': {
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
  'bauhaus': {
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
  'riso': {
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
  'receipt': {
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
  'terrazzo': {
    frame: 'rounded-[1.75rem]',
    align: 'start',
    title: 'text-xl font-semibold tracking-tight',
    logo: 'rounded-2xl',
    logoStyle: (t) => ({ color: t.labelColor, backgroundColor: `color-mix(in srgb, #FFFFFF 55%, ${t.primaryColor})` }),
    stampSize: 'size-8',
    code: 'pill',
    bar: 'rounded-full',
  },
  ticket: {
    frame: 'rounded-2xl',
    detached: true,
    align: 'start',
    title: 'text-xl font-bold tracking-tight',
    logo: 'rounded-full border-2 border-dashed',
    logoStyle: (t) => ({ borderColor: `color-mix(in srgb, ${t.foregroundColor} 45%, transparent)`, color: t.labelColor }),
    stampSize: 'size-7',
    code: 'leader',
    bar: 'rounded-full',
  },
  label: {
    frame: 'rounded-lg',
    align: 'center',
    title: `${SERIF} max-w-full rounded-[999px] border-[1.5px] px-5 py-1 text-lg font-bold`,
    logo: 'rounded-full border',
    logoStyle: (t) => ({ borderColor: t.labelColor, color: t.labelColor }),
    stampSize: 'size-7',
    code: 'rule',
    bar: 'rounded-full',
  },
  enamel: {
    frame: 'rounded-[1.25rem] border-[6px]',
    frameStyle: (t) => ({ borderColor: t.labelColor, boxShadow: `inset 0 0 0 2px color-mix(in srgb, ${t.foregroundColor} 14%, transparent)` }),
    align: 'start',
    title: 'text-2xl font-extrabold leading-tight tracking-tight',
    logo: 'rounded-full',
    logoStyle: (t) => ({ backgroundColor: t.labelColor, color: t.primaryColor }),
    stampSize: 'size-7',
    code: 'pill',
    bar: 'rounded-full',
  },
  stencil: {
    frame: 'rounded-sm',
    align: 'start',
    title: 'lp-stencil text-2xl font-black uppercase tracking-[0.1em] rtl:normal-case rtl:tracking-normal',
    logo: 'rounded-none border-2',
    logoStyle: (t) => ({ borderColor: t.labelColor, color: t.labelColor }),
    stampSize: 'size-7',
    code: 'block',
    bar: 'rounded-none',
  },
  sticker: {
    frame: 'rounded-[2rem]',
    frameStyle: () => ({ boxShadow: '0 0 0 5px #FFFFFF' }),
    align: 'start',
    title: 'text-xl font-extrabold tracking-tight',
    logo: 'rounded-full ring-4 ring-white',
    logoStyle: (t) => ({ backgroundColor: t.labelColor, color: t.primaryColor }),
    stampSize: 'size-8',
    code: 'pill',
    bar: 'rounded-full',
  },
  'hang-tag': {
    frame: 'lp-hang-tag rounded-lg',
    align: 'start',
    title: `${SERIF} text-xl font-semibold leading-tight`,
    identity: 'pe-10',
    logo: 'rounded-full border',
    logoStyle: (t) => ({ borderColor: t.labelColor, color: t.labelColor }),
    stampSize: 'size-7',
    code: 'rule',
    bar: 'rounded-full',
  },
};

export const layoutOf = (theme: ResolvedCardTheme): LayoutId => theme.layout;

export interface CardBodyColors {
  background: string;
  ink: string;
  accent: string;
}

/** Colours of the lower card body: always WCAG-AA readable, whatever hexes the business picked. */
export function cardBodyColors(theme: ResolvedCardTheme): CardBodyColors {
  const paper = LAYOUTS[layoutOf(theme)].paper;
  if (paper) {
    const ink = readable(paper.bg, [paper.ink]);
    const preferred = paper.accentFrom === 'primary' ? [theme.primaryColor, theme.labelColor] : [theme.labelColor, theme.primaryColor];
    return { background: paper.bg, ink, accent: readable(paper.bg, [...preferred, theme.foregroundColor, ink]) };
  }
  const ink = readable(theme.primaryColor, [theme.foregroundColor]);
  return { background: theme.primaryColor, ink, accent: readable(theme.primaryColor, [theme.labelColor, ink]) };
}



/* ------------------------------------------------------------------ whole-card surfaces */

/** Texture that runs under header and body alike (paper fibre, chalk dust, stone chips). */
function LayoutSurface({ theme }: { theme: ResolvedCardTheme }) {
  const uid = useId().replace(/:/g, '');
  switch (layoutOf(theme)) {
    case 'kraft':
    case 'riso':
      return (
        <svg className="pointer-events-none absolute inset-0 size-full opacity-[0.32] mix-blend-multiply" aria-hidden="true">
          <filter id={`grain-${uid}`}>
            <feTurbulence type="fractalNoise" baseFrequency={layoutOf(theme) === 'riso' ? '1.1' : '0.75'} numOctaves="2" stitchTiles="stitch" />
            <feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.15  0 0 0 0 0.07  0 0 0 0.6 0" />
          </filter>
          <rect width="100%" height="100%" filter={`url(#grain-${uid})`} />
        </svg>
      );
    case 'hang-tag':
      return <TagEyelet theme={theme} />;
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
    case 'label':
      return (
        <>
          <div className="pointer-events-none absolute inset-2 rounded-md border-2 opacity-70" style={{ borderColor: theme.foregroundColor }} aria-hidden="true" />
          <div className="pointer-events-none absolute inset-[13px] rounded-sm border opacity-40" style={{ borderColor: theme.foregroundColor }} aria-hidden="true" />
        </>
      );
    case 'enamel':
      return (
        <>
          <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: 'linear-gradient(180deg, rgb(255 255 255 / 0.14), transparent 38%)' }} aria-hidden="true" />
          {['start-2 top-2', 'end-2 top-2', 'start-2 bottom-2', 'end-2 bottom-2'].map((pos) => (
            <span
              key={pos}
              className={`pointer-events-none absolute size-2 rounded-full ${pos}`}
              style={{ backgroundColor: `color-mix(in srgb, ${theme.foregroundColor} 35%, ${theme.primaryColor})`, boxShadow: 'inset -1px -1px 0 rgb(0 0 0 / 0.25)' }}
              aria-hidden="true"
            />
          ))}
        </>
      );
    case 'stencil':
      return (
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{ backgroundImage: `repeating-linear-gradient(0deg, ${theme.foregroundColor} 0 1px, transparent 1px 4px)` }}
          aria-hidden="true"
        />
      );
    case 'sticker':
      return <span className="lp-peel pointer-events-none absolute bottom-0 end-0 size-12" aria-hidden="true" />;
    default:
      return null;
  }
}

/** Stone chips on a jittered grid, so they spread evenly like real terrazzo rather than clumping. */
/** Hang-tag eyelet: a reinforced ring around the punched hole (a mask on the frame) and a short loop of string. */
function TagEyelet({ theme }: { theme: ResolvedCardTheme }) {
  return (
    <>
      <svg viewBox="0 0 40 40" className="pointer-events-none absolute top-0 size-10 rtl:-scale-x-100" style={{ insetInlineEnd: 0 }} aria-hidden="true">
        <path d="M13 27 C18 18, 26 22, 38 12" fill="none" stroke={theme.foregroundColor} strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      <span
        className="pointer-events-none absolute size-[1.15rem] rounded-full border-[2.5px]"
        style={{ insetInlineEnd: '1.175rem', top: '1.175rem', borderColor: `color-mix(in srgb, ${theme.labelColor} 70%, #FFFFFF)` }}
        aria-hidden="true"
      />
    </>
  );
}

export function TerrazzoChips({ theme, cols, rows }: { theme: ResolvedCardTheme; cols: number; rows: number }) {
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

function LayoutHeaderArt({ theme, compact = false }: { theme: ResolvedCardTheme; compact?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const { labelColor: accent, foregroundColor: ink } = theme;
  switch (layoutOf(theme)) {
    case 'kraft':
      // Reinforcement ring around the punched hole (the hole itself is a mask on the frame).
      return (
        <span
          className="pointer-events-none absolute size-[1.3rem] rounded-full border-2"
          style={{ insetInlineEnd: '0.725rem', top: '0.725rem', borderColor: `color-mix(in srgb, ${ink} 35%, transparent)` }}
          aria-hidden="true"
        />
      );
    case 'tile-band':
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
export function DecoArch({ theme, children }: { theme: ResolvedCardTheme; children: ReactNode }) {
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

export function LogoMark({ theme, iconKey, logoUrl, name, size = 'size-12' }: { theme: ResolvedCardTheme; iconKey: string; logoUrl?: string | null | undefined; name: string; size?: string }) {
  const look = LAYOUTS[layoutOf(theme)];
  if (logoUrl) return <img src={logoUrl} alt={name} className={`${size} shrink-0 bg-white object-cover ${look.logo}`} style={look.logoStyle(theme)} />;
  return (
    <div className={`flex ${size} shrink-0 items-center justify-center ${look.logo}`} style={look.logoStyle(theme)}>
      <CategoryIcon iconKey={iconKey} className="size-6" />
    </div>
  );
}

export function ChalkUnderline({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 120 8" preserveAspectRatio="none" className="mt-0.5 h-2 w-28" aria-hidden="true">
      <path d="M2 5 C20 2, 34 7, 52 4 S88 2, 118 5" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.85" />
    </svg>
  );
}

export function CardIdentity({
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
  const id = layoutOf(theme);
  const look = LAYOUTS[id];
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

function LayoutDivider({ theme, body, compact = false }: { theme: ResolvedCardTheme; body: CardBodyColors; compact?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const { primaryColor: base, labelColor: accent, foregroundColor: ink } = theme;
  switch (layoutOf(theme)) {
    case 'kraft':
      return (
        <div className="relative z-10 mx-4 border-t-2 border-dashed" style={{ borderColor: `color-mix(in srgb, ${ink} 30%, transparent)` }} aria-hidden="true" />
      );

    case 'tile-band': {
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

    case 'ticket':
      return (
        <div className="lp-ticket-notch relative z-10 h-5" style={{ backgroundColor: body.background }} aria-hidden="true">
          <div className="absolute inset-x-5 top-1/2 border-t-2 border-dashed" style={{ borderColor: `color-mix(in srgb, ${body.ink} 30%, transparent)` }} />
        </div>
      );

    case 'label':
      return (
        <div className="relative z-10 flex items-center gap-2 px-7" aria-hidden="true">
          <div className="h-px flex-1 opacity-50" style={{ backgroundColor: ink }} />
          <svg viewBox="0 0 16 16" className="size-2.5" aria-hidden="true">
            <polygon points="8,1 15,8 8,15 1,8" fill={accent} />
          </svg>
          <div className="h-px flex-1 opacity-50" style={{ backgroundColor: ink }} />
        </div>
      );

    case 'enamel':
      return <div className="relative z-10 mx-4 h-1.5 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />;

    case 'stencil':
      return (
        <div
          className="relative z-10 h-3"
          style={{ backgroundImage: `repeating-linear-gradient(-45deg, ${accent} 0 8px, ${base} 8px 16px)` }}
          aria-hidden="true"
        />
      );

    case 'hang-tag':
      return (
        <div className="relative z-10 mx-5 space-y-[3px]" aria-hidden="true">
          <div className="h-px" style={{ backgroundColor: `color-mix(in srgb, ${ink} 30%, transparent)` }} />
          <div className="h-px" style={{ backgroundColor: `color-mix(in srgb, ${accent} 60%, transparent)` }} />
        </div>
      );

    case 'sticker':
      return <div className="relative z-10 mx-5 border-t-[3px] border-dotted" style={{ borderColor: `color-mix(in srgb, ${ink} 35%, transparent)` }} aria-hidden="true" />;
  }
}

/* ------------------------------------------------------------------ QR + member code */

export function QrDock({ theme, body, children }: { theme: ResolvedCardTheme; body: CardBodyColors; children: ReactNode }) {
  const id = layoutOf(theme);
  const { accent, ink } = body;
  let frame = 'rounded-xl';
  let style: CSSProperties | undefined;
  let extra: ReactNode = null;
  switch (id) {
    case 'kraft':
      frame = 'rounded-sm border-2 border-dashed';
      style = { borderColor: `color-mix(in srgb, ${ink} 30%, transparent)` };
      break;
    case 'tile-band':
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
    case 'ticket':
      frame = 'rounded-lg border-2 border-dashed';
      style = { borderColor: `color-mix(in srgb, ${ink} 30%, transparent)` };
      break;
    case 'label':
      frame = 'rounded-md border-[1.5px]';
      style = { borderColor: ink, outline: `1px solid color-mix(in srgb, ${ink} 45%, transparent)`, outlineOffset: '3px' };
      break;
    case 'enamel':
      frame = 'rounded-2xl border-4';
      style = { borderColor: accent };
      break;
    case 'stencil':
      frame = 'rounded-none border-2';
      style = { borderColor: ink };
      break;
    case 'sticker':
      frame = 'rounded-[1.6rem] bg-white shadow-sm';
      break;
    case 'hang-tag':
      frame = 'rounded-md border';
      style = { borderColor: `color-mix(in srgb, ${ink} 28%, transparent)` };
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

export function MemberCode({ theme, body, label, code }: { theme: ResolvedCardTheme; body: CardBodyColors; label: string; code: string }) {
  const style = LAYOUTS[layoutOf(theme)].code;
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
export function ZigzagEdge({ color, side }: { color: string; side: 'top' | 'bottom' }) {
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
export function CardFrame({ theme, compact = false, className = '', children }: { theme: ResolvedCardTheme; compact?: boolean; className?: string; children: ReactNode }) {
  const id = layoutOf(theme);
  const look = LAYOUTS[id];
  const body = cardBodyColors(theme);
  const card = (
    <div data-card-theme={theme.id} className={`relative overflow-hidden ${look.frame} ${look.bodyFont ?? ''} ${className}`} style={{ backgroundColor: look.detached ? 'transparent' : body.background, color: body.ink, ...look.frameStyle?.(theme) }}>
      <CardSurface theme={theme} compact={compact} />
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

export function headerStyle(theme: ResolvedCardTheme): CSSProperties {
  const body = cardBodyColors(theme);
  // Base-coloured bodies share the frame colour, so the header stays transparent over the surface texture.
  const look = LAYOUTS[layoutOf(theme)];
  if (look.paper || look.detached) return { backgroundColor: theme.primaryColor, color: look.paper ? theme.foregroundColor : body.ink };
  return { color: body.ink };
}

/* ------------------------------------------------------------------ motif slots */

/** Whole-card texture: the layout's own, with the motif's `surface` art on top. */
export function CardSurface({ theme, compact = false }: { theme: ResolvedCardTheme; compact?: boolean }) {
  const Surface = motifOf(theme)?.surface;
  return (
    <>
      <LayoutSurface theme={theme} />
      {Surface ? <Surface theme={theme} compact={compact} /> : null}
    </>
  );
}

/** Header artwork: the motif's `header` replaces the layout's default art. */
export function HeaderArt({ theme, compact = false }: { theme: ResolvedCardTheme; compact?: boolean }) {
  const Header = motifOf(theme)?.header;
  return Header ? <Header theme={theme} compact={compact} /> : <LayoutHeaderArt theme={theme} compact={compact} />;
}

/** Divider between header and body: the motif's `band` replaces the layout's divider fill. */
export function CardDivider({ theme, body, compact = false }: { theme: ResolvedCardTheme; body: CardBodyColors; compact?: boolean }) {
  const Band = motifOf(theme)?.band;
  return Band ? <Band theme={theme} compact={compact} /> : <LayoutDivider theme={theme} body={body} compact={compact} />;
}

/** Background for the card body: only detached layouts (ticket) paint it themselves. */
export function bodyStyle(theme: ResolvedCardTheme): CSSProperties | undefined {
  return LAYOUTS[layoutOf(theme)].detached ? { backgroundColor: cardBodyColors(theme).background } : undefined;
}
