import { useId } from 'react';
import type { Motif, MotifProps } from './index.js';

/**
 * Massage centre motif pack (ADR 0021): hot-stone stack, argan oil drop, bamboo mat, pressure
 * points, linen weave, sandalwood grain, lotus pool, calm tide, body-map meridians. Colours come
 * from the theme only (plus white/black neutrals); no text.
 */

/** Hot basalt stones stacked as the header's shapes, one glowing amber. */
function HotStonesHeader({ theme, compact }: MotifProps) {
  const ink = theme.foregroundColor;
  return (
    <div className={`pointer-events-none absolute inset-y-0 end-0 ${compact ? 'w-20' : 'w-28 sm:w-32'} overflow-hidden`} aria-hidden="true">
      <svg viewBox="0 0 100 100" className="absolute -bottom-1 end-1 size-full" preserveAspectRatio="xMaxYMax meet">
        <ellipse cx="58" cy="88" rx="40" ry="13" fill={ink} />
        <ellipse cx="56" cy="66" rx="30" ry="11" fill={ink} fillOpacity="0.85" />
        <ellipse cx="60" cy="47" rx="21" ry="9" fill={theme.labelColor} />
        <ellipse cx="57" cy="32" rx="13" ry="6.5" fill={ink} fillOpacity="0.75" />
        <path d="M80 24c-4-6 4-8 0-14M90 30c-4-6 4-8 0-14" fill="none" stroke={theme.labelColor} strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

/** A drop of argan oil falling onto a ring, between two rules. */
function ArganBand({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <div className="relative z-10 flex items-center gap-2 px-7" aria-hidden="true">
      <div className="h-px flex-1 opacity-60" style={{ backgroundColor: accent }} />
      <svg viewBox="0 0 24 24" className={compact ? 'size-3' : 'size-5'}>
        <path d="M12 2c3 4 5 6.6 5 9.2a5 5 0 0 1-10 0C7 8.6 9 6 12 2Z" fill={accent} />
        <ellipse cx="12" cy="21" rx="7" ry="1.6" fill="none" stroke={accent} strokeWidth="1.2" />
      </svg>
      <div className="h-px flex-1 opacity-60" style={{ backgroundColor: accent }} />
    </div>
  );
}

/** Bamboo slats with their nodes, in place of the hazard stripes. */
function BambooBand({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  const h = compact ? 10 : 16;
  return (
    <div className="relative z-10 flex flex-col gap-[2px]" aria-hidden="true">
      {[0, 1].map((row) => (
        <div
          key={row}
          style={{
            height: h / 2,
            backgroundColor: accent,
            backgroundImage: `repeating-linear-gradient(90deg, transparent 0 ${38 + row * 9}px, color-mix(in srgb, ${theme.primaryColor} 55%, transparent) ${38 + row * 9}px ${40 + row * 9}px)`,
            boxShadow: 'inset 0 -1px 0 rgb(0 0 0 / 0.18), inset 0 1px 0 rgb(255 255 255 / 0.3)',
          }}
        />
      ))}
    </div>
  );
}

/** Pressure points: concentric rings in two inks, offset like a misregistered print. */
function PressureHeader({ theme, compact }: MotifProps) {
  return (
    <svg viewBox="0 0 100 100" className={`pointer-events-none absolute ${compact ? '-end-8 -top-10 size-24' : '-end-8 -top-12 size-32'}`} aria-hidden="true">
      {[10, 20, 30, 40].map((r) => (
        <circle key={`a${r}`} cx="56" cy="50" r={r} fill="none" stroke={theme.labelColor} strokeWidth="3" strokeOpacity="0.5" style={{ mixBlendMode: 'multiply' }} />
      ))}
      {[10, 20, 30].map((r) => (
        <circle key={`b${r}`} cx="40" cy="64" r={r} fill="none" stroke={theme.foregroundColor} strokeWidth="1.4" />
      ))}
      <circle cx="40" cy="64" r="3.5" fill={theme.foregroundColor} />
    </svg>
  );
}

/** Linen weave across the ticket. */
function LinenSurface({ theme }: MotifProps) {
  const ink = theme.foregroundColor;
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.07]"
      style={{ backgroundImage: `repeating-linear-gradient(0deg, ${ink} 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, ${ink} 0 1px, transparent 1px 4px)` }}
      aria-hidden="true"
    />
  );
}

/** Rolled linen towels stacked end-on, as on a treatment-room shelf. */
function LinenRollHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  const rolls: [number, number][] = [
    [18, 34],
    [42, 34],
    [30, 13],
  ];
  return (
    <svg viewBox="0 0 60 48" className="pointer-events-none absolute end-4 top-2 h-12 w-[3.75rem] opacity-55" aria-hidden="true">
      {rolls.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="11" fill="#FFFFFF" fillOpacity="0.6" stroke={ink} strokeWidth="1.6" />
          <path d={`M${x} ${y}a2.5 2.5 0 1 1 2.5 2.5 5.5 5.5 0 1 1 5.5-5.5`} fill="none" stroke={ink} strokeWidth="1.3" />
        </g>
      ))}
      <path d="M6 46h48" stroke={theme.labelColor} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Sandalwood grain: long wavy lines over the kraft fibres. */
function SandalwoodSurface({ theme }: MotifProps) {
  return (
    <svg viewBox="0 0 200 320" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full opacity-[0.16]" aria-hidden="true">
      {Array.from({ length: 14 }, (_, i) => {
        const y = 10 + i * 23;
        return <path key={i} d={`M-10 ${y} C40 ${y - 8}, 80 ${y + 10}, 120 ${y} S180 ${y - 9}, 210 ${y + 3}`} fill="none" stroke={theme.foregroundColor} strokeWidth={i % 3 ? 0.8 : 1.6} />;
      })}
    </svg>
  );
}

/** A lotus floating in the arch, inside the deco inner frame. */
function LotusHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 64 44" className="pointer-events-none absolute end-3 top-1/2 h-11 w-16 -translate-y-1/2 opacity-50" aria-hidden="true">
          <g fill="none" stroke={accent} strokeWidth="1.6" strokeLinejoin="round">
            <path d="M32 6c6 8 6 18 0 26-6-8-6-18 0-26Z" />
            <path d="M32 32c-2-10-10-16-20-16 0 10 8 16 20 16Z" />
            <path d="M32 32c2-10 10-16 20-16 0 10-8 16-20 16Z" />
            <path d="M6 38c6 3 12 3 18 0s12-3 18 0 12 3 18 0" />
          </g>
        </svg>
      )}
    </>
  );
}

/** Calm tide: the awning's scallops become rolling waves. */
function TideBand({ theme, compact }: MotifProps) {
  const uid = useId().replace(/:/g, '');
  const h = compact ? 14 : 24;
  const w = compact ? 24 : 40;
  return (
    <svg className="relative z-10 block w-full" height={h} aria-hidden="true">
      <defs>
        <pattern id={`tide-${uid}`} width={w} height={h} patternUnits="userSpaceOnUse">
          <rect width={w} height={h} fill={theme.foregroundColor} />
          <path d={`M0 ${h * 0.45} C${w * 0.25} 0, ${w * 0.5} 0, ${w * 0.5} ${h * 0.45} S${w * 0.75} ${h * 0.9}, ${w} ${h * 0.45} V0 H0Z`} fill={theme.primaryColor} />
          <path d={`M0 ${h * 0.8} C${w * 0.25} ${h * 0.5}, ${w * 0.5} ${h * 0.5}, ${w * 0.5} ${h * 0.8} S${w * 0.75} ${h * 1.1}, ${w} ${h * 0.8}`} fill="none" stroke={theme.primaryColor} strokeOpacity="0.45" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect width="100%" height={h} fill={`url(#tide-${uid})`} />
    </svg>
  );
}

/** Body map: dotted meridian lines running down the till roll. */
function MeridianSurface({ theme }: MotifProps) {
  return (
    <svg viewBox="0 0 200 320" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full opacity-[0.18]" aria-hidden="true">
      <g fill="none" stroke={theme.labelColor} strokeWidth="1.4" strokeDasharray="1 5" strokeLinecap="round">
        <path d="M6 0 C12 80, 2 160, 7 320" />
        <path d="M194 0 C188 90, 198 170, 193 320" />
      </g>
      {[60, 140, 230].map((y) => (
        <circle key={y} cx={y === 140 ? 194 : 6} cy={y} r="2.6" fill={theme.labelColor} />
      ))}
    </svg>
  );
}

export const MASSAGE_MOTIFS: Record<string, Motif> = {
  'hot-stones': { header: HotStonesHeader },
  'argan-oil': { band: ArganBand },
  bamboo: { band: BambooBand },
  'pressure-points': { header: PressureHeader },
  linen: { header: LinenRollHeader, surface: LinenSurface },
  sandalwood: { surface: SandalwoodSurface },
  lotus: { header: LotusHeader },
  'calm-tide': { band: TideBand },
  'body-map': { surface: MeridianSurface },
};
