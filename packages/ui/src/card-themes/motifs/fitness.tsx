import { rand } from '../geometry.js';
import { TerrazzoChips } from '../layouts.js';
import type { Motif, MotifProps } from './index.js';

/**
 * Fitness studio motif pack (ADR 0021): bumper plates, rubber-floor flecks, floor tape, track
 * lanes, chalk bucket, stopwatch, kettlebell, lanyard tag, barbell. Colours come from the theme only
 * (plus white/black neutrals); no text.
 */

/** A bumper plate beside the arch, inside the deco inner frame. */
function BumperPlateHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 50 50" className="pointer-events-none absolute end-4 top-1/2 size-12 -translate-y-1/2 opacity-60" aria-hidden="true">
          <circle cx="25" cy="25" r="22" fill={accent} fillOpacity="0.85" />
          <circle cx="25" cy="25" r="15" fill="none" stroke={theme.primaryColor} strokeWidth="1.4" />
          <circle cx="25" cy="25" r="6" fill={theme.primaryColor} />
          <circle cx="25" cy="25" r="2.5" fill={accent} />
        </svg>
      )}
    </>
  );
}

/** Rubber floor: coloured flecks, kept to the inline-end side of the header. */
function RubberHeader({ theme, compact }: MotifProps) {
  return (
    <div className="pointer-events-none absolute inset-y-0 end-0 w-[45%]" aria-hidden="true">
      <TerrazzoChips theme={theme} cols={compact ? 5 : 8} rows={compact ? 3 : 5} />
    </div>
  );
}

/** Fine rubber granules across the whole card. */
function RubberSurface({ theme }: MotifProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.12]"
      style={{ backgroundImage: `radial-gradient(circle, ${theme.foregroundColor} 0.6px, transparent 1px), radial-gradient(circle, ${theme.labelColor} 0.7px, transparent 1.1px)`, backgroundSize: '6px 6px, 17px 17px', backgroundPosition: '0 0, 5px 9px' }}
      aria-hidden="true"
    />
  );
}

/** Floor tape: a strip of tape with torn ends, laid slightly crooked. */
function TapeBand({ theme, compact }: MotifProps) {
  const h = compact ? 10 : 16;
  return (
    <div className="relative z-10 px-3" style={{ height: h + 6 }} aria-hidden="true">
      <div
        className="absolute inset-x-3 top-[3px] -rotate-1"
        style={{
          height: h,
          backgroundColor: theme.labelColor,
          clipPath: 'polygon(0 12%, 2% 0, 98% 6%, 100% 22%, 99% 52%, 100% 86%, 97% 100%, 1% 94%, 0 64%, 1.5% 38%)',
          backgroundImage: 'linear-gradient(180deg, rgb(255 255 255 / 0.25), transparent 40%, rgb(0 0 0 / 0.12))',
        }}
      />
    </div>
  );
}

/** Running-track lanes in place of the awning stripes. */
function TrackBand({ theme, compact }: MotifProps) {
  const h = compact ? 16 : 28;
  return (
    <div
      className="relative z-10"
      style={{
        height: h,
        backgroundColor: theme.primaryColor,
        backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${h / 4 - 1.5}px, ${theme.foregroundColor} ${h / 4 - 1.5}px ${h / 4}px)`,
        boxShadow: 'inset 0 -3px 0 rgb(0 0 0 / 0.15)',
      }}
      aria-hidden="true"
    >
      <div className="absolute inset-y-0 end-8 w-[3px]" style={{ backgroundColor: theme.foregroundColor }} />
    </div>
  );
}

/** A chalk bucket in a cloud of chalk dust. */
function ChalkBucketHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 80 60" className="pointer-events-none absolute end-4 top-2 h-14 w-20 opacity-55 rtl:-scale-x-100" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => (
        <circle key={i} cx={20 + rand(i + 1) * 48} cy={4 + rand(i + 9) * 22} r={0.8 + rand(i + 5) * 2.2} fill={ink} opacity={0.3 + rand(i + 3) * 0.4} />
      ))}
      <g fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="26 2 12 1.5">
        <path d="M24 30h34l-4 26H28Z" />
        <path d="M22 30c6-6 32-6 38 0" />
        <path d="M30 40h22" />
      </g>
    </svg>
  );
}

/** A stopwatch at the top of the till roll. */
function StopwatchHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 40 46" className="pointer-events-none absolute end-5 top-4 h-11 w-10 opacity-45" aria-hidden="true">
      <g fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round">
        <circle cx="20" cy="26" r="16" />
        <path d="M16 4h8M20 4v6M33 12l3-3" />
        <path d="M20 26V16" stroke={theme.labelColor} />
        <path d="M20 13v2M20 37v2M7 26h2M31 26h2" strokeWidth="1.4" />
      </g>
    </svg>
  );
}

/** A kettlebell silhouette on the sticker. */
function KettlebellHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  return (
    <svg viewBox="0 0 56 54" className="pointer-events-none absolute end-6 top-1 h-[3.6rem] w-[3.75rem] opacity-60" aria-hidden="true">
      <path d="M12 26C9 8 47 8 44 26" fill="none" stroke={theme.foregroundColor} strokeWidth="6" strokeLinecap="round" />
      <path d="M28 20c11 0 19 8 19 17 0 5-2 9-4 12H13c-2-3-4-7-4-12 0-9 8-17 19-17Z" fill={theme.foregroundColor} />
      <rect x="12" y="48" width="32" height="4" rx="1.5" fill={theme.foregroundColor} />
      <path d="M17 32a12 12 0 0 1 7-6" fill="none" stroke={theme.labelColor} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** A lanyard strap running up from the tag's eyelet. */
function LanyardSurface({ theme }: MotifProps) {
  return (
    <svg viewBox="0 0 40 40" className="pointer-events-none absolute top-0 size-10 rtl:-scale-x-100" style={{ insetInlineEnd: 0 }} aria-hidden="true">
      <path d="M12 28 L5 -2" stroke={theme.labelColor} strokeWidth="6" strokeLinecap="round" />
      <path d="M12 28 L5 -2" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="2 3" strokeOpacity="0.7" />
    </svg>
  );
}

/** Barbell: bar and stacked plates as the bauhaus header shapes. */
function BarbellHeader({ theme, compact }: MotifProps) {
  const ink = theme.foregroundColor;
  const accent = theme.labelColor;
  return (
    <div className={`pointer-events-none absolute inset-y-0 end-0 ${compact ? 'w-20' : 'w-28 sm:w-32'} overflow-hidden`} aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMaxYMid meet" className="absolute inset-0 size-full">
        <rect x="0" y="47" width="100" height="6" fill={ink} />
        <rect x="58" y="14" width="13" height="72" rx="2" fill={accent} />
        <rect x="73" y="22" width="10" height="56" rx="2" fill={ink} />
        <rect x="85" y="30" width="7" height="40" rx="2" fill={accent} />
      </svg>
    </div>
  );
}

export const FITNESS_MOTIFS: Record<string, Motif> = {
  'bumper-plate': { header: BumperPlateHeader },
  'rubber-floor': { header: RubberHeader, surface: RubberSurface },
  'floor-tape': { band: TapeBand },
  'track-lanes': { band: TrackBand },
  'chalk-bucket': { header: ChalkBucketHeader },
  stopwatch: { header: StopwatchHeader },
  kettlebell: { header: KettlebellHeader },
  lanyard: { surface: LanyardSurface },
  barbell: { header: BarbellHeader },
};
