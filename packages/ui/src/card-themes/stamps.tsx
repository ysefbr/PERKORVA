import { useId, type ReactNode } from 'react';
import { PEBBLES, roughCircle, starPoints } from './geometry.js';
import { LAYOUTS, layoutOf } from './layouts.js';
import { DEFAULT_CARD_THEME, onAccent, type ResolvedCardTheme, type StampShape } from './specs.js';


export function StampIcon({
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

  if (isTradeGlyph(shape)) {
    return (
      <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
        <circle cx="12" cy="12" r="10.5" fill={filled ? accent : emptyFill} stroke={stroke} strokeWidth="1.3" strokeDasharray={filled ? undefined : '2.5 2'} />
        <g fill="none" stroke={filled ? fgOnAccent : emptyStroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          {TRADE_GLYPHS[shape]}
        </g>
      </svg>
    );
  }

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

    case 'pole':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          <defs>
            <clipPath id={`pl-${uid}`}>
              <rect x="7.5" y="2" width="9" height="20" rx="4.5" />
            </clipPath>
          </defs>
          {filled ? (
            <g clipPath={`url(#pl-${uid})`}>
              <rect x="7.5" y="2" width="9" height="20" fill={fgOnAccent} />
              {[0, 1, 2, 3, 4, 5].map((k) => (
                <rect key={k} x="-4" y={k * 6 - 6} width="32" height="3" fill={accent} transform="rotate(-32 12 12)" />
              ))}
            </g>
          ) : null}
          <rect x="7.5" y="2" width="9" height="20" rx="4.5" fill="none" stroke={stroke} strokeWidth="1.5" strokeDasharray={filled ? undefined : '2.5 2'} />
        </svg>
      );

    case 'stud':
      return (
        <svg viewBox="0 0 24 24" className={sizeClass} aria-hidden="true">
          {filled ? (
            <>
              <circle cx="12" cy="12" r="8.5" fill={accent} stroke={`color-mix(in srgb, ${accent} 70%, #000000)`} strokeWidth="1.2" />
              <circle cx="9.5" cy="9.5" r="2.6" fill="#FFFFFF" opacity="0.45" />
            </>
          ) : (
            <circle cx="12" cy="12" r="8.5" fill={emptyFill} stroke={emptyStroke} strokeWidth="1.3" strokeDasharray="2.5 2" />
          )}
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

type TradeGlyph = 'scissors' | 'razor' | 'towel' | 'foam' | 'cup' | 'bean' | 'heart' | 'curl' | 'sparkle' | 'mirror' | 'polish-drop' | 'nail-tip' | 'swatch' | 'stone' | 'leaf' | 'droplet' | 'palm' | 'bubble' | 'tyre' | 'plate' | 'dumbbell' | 'check';
const isTradeGlyph = (shape: StampShape): shape is TradeGlyph => Object.hasOwn(TRADE_GLYPHS, shape);

/** Line glyphs drawn inside a round token (category packs, ADR 0021). */
const TRADE_GLYPHS: Record<TradeGlyph, ReactNode> = {
  scissors: (
    <>
      <circle cx="8.6" cy="16" r="2.3" />
      <circle cx="15.4" cy="16" r="2.3" />
      <path d="M10.2 14.3 16 6.5M13.8 14.3 8 6.5" />
    </>
  ),
  razor: (
    <>
      <path d="M6.5 13.8 13.8 6.5l2.4 2.4-7.3 7.3Z" />
      <path d="M13 13.2l4.3 4.3" />
    </>
  ),
  towel: (
    <>
      <circle cx="12" cy="12" r="5.2" />
      <path d="M12 9.6a2.4 2.4 0 1 1-2.4 2.4" />
    </>
  ),
  foam: (
    <>
      <circle cx="9.4" cy="13.6" r="2.7" />
      <circle cx="14.6" cy="10.6" r="3.1" />
      <circle cx="13.6" cy="16.4" r="1.6" />
    </>
  ),
  cup: (
    <>
      <path d="M6.8 9.2h8.4v3.4a4.2 4.2 0 0 1-8.4 0Z" />
      <path d="M15.2 10.2h.9a1.7 1.7 0 0 1 0 3.4h-1.1" />
      <path d="M5.8 18.4h10.4" />
    </>
  ),
  bean: (
    <g transform="rotate(32 12 12)">
      <ellipse cx="12" cy="12" rx="4.4" ry="6.2" />
      <path d="M11.2 6.4c2.4 2.2-1.6 5.6.8 11.2" />
    </g>
  ),
  heart: <path d="M12 17.6s-5.6-3.2-5.6-7.1a2.9 2.9 0 0 1 5.6-1.2 2.9 2.9 0 0 1 5.6 1.2c0 3.9-5.6 7.1-5.6 7.1Z" />,
  curl: <path d="M7.4 17.4c4.6.4 8.4-2.2 8.4-6a3.4 3.4 0 0 0-6.8 0 1.9 1.9 0 0 0 3.8 0" />,
  sparkle: (
    <>
      <path d="M11 5.5c.6 3.4 2.6 5.4 6 6-3.4.6-5.4 2.6-6 6-.6-3.4-2.6-5.4-6-6 3.4-.6 5.4-2.6 6-6Z" />
      <path d="M17 5.6v2.8M15.6 7h2.8" />
    </>
  ),
  mirror: (
    <>
      <circle cx="12" cy="9.6" r="4.3" />
      <path d="M12 13.9v4.9M10.3 18.8h3.4M10.1 8.4a2.3 2.3 0 0 1 1.7-1.3" />
    </>
  ),
  'polish-drop': (
    <>
      <path d="M12 5.4c2.9 3.7 4.7 6.3 4.7 8.6a4.7 4.7 0 0 1-9.4 0c0-2.3 1.8-4.9 4.7-8.6Z" />
      <path d="M10 14.4a2 2 0 0 0 1.4 1.8" />
    </>
  ),
  'nail-tip': (
    <>
      <path d="M8.6 18.4V10a3.4 3.4 0 0 1 6.8 0v8.4" />
      <path d="M8.6 11.4c2-1.5 4.8-1.5 6.8 0" />
    </>
  ),
  swatch: (
    <>
      <circle cx="12" cy="8.9" r="3.3" />
      <circle cx="8.7" cy="14.6" r="3.3" />
      <circle cx="15.3" cy="14.6" r="3.3" />
    </>
  ),
  stone: (
    <>
      <ellipse cx="12" cy="16.4" rx="5.8" ry="2.3" />
      <ellipse cx="12" cy="12.1" rx="4.3" ry="1.9" />
      <ellipse cx="12" cy="8.3" rx="2.9" ry="1.6" />
    </>
  ),
  leaf: (
    <>
      <path d="M6.6 17.4C6.6 10.2 10.8 6.6 17.4 6.6c0 6.6-3.6 10.8-10.8 10.8Z" />
      <path d="M6.6 17.4 13.4 10.6" />
    </>
  ),
  droplet: (
    <>
      <path d="M12 4.8c2.3 3 3.8 5.1 3.8 7a3.8 3.8 0 0 1-7.6 0c0-1.9 1.5-4 3.8-7Z" />
      <path d="M6.4 18.4c1.9.9 3.7.9 5.6 0s3.7-.9 5.6 0" />
    </>
  ),
  palm: (
    <>
      <path d="M8.4 13.2V8.6a1.2 1.2 0 0 1 2.4 0v3.6M10.8 12V6.8a1.2 1.2 0 0 1 2.4 0V12M13.2 12V7.6a1.2 1.2 0 0 1 2.4 0v5.6" />
      <path d="M15.6 13.2c0 3.2-1.8 5.2-4.4 5.2-2 0-3.2-1-4.2-2.6l-1.4-2.4a1.1 1.1 0 0 1 1.9-1.1l.9 1.3V13" />
    </>
  ),
  bubble: (
    <>
      <circle cx="13" cy="10.4" r="4.9" />
      <path d="M10.4 9a2.8 2.8 0 0 1 2.1-1.8" />
      <circle cx="7.4" cy="16.6" r="2" />
      <circle cx="15.6" cy="17.6" r="1.2" />
    </>
  ),
  tyre: (
    <>
      <circle cx="12" cy="12" r="6.4" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 5.6v2.4M12 16v2.4M5.6 12H8M16 12h2.4" />
    </>
  ),
  plate: (
    <>
      <circle cx="12" cy="12" r="6.6" />
      <circle cx="12" cy="12" r="3.6" />
      <circle cx="12" cy="12" r="1.1" />
    </>
  ),
  dumbbell: (
    <>
      <path d="M8.2 12h7.6" />
      <rect x="5.4" y="8.2" width="2.8" height="7.6" rx="1" />
      <rect x="15.8" y="8.2" width="2.8" height="7.6" rx="1" />
      <path d="M4 10.4v3.2M20 10.4v3.2" />
    </>
  ),
  check: <path d="M7.2 12.4l3.3 3.3 6.3-7.2" />,
};

/** Chalk tallies: four strokes and a slash per group of five. */
export function TallyGroups({ earned, required, accent }: { earned: number; required: number; accent: string }) {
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
  const look = LAYOUTS[layoutOf(theme)];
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
