import { useId } from 'react';
import type { Motif, MotifProps } from './index.js';

/**
 * Barbershop motif pack (ADR 0021): barber pole, checker floor, straight razor, comb, hot towel,
 * leather and brass, gold-leaf sign lettering, shaving brush, clipper guard. Colours come from the
 * theme only (plus white/black neutrals); no text.
 */

/** Spiral pole stripes between brass caps, used as the divider band. */
function PoleBand({ theme, compact }: MotifProps) {
  const h = compact ? 12 : 20;
  return (
    <div className="relative z-10 mx-4 flex items-center" aria-hidden="true">
      <span className="shrink-0 rounded-s-full" style={{ height: h + 4, width: 10, backgroundColor: "#C9A54C" }} />
      <div
        className="relative flex-1 overflow-hidden"
        style={{
          height: h,
          backgroundImage: `repeating-linear-gradient(-55deg, ${theme.labelColor} 0 8px, #FFFFFF 8px 16px, ${theme.foregroundColor} 16px 24px, #FFFFFF 24px 32px)`,
        }}
      >
        <div className="absolute inset-0" style={{ backgroundImage: 'linear-gradient(180deg, rgb(255 255 255 / 0.45), transparent 45%, rgb(0 0 0 / 0.18))' }} />
      </div>
      <span className="shrink-0 rounded-e-full" style={{ height: h + 4, width: 10, backgroundColor: '#C9A54C' }} />
    </div>
  );
}

/** Black-and-white shop floor seen in perspective. */
function CheckerBand({ theme, compact }: MotifProps) {
  const tile = compact ? 10 : 16;
  return (
    <div className="relative z-10 overflow-hidden" style={{ height: compact ? 16 : 30, perspective: '160px' }} aria-hidden="true">
      <div
        className="absolute -inset-x-1/4 inset-y-0"
        style={{
          transform: 'rotateX(38deg)',
          transformOrigin: '50% 0%',
          backgroundImage: `conic-gradient(#000000 0 25%, #FFFFFF 0 50%, #000000 0 75%, #FFFFFF 0)`,
          backgroundSize: `${tile * 2}px ${tile * 2}px`,
        }}
      />
      <div className="absolute inset-x-0 top-0 h-[1.5px]" style={{ backgroundColor: theme.labelColor }} />
    </div>
  );
}

/** The checker band carries this theme; the tile-band layout's star would read as a different trade. */
function PlainHeader() {
  return null;
}

/** Folded straight razor behind the arch, inside the deco inner frame. */
function RazorHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 120 40" className="pointer-events-none absolute end-3 top-1/2 h-8 w-24 -translate-y-1/2 opacity-30 rtl:-scale-x-100" aria-hidden="true">
          <path d="M4 22 C30 10, 58 8, 74 14 L72 24 C56 21, 32 24, 6 30 Z" fill={accent} />
          <circle cx="76" cy="19" r="3.2" fill="none" stroke={accent} strokeWidth="1.6" />
          <path d="M79 18 L116 12 L116 20 L80 22 Z" fill="none" stroke={accent} strokeWidth="1.6" />
        </svg>
      )}
    </>
  );
}

/** Comb spine with teeth pointing into the card body. */
function CombBand({ theme, compact }: MotifProps) {
  const ink = theme.foregroundColor;
  return (
    <div className="relative z-10 mx-4" aria-hidden="true">
      <div className="rounded-full" style={{ height: compact ? 4 : 6, backgroundColor: ink }} />
      <div
        style={{
          height: compact ? 6 : 10,
          backgroundImage: `repeating-linear-gradient(90deg, ${ink} 0 2px, transparent 2px 6px)`,
          WebkitMaskImage: 'linear-gradient(90deg, #000 0 60%, rgb(0 0 0 / 0.55) 60%)',
          maskImage: 'linear-gradient(90deg, #000 0 60%, rgb(0 0 0 / 0.55) 60%)',
        }}
      />
    </div>
  );
}

/** Rolled hot towel with steam rising. */
function TowelHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const accent = theme.labelColor;
  return (
    <svg viewBox="0 0 80 60" className="pointer-events-none absolute end-3 top-2 h-14 w-20 opacity-45" aria-hidden="true">
      {[18, 30, 42].map((x) => (
        <path key={x} d={`M${x} 34 C${x - 6} 26, ${x + 6} 20, ${x} 12 S${x + 4} 4, ${x} 0`} fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" />
      ))}
      <rect x="6" y="40" width="54" height="14" rx="7" fill="none" stroke={theme.foregroundColor} strokeWidth="2" />
      <circle cx="58" cy="47" r="7" fill="none" stroke={theme.foregroundColor} strokeWidth="2" />
      <path d="M58 44.5a2.5 2.5 0 1 1-2.5 2.5" fill="none" stroke={theme.foregroundColor} strokeWidth="1.6" />
    </svg>
  );
}

/** Saddle stitching around the card, on top of the kraft-layout grain. */
function LeatherSurface({ theme }: MotifProps) {
  return (
    <div
      className="pointer-events-none absolute inset-2.5 rounded-[7px] border-2 border-dashed opacity-60"
      style={{ borderColor: theme.labelColor }}
      aria-hidden="true"
    />
  );
}

/** Gold-leaf flourishes either side of the label cartouche (symmetric, so RTL needs no mirroring). */
function GoldLeafHeader({ theme, compact }: MotifProps) {
  const uid = useId().replace(/:/g, '');
  const accent = theme.labelColor;
  if (compact) return null;
  const flourish = 'M2 20 C14 20, 18 8, 30 10 S44 24, 56 16 M30 10 C26 4, 34 0, 38 6';
  return (
    <>
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{ backgroundImage: `radial-gradient(ellipse 50% 60% at 50% 40%, ${accent}, transparent 70%)` }}
        aria-hidden="true"
      />
      <svg viewBox="0 0 60 28" className="pointer-events-none absolute start-4 top-1/2 h-7 w-16 -translate-y-1/2 opacity-70" aria-hidden="true">
        <defs>
          <linearGradient id={`gl-${uid}`} x1="0" x2="1">
            <stop offset="0" stopColor={accent} />
            <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.7" />
          </linearGradient>
        </defs>
        <path d={flourish} fill="none" stroke={`url(#gl-${uid})`} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <svg viewBox="0 0 60 28" className="pointer-events-none absolute end-4 top-1/2 h-7 w-16 -translate-y-1/2 -scale-x-100 opacity-70" aria-hidden="true">
        <path d={flourish} fill="none" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </>
  );
}

/** Shaving brush with a cloud of foam. */
function BrushHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 70 70" className="pointer-events-none absolute end-6 top-1 h-16 w-16 opacity-55 rtl:-scale-x-100" aria-hidden="true">
      <g fill="#FFFFFF" stroke={ink} strokeWidth="1.6">
        <circle cx="22" cy="18" r="9" />
        <circle cx="46" cy="20" r="8" />
        <circle cx="34" cy="12" r="11" />
      </g>
      <path d="M24 26 C24 14, 46 14, 46 26 L42 40 L28 40 Z" fill={ink} />
      <rect x="27" y="40" width="16" height="6" rx="2" fill={theme.labelColor} />
      <path d="M29 46 L41 46 L39 64 C38 67, 32 67, 31 64 Z" fill={ink} />
    </svg>
  );
}

/** Guard-comb ruler: tick marks of growing length across a steel strip. */
function ClipperBand({ theme, compact }: MotifProps) {
  const uid = useId().replace(/:/g, '');
  const accent = theme.labelColor;
  const h = compact ? 10 : 16;
  return (
    <svg className="relative z-10 block w-full" height={h} aria-hidden="true">
      <defs>
        <pattern id={`cg-${uid}`} width="30" height={h} patternUnits="userSpaceOnUse">
          {[0, 6, 12, 18, 24].map((x, k) => (
            <rect key={x} x={x} y="0" width="1.5" height={k === 0 ? h : h * 0.45} fill={accent} />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height={h} fill={`color-mix(in srgb, ${theme.foregroundColor} 8%, transparent)`} />
      <rect width="100%" height={h} fill={`url(#cg-${uid})`} />
    </svg>
  );
}

export const BARBERSHOP_MOTIFS: Record<string, Motif> = {
  'barber-pole': { band: PoleBand },
  'checker-floor': { header: PlainHeader, band: CheckerBand },
  'straight-razor': { header: RazorHeader },
  'comb-edge': { band: CombBand },
  'hot-towel': { header: TowelHeader },
  'leather-chair': { surface: LeatherSurface },
  'gold-leaf': { header: GoldLeafHeader },
  'shaving-brush': { header: BrushHeader },
  'clipper-guard': { band: ClipperBand },
};
