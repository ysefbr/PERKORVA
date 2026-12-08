import { TableWrap } from '@lp/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { axisLabels, unitLabel } from './display.js';

/**
 * Visits per day (B-03, one series): columns ≤ 24 px, 4 px rounded data end, square at the baseline,
 * 2 px gap, recessive axis, no legend (the title names the series). Hover and keyboard focus show a
 * tooltip; the table view below carries every value (dataviz rules). Brand-600 in light mode and
 * brand-500 in dark mode, both validated ≥ 3:1 against their surface.
 */
export interface SeriesPoint {
  bucket: string;
  visits: number;
  points: number;
}

const W = 640;
const H = 160;
const PAD_BOTTOM = 2;
const PAD_TOP = 8;

/** Column path: flat at the baseline, 4 px rounded corners at the top. */
function column(x: number, w: number, y: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** `pointsUnit` is null when points only repeat the visit count (one per visit): then they are not shown. */
export function VisitsChart({ series, title, pointsUnit }: { series: SeriesPoint[]; title: string; pointsUnit: { singular: string | null; plural: string } | null }) {
  const { t, i18n } = useTranslation();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...series.map((s) => s.visits));
  const slot = W / Math.max(1, series.length);
  const bar = Math.min(24, slot - 2);
  const plotH = H - PAD_BOTTOM - PAD_TOP;
  const day = (b: string) => new Date(`${b}T00:00:00`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });
  const h = hover !== null ? series[hover] : null;
  const labels = new Map(axisLabels(series.length).map((l) => [l.index, l.anchor] as const));
  const labelX = (i: number, anchor: 'start' | 'middle' | 'end') => (anchor === 'start' ? i * slot : anchor === 'end' ? (i + 1) * slot : i * slot + slot / 2);

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="font-semibold">{title}</figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title} onPointerLeave={() => setHover(null)}>
          <line x1={0} x2={W} y1={PAD_TOP + plotH / 2} y2={PAD_TOP + plotH / 2} className="stroke-charcoal/10 dark:stroke-white/10" strokeDasharray="4 4" strokeWidth={1} />
          <line x1={0} x2={W} y1={H - PAD_BOTTOM} y2={H - PAD_BOTTOM} className="stroke-charcoal/20 dark:stroke-white/20" strokeWidth={1} />
          {series.map((s, i) => {
            const x = i * slot + (slot - bar) / 2;
            const bh = (s.visits / max) * plotH;
            return (
              <g
                key={s.bucket}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${day(s.bucket)}: ${s.visits}`}
                onPointerEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="outline-none"
              >
                {/* hit target: the whole slot, taller than the mark */}
                <rect x={i * slot} y={0} width={slot} height={H - PAD_BOTTOM} fill="transparent" />
                {s.visits > 0 ? <path d={column(x, bar, H - PAD_BOTTOM - bh, bh)} className={`fill-brand-600 transition dark:fill-accent-cyan ${hover !== null && hover !== i ? 'opacity-50' : ''}`} /> : null}
              </g>
            );
          })}
        </svg>
        {/* Axis text is HTML, not SVG: it keeps a readable size however wide the chart is drawn. */}
        <span className="pointer-events-none absolute right-0 top-0 text-[11px] text-neutral-500 tabular-nums" aria-hidden="true">
          {max}
        </span>
        <div className="relative h-4 text-[11px] text-neutral-500" dir="ltr" aria-hidden="true">
          {[...labels].map(([i, anchor]) => (
            <span key={i} className="absolute top-0 whitespace-nowrap" style={{ left: `${(labelX(i, anchor) / W) * 100}%`, transform: anchor === 'middle' ? 'translateX(-50%)' : anchor === 'end' ? 'translateX(-100%)' : undefined }}>
              {day(series[i]!.bucket)}
            </span>
          ))}
        </div>
        {h ? (
          <div role="tooltip" className="pointer-events-none absolute top-0 rounded-xl border border-charcoal/10 bg-white px-3 py-2 text-xs text-charcoal shadow-md dark:border-white/15 dark:bg-charcoal-soft dark:text-offwhite" style={{ insetInlineStart: `${Math.min(80, ((hover! + 0.5) / series.length) * 100)}%` }}>
            <p>
              <strong>{h.visits}</strong> {t('dashboard.visitsWord', { count: h.visits })}
            </p>
            {pointsUnit ? (
              <p>
                <strong>{h.points}</strong> {unitLabel(h.points, pointsUnit.singular, pointsUnit.plural)}
              </p>
            ) : null}
            <p className="text-neutral-500">{day(h.bucket)}</p>
          </div>
        ) : null}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-neutral-600 dark:text-neutral-400">{t('dashboard.tableView')}</summary>
        <TableWrap className="mt-2">
          <table className="w-full text-start">
          <thead>
            <tr className="text-neutral-500">
              <th className="text-start font-medium">{t('dashboard.day')}</th>
              <th className="text-end font-medium">{t('dashboard.visitsWord')}</th>
              {pointsUnit ? <th className="text-end font-medium">{pointsUnit.plural}</th> : null}
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.bucket}>
                <td>{day(s.bucket)}</td>
                <td className="text-end">{s.visits}</td>
                {pointsUnit ? <td className="text-end">{s.points}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      </details>
    </figure>
  );
}
