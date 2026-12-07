import { rand } from '../geometry.js';
import type { Motif, MotifProps } from './index.js';

/**
 * Nail studio motif pack (ADR 0021): swatch wheel, polish drips, French tips, glitter top coat,
 * chrome sheen, nail chart, gel lamp, press-on set, lacquer drops. Colours come from the theme only
 * (plus white/black neutrals); no text.
 */

const NAIL = 'M0 30V11a9 9 0 0 1 18 0v19Z';

/** Half a swatch wheel: wedges of shades fanning from the header's inline-end edge. */
function SwatchWheelHeader({ theme, compact }: MotifProps) {
  const shades = [theme.labelColor, theme.foregroundColor, `color-mix(in srgb, ${theme.labelColor} 55%, #FFFFFF)`, `color-mix(in srgb, ${theme.foregroundColor} 40%, ${theme.primaryColor})`, `color-mix(in srgb, ${theme.labelColor} 70%, #000000)`, '#FFFFFF'];
  const n = shades.length;
  return (
    <svg viewBox="0 0 60 120" className={`pointer-events-none absolute end-0 top-1/2 -translate-y-1/2 ${compact ? 'h-24 w-12' : 'h-32 w-16'} rtl:-scale-x-100`} aria-hidden="true">
      {shades.map((c, i) => {
        const a0 = Math.PI / 2 + (Math.PI * i) / n;
        const a1 = Math.PI / 2 + (Math.PI * (i + 1)) / n;
        const r = 58;
        return <path key={i} d={`M60 60 L${60 + r * Math.cos(a0)} ${60 + r * Math.sin(a0)} A${r} ${r} 0 0 1 ${60 + r * Math.cos(a1)} ${60 + r * Math.sin(a1)} Z`} fill={c} stroke={theme.primaryColor} strokeWidth="2" />;
      })}
      <circle cx="60" cy="60" r="10" fill={theme.primaryColor} />
    </svg>
  );
}

/** Polish dripping from the label's rule. */
function PolishDripBand({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  const h = compact ? 10 : 18;
  const drips = [0.12, 0.27, 0.46, 0.63, 0.84];
  return (
    <svg viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" className="relative z-10 mx-5 block w-[calc(100%-2.5rem)]" style={{ height: h }} aria-hidden="true">
      <rect width="100" height="2.4" fill={accent} />
      {drips.map((x, i) => {
        const len = h * (0.45 + rand(i + 3) * 0.5);
        return <path key={x} d={`M${x * 100 - 2.2} 2 L${x * 100 - 1.4} ${len - 2.6} A1.8 2.6 0 0 0 ${x * 100 + 1.4} ${len - 2.6} L${x * 100 + 2.2} 2 Z`} fill={accent} />;
      })}
    </svg>
  );
}

/** A row of French-manicure nails, white tips up, under the till-roll header. */
function FrenchTipBand({ theme, compact }: MotifProps) {
  const ink = theme.foregroundColor;
  const count = compact ? 7 : 9;
  return (
    <div className="relative z-10 mx-4 flex justify-between" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <svg key={i} viewBox="-1 -1 20 32" className={compact ? 'h-4 w-2.5' : 'h-7 w-[1.1rem]'}>
          <path d={NAIL} fill={`color-mix(in srgb, ${theme.labelColor} 22%, #FFFFFF)`} stroke={ink} strokeOpacity="0.45" strokeWidth="1.2" />
          <path d="M0 11a9 9 0 0 1 18 0v2C12 10 6 10 0 13Z" fill="#FFFFFF" stroke={ink} strokeOpacity="0.45" strokeWidth="1.2" />
        </svg>
      ))}
    </div>
  );
}

/** Glitter top coat: specks of two inks and a few white flecks. */
function GlitterHeader({ theme, compact }: MotifProps) {
  const n = compact ? 26 : 46;
  return (
    <svg viewBox="0 0 100 100" className={`pointer-events-none absolute ${compact ? '-end-8 -top-6 size-24' : '-end-10 -top-6 size-32'}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const a = rand(i + 1) * Math.PI * 2;
        const d = Math.sqrt(rand(i + 7)) * 46;
        const r = 0.8 + rand(i + 13) * 2.4;
        const fill = i % 5 === 0 ? '#FFFFFF' : i % 2 ? theme.labelColor : theme.foregroundColor;
        return <circle key={i} cx={56 + d * Math.cos(a)} cy={44 + d * Math.sin(a)} r={r} fill={fill} opacity={0.75} style={{ mixBlendMode: i % 5 === 0 ? 'normal' : 'multiply' }} />;
      })}
    </svg>
  );
}

/** Mirror-chrome sheen sweeping across the enamel field. */
function ChromeSurface() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      style={{ backgroundImage: 'linear-gradient(115deg, transparent 18%, rgb(255 255 255 / 0.65) 30%, transparent 42%, transparent 58%, rgb(255 255 255 / 0.4) 66%, transparent 74%)' }}
      aria-hidden="true"
    />
  );
}

/** Nail chart: a band of tips in graded shades replaces the tile band. */
function NailChartBand({ theme, compact }: MotifProps) {
  const count = compact ? 8 : 11;
  return (
    <div className="relative z-10 flex justify-between bg-white px-3 py-1.5" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const pct = Math.round(15 + (i / (count - 1)) * 85);
        return (
          <svg key={i} viewBox="-1 -1 20 32" className={compact ? 'h-4 w-2.5' : 'h-6 w-4'}>
            <path d={NAIL} fill={`color-mix(in srgb, ${theme.labelColor} ${pct}%, ${theme.primaryColor})`} stroke={theme.foregroundColor} strokeOpacity="0.25" strokeWidth="1" />
          </svg>
        );
      })}
    </div>
  );
}

function PlainHeader() {
  return null;
}

/** Gel lamp: a dome with curing rays, inside the deco inner frame. */
function GelLampHeader({ theme, compact }: MotifProps) {
  const accent = theme.labelColor;
  return (
    <>
      <div className="pointer-events-none absolute inset-2 rounded-t-[2.6rem] rounded-b-lg border" style={{ borderColor: `color-mix(in srgb, ${accent} 45%, transparent)` }} aria-hidden="true" />
      {compact ? null : (
        <svg viewBox="0 0 70 50" className="pointer-events-none absolute end-3 top-1/2 h-11 w-16 -translate-y-1/2 opacity-45" aria-hidden="true">
          <path d="M8 40a27 24 0 0 1 54 0Z" fill="none" stroke={accent} strokeWidth="2" />
          <path d="M4 40h62" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
          {[-50, -25, 0, 25, 50].map((deg) => (
            <path key={deg} d="M35 34v-6" stroke={accent} strokeWidth="1.6" strokeLinecap="round" transform={`rotate(${deg} 35 40)`} />
          ))}
        </svg>
      )}
    </>
  );
}

/** A sheet of press-on tips, die-cut like stickers. */
function PressOnHeader({ theme, compact }: MotifProps) {
  if (compact) return null;
  const tips: [number, number, number][] = [
    [6, 18, -14],
    [26, 8, -4],
    [46, 6, 4],
    [66, 12, 12],
    [84, 26, 22],
  ];
  return (
    <svg viewBox="0 0 110 60" className="pointer-events-none absolute end-4 top-2 h-14 w-24 opacity-70 rtl:-scale-x-100" aria-hidden="true">
      {tips.map(([x, y, rot]) => (
        <g key={x} transform={`translate(${x} ${y}) rotate(${rot} 9 15)`}>
          <path d={NAIL} fill="#FFFFFF" transform="scale(1.12) translate(-1 -1)" />
          <path d={NAIL} fill={theme.labelColor} />
        </g>
      ))}
    </svg>
  );
}

/** Lacquer drops scattered toward the inline end of the header. */
function LacquerHeader({ theme, compact }: MotifProps) {
  const n = compact ? 6 : 11;
  return (
    <div className="lp-fade-start pointer-events-none absolute inset-y-0 end-0 w-1/2" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const size = 8 + Math.round(rand(i + 5) * 10);
        return (
          <svg
            key={i}
            viewBox="0 0 24 24"
            className="absolute"
            style={{ left: `${(rand(i * 3 + 1) * 85).toFixed(1)}%`, top: `${(rand(i * 5 + 2) * 75).toFixed(1)}%`, width: size, height: size, transform: `rotate(${Math.round(rand(i + 9) * 60 - 30)}deg)` }}
          >
            <path d="M12 3c3.6 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.4-6.4 6-11Z" fill={i % 3 ? theme.labelColor : theme.foregroundColor} opacity="0.7" />
          </svg>
        );
      })}
    </div>
  );
}

export const NAILS_MOTIFS: Record<string, Motif> = {
  'swatch-wheel': { header: SwatchWheelHeader },
  'polish-drip': { band: PolishDripBand },
  'french-tip': { band: FrenchTipBand },
  glitter: { header: GlitterHeader },
  'chrome-powder': { surface: ChromeSurface },
  'nail-chart': { header: PlainHeader, band: NailChartBand },
  'gel-lamp': { header: GelLampHeader },
  'press-on': { header: PressOnHeader },
  'lacquer-drops': { header: LacquerHeader },
};
