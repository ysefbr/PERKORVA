import { useId } from 'react';
import { rand } from '../geometry.js';
import type { Motif, MotifProps } from './index.js';

/**
 * Car wash & detailing motif pack (ADR 0021): generic plate frame (no real plate format or country
 * marks), tyre tread, foam bubbles, squeegee streak, service-bay car, hazard stripes, chrome glints,
 * wax swirls, tunnel brushes. Colours come from the theme only (plus white/black neutrals); no text.
 */

/** A chrome frame strip with four screw heads, like the rim around a plate (no plate format). */
function PlateFrameBand({ theme, compact }: MotifProps) {
  const h = compact ? 10 : 16;
  const screw = (
    <span className="relative shrink-0 rounded-full" style={{ width: h * 0.62, height: h * 0.62, background: 'radial-gradient(circle at 35% 35%, #FFFFFF, #9AA0A8)' }}>
      <span className="absolute inset-x-[22%] top-1/2 h-px -translate-y-1/2 bg-black/50" />
    </span>
  );
  return (
    <div
      className="relative z-10 mx-4 flex items-center justify-between rounded-sm px-1.5"
      style={{ height: h, background: `linear-gradient(180deg, #F4F5F7, #B9BEC6 55%, #E6E8EC)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${theme.foregroundColor} 25%, transparent)` }}
      aria-hidden="true"
    >
      {screw}
      {screw}
      {screw}
      {screw}
    </div>
  );
}

/** Tyre tread: chevron blocks in place of the hazard stripes. */
function TreadBand({ theme, compact }: MotifProps) {
  const uid = useId().replace(/:/g, '');
  const h = compact ? 12 : 20;
  const w = h;
  return (
    <svg className="relative z-10 block w-full" height={h} aria-hidden="true">
      <defs>
        <pattern id={`tr-${uid}`} width={w} height={h} patternUnits="userSpaceOnUse">
          <rect width={w} height={h} fill="#111111" />
          <path d={`M${w * 0.1} 0 L${w * 0.55} ${h / 2} L${w * 0.1} ${h} H${w * 0.45} L${w * 0.9} ${h / 2} L${w * 0.45} 0Z`} fill={`color-mix(in srgb, ${theme.foregroundColor} 30%, #111111)`} />
        </pattern>
      </defs>
      <rect width="100%" height={h} fill={`url(#tr-${uid})`} />
      <rect width="100%" height="1.5" fill={theme.labelColor} />
    </svg>
  );
}

/** A cluster of suds at the inline end of the sticker. */
function FoamHeader({ theme, compact }: MotifProps) {
  const bubbles: [number, number, number][] = [
    [62, 34, 20],
    [36, 46, 14],
    [84, 56, 12],
    [44, 18, 9],
    [86, 22, 8],
    [20, 30, 6],
  ];
  return (
    <svg viewBox="0 0 100 80" className={`pointer-events-none absolute -end-2 -top-3 ${compact ? 'h-16 w-20' : 'h-24 w-28'}`} aria-hidden="true">
      {bubbles.map(([x, y, r]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r={r} fill="#FFFFFF" fillOpacity="0.75" stroke={theme.labelColor} strokeOpacity="0.55" strokeWidth="1.4" />
          <path d={`M${x - r * 0.55} ${y - r * 0.2}a${r * 0.6} ${r * 0.6} 0 0 1 ${r * 0.45} -${r * 0.4}`} fill="none" stroke={theme.labelColor} strokeOpacity="0.5" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}

/** Squeegee blade and the clean streak it has wiped across two inks. */
function SqueegeeHeader({ theme, compact }: MotifProps) {
  return (
    <svg viewBox="0 0 120 90" className={`pointer-events-none absolute ${compact ? '-end-10 -top-8 h-20 w-28' : '-end-12 -top-10 h-28 w-36'} rtl:-scale-x-100`} aria-hidden="true">
      <path d="M8 70 C40 58, 80 40, 112 14" fill="none" stroke={theme.labelColor} strokeWidth="22" strokeOpacity="0.35" strokeLinecap="round" style={{ mixBlendMode: 'multiply' }} />
      <path d="M8 76 C40 64, 80 46, 112 20" fill="none" stroke={theme.foregroundColor} strokeWidth="1.5" strokeDasharray="3 4" />
      <g transform="rotate(-38 96 26)">
        <rect x="76" y="20" width="40" height="7" rx="2" fill={theme.foregroundColor} />
        <rect x="93" y="27" width="6" height="22" rx="2" fill={theme.foregroundColor} fillOpacity="0.8" />
      </g>
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${30 + i * 18} ${80 - i * 10}c-2 4 2 6 0 9`} fill="none" stroke={theme.labelColor} strokeWidth="2" strokeLinecap="round" />
      ))}
    </svg>
  );
}

/** A generic car in the wash bay, under falling drops. */
function BayCarHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 90 50" className="pointer-events-none absolute end-4 top-2 h-12 w-[5.5rem] opacity-45 rtl:-scale-x-100" aria-hidden="true">
      <path d="M8 38V31c0-3 2-5 5-5h8l9-9h24l11 9h8c3 0 5 2 5 5v7Z" fill="none" stroke={ink} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="24" cy="39" r="6" fill="none" stroke={ink} strokeWidth="2" />
      <circle cx="64" cy="39" r="6" fill="none" stroke={ink} strokeWidth="2" />
      {[20, 38, 56, 74].map((x, i) => (
        <path key={x} d={`M${x} ${2 + (i % 2) * 4}c-2 3-3 4.5-3 6a3 3 0 0 0 6 0c0-1.5-1-3-3-6Z`} fill={theme.labelColor} />
      ))}
    </svg>
  );
}

/** Hazard bay: a block of yellow/black stripes replaces the bauhaus shapes. */
function HazardHeader({ theme, compact }: MotifProps) {
  return (
    <div className={`pointer-events-none absolute inset-y-0 end-0 ${compact ? 'w-16' : 'w-24 sm:w-28'} overflow-hidden`} aria-hidden="true">
      <div
        className="absolute inset-0"
        style={{ backgroundImage: `repeating-linear-gradient(-45deg, ${theme.foregroundColor} 0 12px, ${theme.primaryColor} 12px 24px)`, clipPath: 'polygon(35% 0, 100% 0, 100% 100%, 0 100%)' }}
      />
    </div>
  );
}

/** Chrome badge: wax-shine glints around the arch, inside the deco inner frame. */
function ChromeShineHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  const glint = (x: number, y: number, r: number) => `M${x} ${y - r}L${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} ${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} ${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} ${x - r * 0.18} ${y - r * 0.18}Z`;
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 50%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 60 50" className="pointer-events-none absolute end-4 top-1/2 h-12 w-14 -translate-y-1/2 opacity-70" aria-hidden="true">
          <path d={glint(34, 20, 14)} fill="#FFFFFF" />
          <path d={glint(14, 36, 7)} fill={accent} />
          <path d={glint(48, 40, 5)} fill={accent} />
        </svg>
      )}
    </>
  );
}

/** Buffing swirls of wax between two rules. */
function WaxSwirlBand({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <div className="relative z-10 flex items-center gap-2 px-7" aria-hidden="true">
      <div className="h-px flex-1 opacity-60" style={{ backgroundColor: accent }} />
      <svg viewBox="0 0 60 20" className={compact ? 'h-3 w-9' : 'h-5 w-14'}>
        {[10, 30, 50].map((cx) => (
          <path key={cx} d={`M${cx} 10a2 2 0 1 1 2 2 4 4 0 1 1 4-4 6 6 0 1 1-6 6`} fill="none" stroke={accent} strokeWidth="1.4" strokeLinecap="round" />
        ))}
      </svg>
      <div className="h-px flex-1 opacity-60" style={{ backgroundColor: accent }} />
    </div>
  );
}

/** Tunnel brushes: rows of bristles hanging like the awning's fringe. */
function TunnelBrushBand({ theme, compact }: MotifProps) {
  const h = compact ? 14 : 24;
  const n = compact ? 28 : 46;
  return (
    <svg viewBox={`0 0 ${n * 4} ${h}`} preserveAspectRatio="none" className="relative z-10 block w-full" style={{ height: h, backgroundColor: theme.primaryColor }} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const len = h * (0.55 + rand(i + 2) * 0.45);
        return <rect key={i} x={i * 4 + 0.5} y="0" width="3" height={len} rx="1.5" fill={i % 4 < 2 ? theme.foregroundColor : `color-mix(in srgb, ${theme.foregroundColor} 55%, ${theme.primaryColor})`} />;
      })}
    </svg>
  );
}

export const CARWASH_MOTIFS: Record<string, Motif> = {
  'plate-frame': { band: PlateFrameBand },
  'tyre-tread': { band: TreadBand },
  'foam-bubbles': { header: FoamHeader },
  squeegee: { header: SqueegeeHeader },
  'wash-bay': { header: BayCarHeader },
  'hazard-bay': { header: HazardHeader },
  'chrome-shine': { header: ChromeShineHeader },
  'wax-swirl': { band: WaxSwirlBand },
  'tunnel-brush': { band: TunnelBrushBand },
};
