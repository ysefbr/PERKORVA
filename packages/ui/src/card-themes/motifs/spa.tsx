import { starPoints } from '../geometry.js';
import type { Motif, MotifProps } from './index.js';

/**
 * Hammam & wellness motif pack (ADR 0021), grounded in the Tunisian hammam: dome with star
 * skylights, copper tassa, savon beldi, river stones, eucalyptus, steam, hammam tiles, folded
 * towels, ghassoul clay. Colours come from the theme only (plus white/black neutrals); no text.
 */

/** Hammam dome pierced with star skylights, inside the deco inner frame. */
function DomeHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  const stars: [number, number, number][] = [
    [30, 20, 3],
    [20, 28, 2.4],
    [40, 28, 2.4],
    [14, 38, 2],
    [30, 34, 2.2],
    [46, 38, 2],
  ];
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 60 50" className="pointer-events-none absolute end-3 top-1/2 h-12 w-14 -translate-y-1/2 opacity-45" aria-hidden="true">
          <path d="M4 46V40a26 30 0 0 1 52 0v6Z" fill="none" stroke={accent} strokeWidth="1.8" />
          {stars.map(([x, y, r]) => (
            <polygon key={`${x}-${y}`} points={starPoints(x, y, r, r * 0.45, 8)} fill={accent} />
          ))}
        </svg>
      )}
    </>
  );
}

/** Hammered copper: small dents catching the light across the field. */
function HammeredSurface({ theme }: MotifProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.09]"
      style={{
        backgroundImage: `radial-gradient(circle at 30% 30%, #FFFFFF 0 1.5px, transparent 4px), radial-gradient(circle at 70% 70%, ${theme.labelColor} 0 1px, transparent 4px)`,
        backgroundSize: '11px 11px, 13px 13px',
      }}
      aria-hidden="true"
    />
  );
}

/** The tassa bowl, its rim engraved, sitting at the inline end. */
function TassaHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const accent = theme.labelColor;
  return (
    <svg viewBox="0 0 70 44" className="pointer-events-none absolute end-5 top-3 h-11 w-[4.5rem] opacity-55" aria-hidden="true">
      <path d="M4 10h62c0 16-14 28-31 28S4 26 4 10Z" fill={accent} fillOpacity="0.85" />
      <path d="M4 10h62" stroke={accent} strokeWidth="3" strokeLinecap="round" />
      <path d="M12 18c8 6 38 6 46 0" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.4" strokeDasharray="2 3" />
      <ellipse cx="35" cy="40" rx="10" ry="2.5" fill={accent} />
    </svg>
  );
}

/** Savon beldi: a glossy olive-soap sheen over the kraft grain. */
function SavonSurface() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      style={{ backgroundImage: 'radial-gradient(ellipse 70% 35% at 30% 12%, rgb(255 255 255 / 0.22), transparent 70%), radial-gradient(ellipse 50% 30% at 80% 85%, rgb(0 0 0 / 0.16), transparent 70%)' }}
      aria-hidden="true"
    />
  );
}

/** A scoop of black soap pressed into the divider. */
function SavonBand({ theme, compact }: MotifProps) {
  const ink = theme.foregroundColor;
  return (
    <div className="relative z-10 mx-4 flex items-center gap-2" aria-hidden="true">
      <div className="h-[3px] flex-1 rounded-full" style={{ backgroundColor: `color-mix(in srgb, ${ink} 35%, transparent)` }} />
      <span className={`${compact ? 'h-2.5 w-5' : 'h-4 w-8'} rounded-full`} style={{ backgroundColor: theme.labelColor, boxShadow: 'inset 0 -3px 0 rgb(0 0 0 / 0.2)' }} />
      <div className="h-[3px] flex-1 rounded-full" style={{ backgroundColor: `color-mix(in srgb, ${ink} 35%, transparent)` }} />
    </div>
  );
}

/** Smooth river stones stacked at the inline end of the header. */
function StonesHeader({ theme, compact }: MotifProps) {
  const fills = [theme.foregroundColor, `color-mix(in srgb, ${theme.labelColor} 70%, #FFFFFF)`, theme.labelColor];
  return (
    <svg viewBox="0 0 70 60" className={`pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 ${compact ? 'h-10 w-12' : 'h-16 w-20'} opacity-80`} aria-hidden="true">
      <ellipse cx="36" cy="50" rx="30" ry="8" fill={fills[0]} />
      <ellipse cx="34" cy="36" rx="22" ry="7" fill={fills[1]} />
      <ellipse cx="37" cy="24" rx="15" ry="6" fill={fills[2]} />
      <ellipse cx="35" cy="14" rx="9" ry="4.5" fill={fills[0]} fillOpacity="0.7" />
      <ellipse cx="30" cy="22" rx="5" ry="1.5" fill="#FFFFFF" opacity="0.35" />
    </svg>
  );
}

/** A eucalyptus sprig hanging from the tag's eyelet. */
function EucalyptusSurface({ theme }: MotifProps) {
  const accent = theme.labelColor;
  const leaves: [number, number, number][] = [
    [24, 22, -30],
    [16, 30, 20],
    [26, 38, -20],
    [17, 46, 25],
    [25, 54, -15],
  ];
  return (
    <svg viewBox="0 0 40 64" className="pointer-events-none absolute top-6 h-16 w-10 opacity-75 rtl:-scale-x-100" style={{ insetInlineEnd: '0.9rem' }} aria-hidden="true">
      <path d="M22 4 C20 20, 22 40, 20 62" fill="none" stroke={accent} strokeWidth="1.4" />
      {leaves.map(([x, y, rot]) => (
        <ellipse key={y} cx={x} cy={y} rx="5.5" ry="4" fill={accent} fillOpacity="0.55" stroke={accent} strokeWidth="0.8" transform={`rotate(${rot} ${x} ${y})`} />
      ))}
    </svg>
  );
}

/** Steam: soft two-ink curls rising from the inline end. */
function SteamHeader({ theme, compact }: MotifProps) {
  const curl = (x: number) => `M${x} 96 C${x - 14} 76, ${x + 14} 62, ${x} 44 S${x + 12} 18, ${x - 2} 2`;
  return (
    <svg viewBox="0 0 100 100" className={`pointer-events-none absolute -end-4 -top-6 ${compact ? 'size-24' : 'size-32'}`} aria-hidden="true">
      <g fill="none" strokeLinecap="round" style={{ filter: 'blur(1.5px)' }}>
        {[34, 56, 78].map((x, i) => (
          <path key={x} d={curl(x)} stroke={i % 2 ? theme.labelColor : theme.foregroundColor} strokeWidth={9 - i * 2} strokeOpacity="0.28" />
        ))}
      </g>
      <g fill="none" strokeLinecap="round">
        {[34, 56, 78].map((x) => (
          <path key={x} d={curl(x)} stroke={theme.foregroundColor} strokeWidth="1.2" strokeOpacity="0.5" transform="translate(2 1)" />
        ))}
      </g>
    </svg>
  );
}

/** Hammam tiles: an arcade of small niches instead of the star band. */
function HammamTileBand({ theme, compact }: MotifProps) {
  const h = compact ? 16 : 26;
  const w = h * 0.8;
  return (
    <div
      className="relative z-10"
      style={{
        height: h,
        backgroundColor: '#FFFFFF',
        backgroundImage: `radial-gradient(ellipse ${w * 0.32}px ${h * 0.42}px at 50% 62%, ${theme.primaryColor} 96%, transparent 100%), linear-gradient(${theme.primaryColor}, ${theme.primaryColor})`,
        backgroundSize: `${w}px ${h}px, ${w * 0.64}px ${h * 0.4}px`,
        backgroundPosition: `0 0, ${w * 0.18}px ${h * 0.62}px`,
        backgroundRepeat: 'repeat-x',
        borderBlock: `1.5px solid ${theme.primaryColor}`,
      }}
      aria-hidden="true"
    />
  );
}

/** Folded towels stacked on the stub, each with a woven stripe. */
function TowelStackHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  const accent = theme.labelColor;
  return (
    <svg viewBox="0 0 70 50" className="pointer-events-none absolute end-4 top-3 h-12 w-[4.5rem] opacity-55" aria-hidden="true">
      {[30, 16, 2].map((y, i) => (
        <g key={y}>
          <rect x={6 + i * 3} y={y} width={56 - i * 6} height="13" rx="6" fill="#FFFFFF" stroke={ink} strokeWidth="1.4" />
          <path d={`M${10 + i * 3} ${y + 9}h${48 - i * 6}`} stroke={accent} strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}

/** Ghassoul clay: a speckled earth texture. */
function ClaySurface({ theme }: MotifProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 opacity-25"
      style={{
        backgroundImage: `radial-gradient(circle, ${theme.foregroundColor} 0.7px, transparent 1.1px), radial-gradient(circle, #FFFFFF 0.9px, transparent 1.3px)`,
        backgroundSize: '9px 9px, 13px 13px',
        backgroundPosition: '0 0, 4px 6px',
      }}
      aria-hidden="true"
    />
  );
}

/** A clay bowl with a scoop of ghassoul. */
function ClayBowlHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const ink = theme.foregroundColor;
  return (
    <svg viewBox="0 0 64 48" className="pointer-events-none absolute end-6 top-2 h-12 w-16 opacity-55" aria-hidden="true">
      <path d="M8 20c4-8 12-6 18-10 6 4 16 0 22 6 4 2 8 2 10 4" fill={theme.labelColor} />
      <path d="M4 20h56c0 14-12 24-28 24S4 34 4 20Z" fill="none" stroke={ink} strokeWidth="2" />
      <path d="M50 8 58 2" stroke={ink} strokeWidth="2" strokeLinecap="round" />
      <path d="M44 14 50 8" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export const SPA_MOTIFS: Record<string, Motif> = {
  'hammam-dome': { header: DomeHeader },
  'copper-tassa': { header: TassaHeader, surface: HammeredSurface },
  'savon-beldi': { surface: SavonSurface, band: SavonBand },
  'river-stones': { header: StonesHeader },
  eucalyptus: { surface: EucalyptusSurface },
  steam: { header: SteamHeader },
  'hammam-tile': { band: HammamTileBand },
  'towel-stack': { header: TowelStackHeader },
  ghassoul: { header: ClayBowlHeader, surface: ClaySurface },
};
