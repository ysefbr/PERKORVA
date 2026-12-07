import { TerrazzoChips } from '../layouts.js';
import type { Motif, MotifProps } from './index.js';

/**
 * Hair & beauty salon motif pack (ADR 0021): vanity-mirror bulbs, ribbon curls, appointment
 * sparkles, blush terrazzo, hair ribbon, perfume bottles, powder compact, blow-dryer air, comb.
 * Colours come from the theme only (plus white/black neutrals); no text.
 */

/** Vanity mirror: the deco inner frame becomes a ring of glowing bulbs. */
function VanityHeader({ theme }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <div
      className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border-[3px] border-dotted"
      style={{ borderColor: accent, filter: `drop-shadow(0 0 3px color-mix(in srgb, ${accent} 70%, transparent))` }}
      aria-hidden="true"
    />
  );
}

/** Two-ink ribbon curls in place of the riso halftone. */
function RibbonCurlHeader({ theme, compact }: MotifProps) {
  const curl = 'M6 70 C22 40, 46 74, 54 46 S38 14, 60 10 S92 26, 96 6';
  return (
    <svg viewBox="0 0 100 80" className={`pointer-events-none absolute -end-2 -top-2 ${compact ? 'h-16 w-20' : 'h-24 w-28'} rtl:-scale-x-100`} aria-hidden="true">
      <path d={curl} fill="none" stroke={theme.labelColor} strokeWidth="7" strokeLinecap="round" strokeOpacity="0.55" style={{ mixBlendMode: 'multiply' }} />
      <path d={curl} fill="none" stroke={theme.foregroundColor} strokeWidth="1.6" strokeLinecap="round" transform="translate(3 3)" />
    </svg>
  );
}

/** A small cluster of sparkles on the appointment stub. */
function AppointmentHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const star = (x: number, y: number, r: number) => `M${x} ${y - r}C${x + r * 0.15} ${y - r * 0.15} ${x + r * 0.15} ${y - r * 0.15} ${x + r} ${y}C${x + r * 0.15} ${y + r * 0.15} ${x + r * 0.15} ${y + r * 0.15} ${x} ${y + r}C${x - r * 0.15} ${y + r * 0.15} ${x - r * 0.15} ${y + r * 0.15} ${x - r} ${y}C${x - r * 0.15} ${y - r * 0.15} ${x - r * 0.15} ${y - r * 0.15} ${x} ${y - r}Z`;
  return (
    <svg viewBox="0 0 70 56" className="pointer-events-none absolute end-4 top-2 h-14 w-[4.5rem] opacity-60" aria-hidden="true">
      <path d={star(44, 24, 16)} fill={theme.labelColor} />
      <path d={star(18, 14, 8)} fill="none" stroke={theme.labelColor} strokeWidth="1.4" />
      <path d={star(22, 42, 6)} fill={theme.foregroundColor} fillOpacity="0.5" />
    </svg>
  );
}

/** Rose and champagne chips kept to the inline-end side, clear of the business name. */
function BlushHeader({ theme, compact }: MotifProps) {
  return (
    <div className="pointer-events-none absolute inset-y-0 end-0 w-[45%]" aria-hidden="true">
      <TerrazzoChips theme={theme} cols={compact ? 4 : 6} rows={compact ? 2 : 4} />
    </div>
  );
}

/** Champagne hairlines framing the chip band. */
function BlushBand({ theme, compact }: MotifProps) {
  return (
    <div className="relative z-10 mx-5 space-y-[3px]" aria-hidden="true">
      <div className="h-[2px] rounded-full" style={{ backgroundColor: theme.labelColor, opacity: 0.7 }} />
      {compact ? null : <div className="h-px" style={{ backgroundColor: `color-mix(in srgb, ${theme.foregroundColor} 22%, transparent)` }} />}
    </div>
  );
}

/** A ribbon bow tied through the tag's eyelet. */
function HairRibbonSurface({ theme }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <svg viewBox="0 0 56 56" className="pointer-events-none absolute top-0 size-14 rtl:-scale-x-100" style={{ insetInlineEnd: '0.35rem' }} aria-hidden="true">
      <path d="M28 22 C18 8, 6 14, 12 24 C16 30, 24 26, 28 22Z" fill={accent} fillOpacity="0.85" />
      <path d="M28 22 C30 10, 44 8, 42 20 C40 28, 32 26, 28 22Z" fill={accent} fillOpacity="0.7" />
      <path d="M28 22 L20 44 M28 22 L34 46" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="28" cy="22" r="2.6" fill={accent} />
    </svg>
  );
}

/** Perfume bottles either side of the cartouche (symmetric, so RTL needs no mirroring). */
function PerfumeHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const accent = theme.labelColor;
  const bottle = (
    <>
      <rect x="10" y="18" width="20" height="22" rx="5" fill="none" stroke={accent} strokeWidth="1.6" />
      <rect x="15" y="11" width="10" height="7" rx="1.5" fill={accent} />
      <path d="M17 11V7h6v4" fill="none" stroke={accent} strokeWidth="1.4" />
      <path d="M14 25h12" stroke={accent} strokeWidth="1" strokeOpacity="0.6" />
    </>
  );
  return (
    <>
      <svg viewBox="0 0 40 44" className="pointer-events-none absolute start-3 top-1/2 h-11 w-10 -translate-y-1/2 opacity-45" aria-hidden="true">
        {bottle}
      </svg>
      <svg viewBox="0 0 40 44" className="pointer-events-none absolute end-3 top-1/2 h-11 w-10 -translate-y-1/2 opacity-45" aria-hidden="true">
        {bottle}
      </svg>
    </>
  );
}

/** Open powder compact: mirror lid over a pressed-powder pan. */
function CompactHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 64 64" className="pointer-events-none absolute end-5 top-1 size-16 opacity-50" aria-hidden="true">
      <ellipse cx="32" cy="20" rx="22" ry="12" fill="#FFFFFF" fillOpacity="0.7" stroke={ink} strokeWidth="1.6" />
      <path d="M20 16a12 6 0 0 1 10-4" fill="none" stroke={ink} strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.6" />
      <ellipse cx="32" cy="44" rx="22" ry="12" fill={theme.labelColor} fillOpacity="0.35" stroke={ink} strokeWidth="1.6" />
      <ellipse cx="32" cy="43" rx="15" ry="7" fill="#FFFFFF" fillOpacity="0.5" />
    </svg>
  );
}

/** Puff texture: soft powder dots across the compact sticker. */
function PowderSurface({ theme }: MotifProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.22]"
      style={{ backgroundImage: `radial-gradient(circle, ${theme.foregroundColor} 0.8px, transparent 1.2px)`, backgroundSize: '7px 7px' }}
      aria-hidden="true"
    />
  );
}

/** Blow-dryer with streams of warm air. */
function BlowoutHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 90 56" className="pointer-events-none absolute end-3 top-2 h-14 w-24 opacity-45 rtl:-scale-x-100" aria-hidden="true">
      <g fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M46 10h22a10 10 0 0 1 0 20H46Z" />
        <path d="M58 30l-4 18h8l2-18" />
        <path d="M46 14v12" />
      </g>
      <g fill="none" stroke={theme.labelColor} strokeWidth="1.8" strokeLinecap="round">
        <path d="M38 14 C30 10, 22 18, 8 12" />
        <path d="M38 20 C28 20, 22 24, 4 20" />
        <path d="M38 26 C30 30, 22 26, 10 30" />
      </g>
    </svg>
  );
}

/** Wide-tooth comb along the enamel sign's divider. */
function SalonCombBand({ theme, compact }: MotifProps) {
  const ink = theme.labelColor;
  return (
    <div className="relative z-10 mx-4" aria-hidden="true">
      <div className="rounded-full" style={{ height: compact ? 4 : 7, backgroundColor: ink }} />
      <div
        style={{
          height: compact ? 6 : 12,
          backgroundImage: `repeating-linear-gradient(90deg, ${ink} 0 3px, transparent 3px 9px)`,
          WebkitMaskImage: 'linear-gradient(180deg, #000 0 70%, transparent)',
          maskImage: 'linear-gradient(180deg, #000 0 70%, transparent)',
        }}
      />
    </div>
  );
}

export const SALON_MOTIFS: Record<string, Motif> = {
  'vanity-bulbs': { header: VanityHeader },
  'ribbon-curl': { header: RibbonCurlHeader },
  appointment: { header: AppointmentHeader },
  'blush-chips': { header: BlushHeader, band: BlushBand },
  'hair-ribbon': { surface: HairRibbonSurface },
  'perfume-bottle': { header: PerfumeHeader },
  'powder-compact': { header: CompactHeader, surface: PowderSurface },
  blowout: { header: BlowoutHeader },
  'salon-comb': { band: SalonCombBand },
};
