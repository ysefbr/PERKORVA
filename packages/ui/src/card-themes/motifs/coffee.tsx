import { useId } from 'react';
import type { Motif, MotifProps } from './index.js';

/**
 * Coffee-shop motif pack (ADR 0021): corrugated cup sleeve, coffee rings, jute sack, latte rosetta,
 * chalk menu doodles, café terrace, Sidi Bou Saïd door, cezve under an arch, roast-level dots.
 * Colours come from the theme only (plus white/black neutrals); no text.
 */

/** Corrugated cardboard sleeve ribs, used as the divider band. */
function SleeveBand({ theme, compact }: MotifProps) {
  const ink = theme.foregroundColor;
  return (
    <div
      className="relative z-10"
      style={{
        height: compact ? 12 : 22,
        backgroundImage: `repeating-linear-gradient(90deg, color-mix(in srgb, ${ink} 26%, transparent) 0 2px, transparent 2px 4px, color-mix(in srgb, #FFFFFF 22%, transparent) 4px 5px, transparent 5px 7px)`,
        borderBlock: `1.5px solid color-mix(in srgb, ${ink} 35%, transparent)`,
      }}
      aria-hidden="true"
    />
  );
}

/** Coffee-cup rings printed over the till roll. */
function RingStainSurface({ theme }: MotifProps) {
  const accent = theme.labelColor;
  const ring = (cx: number, cy: number, r: number, rot: number) => (
    <g transform={`rotate(${rot} ${cx} ${cy})`}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={accent} strokeWidth="3" strokeDasharray={`${r * 4.6} ${r * 0.5} ${r * 0.8} ${r * 0.4}`} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={r - 2.2} fill="none" stroke={accent} strokeWidth="0.8" strokeOpacity="0.6" />
    </g>
  );
  return (
    <svg viewBox="0 0 200 320" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full opacity-[0.16]" aria-hidden="true">
      {ring(168, 40, 26, 20)}
      {ring(8, 200, 22, -40)}
      {ring(194, 304, 24, 110)}
    </svg>
  );
}

/** Jute sack weave over the stencil steel. */
function JuteSurface({ theme }: MotifProps) {
  const ink = theme.foregroundColor;
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.14]"
      style={{
        backgroundImage: `repeating-linear-gradient(0deg, ${ink} 0 1.5px, transparent 1.5px 5px), repeating-linear-gradient(90deg, ${ink} 0 1.5px, transparent 1.5px 5px)`,
      }}
      aria-hidden="true"
    />
  );
}

/** A row of roasted beans in place of the hazard stripes. */
function BeanBand({ theme, compact }: MotifProps) {
  const uid = useId().replace(/:/g, '');
  const h = compact ? 12 : 20;
  const accent = theme.labelColor;
  return (
    <svg className="relative z-10 block w-full" height={h} aria-hidden="true">
      <defs>
        <pattern id={`bn-${uid}`} width={h * 1.4} height={h} patternUnits="userSpaceOnUse">
          <g transform={`rotate(35 ${h * 0.7} ${h / 2})`}>
            <ellipse cx={h * 0.7} cy={h / 2} rx={h * 0.22} ry={h * 0.34} fill={accent} />
            <path d={`M${h * 0.66} ${h * 0.2} C${h * 0.82} ${h * 0.4}, ${h * 0.56} ${h * 0.6}, ${h * 0.72} ${h * 0.8}`} fill="none" stroke={theme.primaryColor} strokeWidth="1.2" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height={h} fill={`url(#bn-${uid})`} />
    </svg>
  );
}

/** Latte rosetta: stacked heart layers poured into crema. */
function LatteHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 64 64" className="pointer-events-none absolute end-5 top-1 size-16 opacity-60" aria-hidden="true">
      <circle cx="32" cy="32" r="29" fill={`color-mix(in srgb, ${ink} 22%, transparent)`} />
      <circle cx="32" cy="32" r="29" fill="none" stroke={ink} strokeWidth="2" strokeOpacity="0.5" />
      {[0, 1, 2].map((k) => {
        const s = 1 - k * 0.24;
        return (
          <path
            key={k}
            d="M32 48s-14-8-14-18a7.2 7.2 0 0 1 14-2.8 7.2 7.2 0 0 1 14 2.8c0 10-14 18-14 18Z"
            fill="#FFFFFF"
            stroke={ink}
            strokeOpacity="0.35"
            transform={`translate(${32 * (1 - s)} ${30 * (1 - s) - k * 2}) scale(${s})`}
          />
        );
      })}
      <path d="M32 50 32 18" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Chalk doodle of a cup with steam, as on a café's menu board. */
function ChalkCupsHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 80 60" className="pointer-events-none absolute end-4 top-2 h-14 w-20 opacity-50 rtl:-scale-x-100" aria-hidden="true">
      <g fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="30 2 14 1.5">
        <path d="M18 30h30v8c0 8-6 14-15 14s-15-6-15-14Z" />
        <path d="M48 33h4a5 5 0 0 1 0 10h-5" />
        <path d="M12 56h42" />
        <path d="M26 24c-3-4 3-6 0-10M34 24c-3-4 3-6 0-10M42 24c-3-4 3-6 0-10" />
        <path d="M64 18l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L55 25l6-1Z" strokeDasharray="none" />
      </g>
    </svg>
  );
}

/** Bistro table and chair on the terrace, under the awning. */
function TerraceHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 80 56" className="pointer-events-none absolute end-4 top-2 h-14 w-20 opacity-40 rtl:-scale-x-100" aria-hidden="true">
      <g fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="34" cy="26" rx="18" ry="3.5" />
        <path d="M34 29.5V50M26 52h16" />
        <path d="M62 52V30a8 8 0 0 1 8-8M62 38h10v14" />
        <path d="M30 22v-4h7v4M37 19h2a1.5 1.5 0 0 1 0 3h-2" />
      </g>
    </svg>
  );
}

/** Sidi Bou Saïd door: arched, studded, framed by a white wall. */
function BlueDoorHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  const studs: [number, number][] = [];
  for (let y = 20; y <= 62; y += 7) for (let x = 13; x <= 35; x += 7.3) studs.push([x, y]);
  return (
    <svg viewBox="0 0 48 72" className="pointer-events-none absolute end-5 top-2 h-[4.5rem] w-12 opacity-50" aria-hidden="true">
      <path d="M6 70V24a18 18 0 0 1 36 0v46" fill="none" stroke={ink} strokeWidth="2" />
      <path d="M10 70V25a14 14 0 0 1 28 0v45" fill="none" stroke={ink} strokeWidth="1" strokeOpacity="0.6" />
      {studs.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill={ink} />
      ))}
    </svg>
  );
}

/** Brass cezve (zezoua) beside the arch, inside the deco inner frame. */
function CezveHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 90 50" className="pointer-events-none absolute end-3 top-1/2 h-10 w-20 -translate-y-1/2 opacity-35 rtl:-scale-x-100" aria-hidden="true">
          <path d="M8 14h26l-3 6c4 6 5 14 2 22H11c-3-8-2-16 2-22Z" fill={accent} />
          <path d="M34 22l46-8" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <path d="M14 8c-2-3 2-4 0-7M22 8c-2-3 2-4 0-7" fill="none" stroke={accent} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      )}
    </>
  );
}

/** Roast level: five dots from light to dark between two rules. */
function RoastBand({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  const size = compact ? 7 : 10;
  return (
    <div className="relative z-10 flex items-center gap-2 px-6" aria-hidden="true">
      <div className="h-px flex-1" style={{ backgroundColor: `color-mix(in srgb, ${accent} 55%, transparent)` }} />
      {[18, 38, 58, 78, 100].map((pct) => (
        <span
          key={pct}
          className="shrink-0 rounded-full border"
          style={{ width: size, height: size, borderColor: accent, backgroundColor: `color-mix(in srgb, ${accent} ${pct}%, transparent)` }}
        />
      ))}
      <div className="h-px flex-1" style={{ backgroundColor: `color-mix(in srgb, ${accent} 55%, transparent)` }} />
    </div>
  );
}

export const COFFEE_MOTIFS: Record<string, Motif> = {
  'cup-sleeve': { band: SleeveBand },
  'ring-stain': { surface: RingStainSurface },
  'jute-sack': { surface: JuteSurface, band: BeanBand },
  'latte-heart': { header: LatteHeader },
  'chalk-cups': { header: ChalkCupsHeader },
  'cafe-terrace': { header: TerraceHeader },
  'blue-door': { header: BlueDoorHeader },
  cezve: { header: CezveHeader },
  'roast-dots': { band: RoastBand },
};
