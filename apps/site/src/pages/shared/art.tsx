import { ArrowDown, ArrowRight, Check, Gift } from 'lucide-react';
import { SITE } from '../../env.js';
import type { Content } from '../../content/schema.js';
import { fillCount } from '../../client/mock-copy.js';
import { Icon, Logo } from './ui.js';

/** Seeded jagged circle: the edge of a rubber-stamp ink mark. */
const INK_PATH = (() => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const n = 36;
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const r = 45 + (rnd() - 0.5) * 4.5;
    d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`;
  }
  return `${d}Z`;
})();

export function InkMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={className}>
      <path d={INK_PATH} className="fill-stamp" fillOpacity="0.93" />
      <circle cx="50" cy="50" r="35" fill="none" stroke="#fbf8f2" strokeOpacity="0.45" strokeWidth="2.5" strokeDasharray="1.5 5" />
      <path d="M33 51l11 11 23-25" fill="none" stroke="#fbf8f2" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A decorative, NON-scannable QR-like pattern (finder squares + seeded modules). */
function FakeQr({ className = 'size-28', light = false }: { className?: string; light?: boolean }) {
  const n = 21;
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const inFinder = (x: number, y: number) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inFinder(x, y) && rnd() > 0.52) d += `M${x} ${y}h1v1h-1z`;
  for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]] as const) d += `M${fx} ${fy}h7v7h-7zM${fx + 1} ${fy + 1}v5h5v-5zM${fx + 2} ${fy + 2}h3v3h-3z`;
  return (
    <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} aria-hidden="true" shapeRendering="crispEdges" className={className}>
      <path d={d} fill={light ? '#fbf8f2' : '#161411'} fillRule="evenodd" />
    </svg>
  );
}

const CARD_TONES = {
  paper: 'bg-card text-ink',
  ink: 'bg-ink text-paper',
  stamp: 'bg-stamp-ink text-white',
  sage: 'bg-sage text-white',
  clay: 'bg-clay text-white',
} as const;
export type CardTone = keyof typeof CARD_TONES;

/**
 * The customer's loyalty card as a physical object (illustration; texts are copy, nothing is data).
 * `animate` presses the stamps in one by one on load; `landing` makes the last stamp land (with a ring of dots) when
 * the card's `.reveal` ancestor comes into view.
 */
export function PaperCard({ m, filled = 6, tone = 'paper', animate = true, landing = false, className = '' }: { m: Content['home']['mock']; filled?: number; tone?: CardTone; animate?: boolean; landing?: boolean; className?: string }) {
  const onPaper = tone === 'paper';
  return (
    <div
      aria-hidden="true"
      className={`relative flex aspect-[1.586] w-full flex-col rounded-[1.35rem] p-[6%] shadow-[0_1px_0_rgb(255_255_255/0.6)_inset,0_40px_70px_-30px_rgb(22_20_17/0.55),0_12px_24px_-12px_rgb(22_20_17/0.25)] ring-1 ring-ink/10 ${CARD_TONES[tone]} ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p data-card-business="" className="font-display text-[clamp(1rem,2.4vw,1.55rem)] font-bold leading-tight">
            {m.business}
          </p>
          <p className={`mt-0.5 text-[clamp(0.7rem,1.4vw,0.85rem)] ${onPaper ? 'text-muted' : ''}`}>{m.hello}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 font-mono text-[0.65rem] ${onPaper ? 'bg-ink/5' : 'bg-black/25'}`} dir="ltr">
          K7M4Q2
        </span>
      </div>
      <ol className="stamps mt-auto grid grid-cols-8 gap-[3%]">
        {Array.from({ length: 8 }, (_, i) => (
          <li
            key={i}
            className={`relative aspect-square rounded-full border-[1.5px] border-dashed ${onPaper ? 'border-ink/30' : 'border-current/50'} ${i === filled && animate ? 'slot-next' : ''}`}
          >
            {i < filled ? <InkMark className={`absolute -inset-[14%] ${animate ? 'stamp-mark' : ''} ${landing && i === filled - 1 ? 'final-stamp' : ''}`} /> : null}
            {landing && i === filled - 1 ? (
              <span className="final-burst absolute inset-0">
                {Array.from({ length: 8 }, (_, k) => (
                  <span key={k} />
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      <div className={`mt-[5%] flex items-end justify-between gap-3 border-t border-dashed pt-[4%] ${onPaper ? 'border-ink/20' : 'border-current/30'}`}>
        <p className="font-mono text-[clamp(0.65rem,1.3vw,0.8rem)] font-semibold">{fillCount(m.progress, filled)}</p>
        <Logo className={`size-5 ${onPaper ? '' : 'opacity-90'}`} />
      </div>
    </div>
  );
}

/** Slot centres of the old card (viewBox 340 × 214), filled from the reading start. */
const OLD_SLOTS = Array.from({ length: 8 }, (_, i) => 36 + i * 38.3);
const OLD_SHAPE = 'M10 0H318L340 22V204Q340 214 330 214H10Q0 214 0 204V10Q0 0 10 0Z';

/**
 * A worn paper punch card (decorative SVG): yellowed edges, foxing, a coffee ring, a crease, a dog-eared corner, a
 * rusty staple bleeding into the paper, the rust ghost of a paperclip, and three faded, patchy hand stamps. Filters
 * are SVG attributes (no inline styles, CSP-safe); one instance per page (fixed ids).
 */
export function OldPaperCard({ m, rtl }: { m: Content['home']['mock']; rtl: boolean }) {
  const x = (v: number) => (rtl ? 340 - v : v);
  const ink = '#3b2f22';
  return (
    <svg viewBox="0 0 340 214" aria-hidden="true" className="block h-auto w-full overflow-visible">
      <defs>
        <filter id="old-rough" x="-3%" y="-3%" width="106%" height="106%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="3" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="old-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="11" />
          <feColorMatrix values="0 0 0 0 0.36  0 0 0 0 0.25  0 0 0 0 0.12  0 0 0 0.55 -0.12" />
        </filter>
        <filter id="old-stain" x="-60%" y="-60%" width="220%" height="220%">
          <feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="8" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G" />
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id="old-ink" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="5" result="t" />
          <feColorMatrix in="t" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2.6 0 0 0 1.85" result="holes" />
          <feComposite in="SourceGraphic" in2="holes" operator="in" />
        </filter>
        {/* Corrosion: a warped, soft rust wash with dark speckled grit on top, so stains read as rust, not blur */}
        <filter id="old-corrode" x="-60%" y="-60%" width="220%" height="220%">
          <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="4" result="warp" />
          <feDisplacementMap in="SourceGraphic" in2="warp" scale="12" xChannelSelector="R" yChannelSelector="G" result="shape" />
          <feGaussianBlur in="shape" stdDeviation="1.8" result="soft" />
          <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" seed="21" result="grit" />
          <feColorMatrix in="grit" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 2.4 -0.95" result="gritA" />
          <feComposite in="soft" in2="gritA" operator="in" result="speck" />
          <feComponentTransfer in="soft" result="wash">
            <feFuncA type="linear" slope="0.5" />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode in="wash" />
            <feMergeNode in="speck" />
            <feMergeNode in="speck" />
          </feMerge>
        </filter>
        <radialGradient id="old-bloom">
          <stop offset="0" stopColor="#5e260b" />
          <stop offset="0.45" stopColor="#9a4517" />
          <stop offset="1" stopColor="#c0773a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="old-age" cx="48%" cy="44%" r="78%">
          <stop offset="0.5" stopColor="#efe4c8" />
          <stop offset="0.85" stopColor="#e0caa0" />
          <stop offset="1" stopColor="#c7a774" />
        </radialGradient>
        <linearGradient id="old-rust" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c27a3e" />
          <stop offset="0.5" stopColor="#8f4318" />
          <stop offset="1" stopColor="#5a2a10" />
        </linearGradient>
        <clipPath id="old-clip">
          <path d={OLD_SHAPE} />
        </clipPath>
      </defs>
      <g filter="url(#old-rough)">
        <path d={OLD_SHAPE} fill="url(#old-age)" />
        <g clipPath="url(#old-clip)">
          <rect width="340" height="214" filter="url(#old-grain)" />
          {/* Foxing and a coffee ring */}
          {[
            [x(214), 30, 5, 0.22],
            [x(232), 46, 3, 0.18],
            [x(92), 190, 6, 0.16],
            [x(306), 182, 4, 0.2],
            [x(160), 96, 3, 0.12],
          ].map(([cx, cy, r, o]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="#8a5a2b" fillOpacity={o} filter="url(#old-stain)" />
          ))}
          <circle cx={x(250)} cy="82" r="30" fill="#8b5a2b" fillOpacity="0.05" stroke="#7a4a20" strokeOpacity="0.2" strokeWidth="2.5" filter="url(#old-stain)" />
          {/* Crease */}
          <path d="M122 0L136 214" stroke="#fffaf0" strokeOpacity="0.45" strokeWidth="1.3" />
          <path d="M123.6 0L137.6 214" stroke="#5a4325" strokeOpacity="0.14" strokeWidth="1" />
          {/* Rust: bleed and drip under the staple, and the ghost of a paperclip on the far edge */}
          <g filter="url(#old-corrode)">
            <ellipse cx={x(60)} cy="13" rx="34" ry="12" fill="#a24d1b" fillOpacity="0.62" />
            <ellipse cx={x(60)} cy="12" rx="20" ry="6" fill="#6e2f0f" fillOpacity="0.7" />
            <path d={`M${x(68)} 16Q${x(71)} 34 ${x(67)} 58Q${x(65)} 40 ${x(63)} 18Z`} fill="#93441a" fillOpacity="0.55" />
            <path d={`M${x(49)} 16Q${x(51)} 26 ${x(48)} 36Q${x(46)} 26 ${x(46)} 17Z`} fill="#93441a" fillOpacity="0.42" />
            <rect x={rtl ? 8 : 312} y="62" width="20" height="86" rx="10" fill="none" stroke="#8f4119" strokeOpacity="0.6" strokeWidth="3.2" />
            <rect x={rtl ? 13 : 317} y="76" width="10" height="56" rx="5" fill="none" stroke="#8f4119" strokeOpacity="0.45" strokeWidth="2.6" />
            <circle cx={x(322)} cy="198" r="11" fill="url(#old-bloom)" fillOpacity="0.85" />
          </g>
          {/* The hole the tack left */}
          <circle cx={x(322)} cy="198" r="1.9" fill="#2c1306" />
        </g>
        {/* Dog-eared corner */}
        <path d="M318 0L340 22H318Z" fill="#3b2f22" fillOpacity="0.12" transform="translate(-1.5 2)" />
        <path d="M318 0L340 22H318Z" fill="#d6bf93" />
      </g>
      {/* Printed face */}
      <text x={rtl ? 316 : 24} y="44" direction={rtl ? 'rtl' : 'ltr'} textAnchor="start" className="font-display" fontSize="21" fontWeight="700" fill={ink} fillOpacity="0.82">
        {m.business}
      </text>
      <path d="M24 56H140" transform={rtl ? 'translate(176 0)' : undefined} stroke={ink} strokeOpacity="0.25" strokeWidth="1" />
      {OLD_SLOTS.map((cx, i) => (
        <circle key={i} cx={x(cx)} cy="136" r="13" fill="none" stroke={ink} strokeOpacity="0.38" strokeWidth="1.3" />
      ))}
      {/* Three hand stamps in faded violet ink, the third slightly off its slot */}
      {[0, 1, 2].map((i) => (
        <g key={i} filter="url(#old-ink)" transform={`translate(${x(OLD_SLOTS[i]!) + (i === 2 ? 4 : 0)} ${136 + (i === 2 ? -3 : 0)}) rotate(${[-14, 9, 23][i]}) scale(0.3) translate(-50 -50)`}>
          <path d={INK_PATH} fill="#4b3f7a" fillOpacity="0.68" />
          <path d="M33 51l11 11 23-25" fill="none" stroke="#efe4c8" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ))}
      <path d="M24 168H316" stroke={ink} strokeOpacity="0.28" strokeWidth="1" strokeDasharray="4 4" />
      <text x={rtl ? 316 : 24} y="192" direction={rtl ? 'rtl' : 'ltr'} textAnchor="start" className="font-mono" fontSize="11" fill={ink} fillOpacity="0.7">
        {fillCount(m.progress, 3)}
      </text>
      {/* The rusty staple, pitted and flaking at its legs */}
      <g transform={`rotate(${rtl ? 8 : -8} ${x(60)} 12)`}>
        <rect x={x(60) - 17} y="9.3" width="34" height="4.8" rx="2.4" fill="url(#old-rust)" />
        <rect x={x(60) - 14} y="10" width="9" height="1.1" rx="0.5" fill="#e2a46a" fillOpacity="0.5" />
        {[
          [-6, 12.6, 1.1],
          [3, 10.4, 0.9],
          [9, 12.8, 1.2],
        ].map(([dx, cy, r]) => (
          <circle key={dx} cx={x(60) + dx!} cy={cy} r={r} fill="#4a1d08" fillOpacity="0.8" />
        ))}
        <circle cx={x(60) - 16} cy="11.7" r="2.2" fill="#3d1806" />
        <circle cx={x(60) + 16} cy="11.7" r="2.2" fill="#3d1806" />
      </g>
    </svg>
  );
}

/**
 * Before → after (decorative): a worn paper card stamped by hand, then the same card as a digital one. The digital
 * card is wiped in by scroll where `animation-timeline: view()` exists; everywhere else it simply shows (styles.css).
 */
export function PaperToDigital({ m, rtl }: { m: Content['home']['mock']; rtl: boolean }) {
  return (
    <div aria-hidden="true" className="switch-stage grid items-center gap-5 md:grid-cols-[1fr_auto_1fr] md:gap-6 lg:grid-cols-1 lg:gap-0">
      <div className="switch-paper mx-auto w-[min(90%,21rem)] md:w-full lg:mx-0 lg:w-[70%] lg:justify-self-start">
        <div className="-rotate-3 drop-shadow-[0_18px_18px_rgb(59_42_20/0.35)]">
          <OldPaperCard m={m} rtl={rtl} />
        </div>
      </div>
      <span className="mx-auto inline-flex size-10 items-center justify-center rounded-full bg-ink text-paper lg:hidden dark:bg-chalk dark:text-night">
        <Icon icon={ArrowDown} className="size-5 md:hidden" />
        <Icon icon={ArrowRight} className="hidden size-5 md:block rtl:-scale-x-100" />
      </span>
      <div className="switch-wipe relative mx-auto w-[min(86%,20rem)] md:w-full lg:mx-0 lg:-mt-[16%] lg:w-[72%] lg:justify-self-end">
        <PaperCard m={m} tone="stamp" filled={5} animate={false} />
      </div>
    </div>
  );
}

/** Owner dashboard in a browser frame (decorative): four tiles and a week of visits, all sample figures. */
const DASH_FIGURES = ['48', '31', '9', '2'];
const DASH_BARS = ['h-[45%]', 'h-[62%]', 'h-[38%]', 'h-[70%]', 'h-[84%]', 'h-full', 'h-[28%]'];
export function DashboardMock({ m, week, sample }: { m: Content['home']['owner']['mock']; week: string[]; sample: string }) {
  const labels = [m.visits, m.returning, m.rewards, m.review];
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-[1.25rem] bg-card text-ink shadow-[0_40px_70px_-40px_rgb(15_23_42/0.45)] ring-1 ring-ink/10 dark:bg-night-2 dark:text-chalk dark:ring-night-line">
      <div className="flex items-center gap-2 border-b border-ink/10 px-4 py-3 dark:border-night-line">
        <span className="size-2.5 rounded-full bg-ink/15 dark:bg-chalk/20" />
        <span className="size-2.5 rounded-full bg-ink/15 dark:bg-chalk/20" />
        <span className="size-2.5 rounded-full bg-ink/15 dark:bg-chalk/20" />
        <span className="ms-3 h-5 flex-1 rounded-full bg-ink/[0.05] dark:bg-chalk/[0.06]" />
        <span className="ms-3 rounded-full bg-clay/10 px-2.5 py-1 font-mono text-[0.65rem] font-semibold text-clay dark:bg-clay/25 dark:text-chalk">{sample}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
        {labels.map((label, i) => (
          <div key={label} className="flex flex-col justify-between gap-3 rounded-xl bg-paper p-3 dark:bg-night">
            <span className="text-[0.7rem] leading-snug text-muted dark:text-dim">{label}</span>
            <span className={`font-display text-3xl font-bold tabular-nums ${i === 3 ? 'text-clay dark:text-[#e08a63]' : ''}`}>{DASH_FIGURES[i]}</span>
          </div>
        ))}
      </div>
      <div className="flex h-40 items-end gap-2 px-4 pb-4 sm:gap-3">
        {DASH_BARS.map((h, i) => (
          <div key={week[i]} className="dash-col flex h-full flex-1 flex-col items-center gap-2">
            <div className="flex w-full flex-1 items-end">
              <span className={`dash-bar block w-full rounded-t-md ${i === 5 ? 'bg-stamp-ink dark:bg-ember' : 'bg-stamp-ink/35 dark:bg-ember/35'} ${h}`} />
            </div>
            <span className="text-[0.65rem] text-muted dark:text-dim">{week[i]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Phone with three screens for the "how it works" story; `data-story` picks the visible one. */
export function StoryPhone({ c, fixed }: { c: Content; fixed?: 1 | 2 | 3 }) {
  const m = c.home.mock;
  return (
    <div className="flex flex-col items-center gap-5">
      <div aria-hidden="true" data-story-phone="" data-story={String(fixed ?? 1)} className="relative mx-auto w-[16.5rem] sm:w-[17.5rem]">
        <div className="story-aura absolute -inset-10 -z-10 rounded-full bg-[radial-gradient(closest-side,rgb(0_245_212/0.18),transparent)]" />
        <div className="relative aspect-[9/18.5] rounded-[2.7rem] bg-ink p-2.5 shadow-[0_50px_80px_-40px_rgb(15_23_42/0.65)] ring-1 ring-white/10">
          <div className="absolute start-1/2 top-4 z-20 h-5 w-20 -translate-x-1/2 rounded-full bg-ink rtl:translate-x-1/2" />
          <div className="relative h-full overflow-hidden rounded-[2.2rem] bg-card text-ink">
            {/* 1 — the customer shows the QR code */}
            <div data-screen="1" className="story-screen absolute inset-0 flex flex-col px-5 pb-6 pt-12">
              <p className="font-display text-lg font-bold">{m.business}</p>
              <p className="text-xs text-muted">{m.hello}</p>
              <div className="story-qr my-auto rounded-2xl bg-white p-3 shadow-[0_10px_30px_-15px_rgb(15_23_42/0.35)] ring-1 ring-ink/10">
                <FakeQr className="w-full" />
              </div>
              <p className="flex items-center justify-between font-mono text-[0.7rem] text-muted">
                <span>{m.member}</span>
                <span dir="ltr">K7M4Q2</span>
              </p>
            </div>
            {/* 2 — the team scans and confirms */}
            <div data-screen="2" className="story-screen absolute inset-0 flex flex-col items-center bg-ink-2 px-5 pb-6 pt-14 text-paper">
              <div className="story-brackets relative mt-4 size-48">
                <FakeQr className="absolute inset-5 opacity-80" light />
                {['start-0 top-0 border-s-4 border-t-4 rounded-ss-2xl', 'end-0 top-0 border-e-4 border-t-4 rounded-se-2xl', 'bottom-0 start-0 border-b-4 border-s-4 rounded-es-2xl', 'bottom-0 end-0 border-b-4 border-e-4 rounded-ee-2xl'].map((p) => (
                  <span key={p} className={`story-corner absolute size-9 border-stamp ${p}`} />
                ))}
                <span className="scan-line absolute inset-x-3 top-3 h-0.5 rounded-full bg-stamp shadow-[0_0_14px_3px_rgb(0_245_212/0.55)]" />
              </div>
              <div className="story-confirm mt-auto flex w-full items-center gap-3 rounded-2xl bg-card p-3 text-ink">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-sage text-white">
                  <Icon icon={Check} className="size-5" />
                </span>
                <span className="text-sm font-semibold">{m.confirmed}</span>
              </div>
            </div>
            {/* 3 — the reward unlocks */}
            <div data-screen="3" className="story-screen absolute inset-0 flex flex-col px-5 pb-6 pt-12">
              <p className="font-display text-lg font-bold">{m.business}</p>
              <p className="font-mono text-xs text-muted" dir="ltr">
                8 / 8
              </p>
              <ol className="stamps my-auto grid grid-cols-4 gap-3">
                {Array.from({ length: 8 }, (_, i) => (
                  <li key={i} className="relative aspect-square rounded-full border-[1.5px] border-dashed border-ink/30">
                    <InkMark className="stamp-mark absolute -inset-[12%]" />
                  </li>
                ))}
              </ol>
              <div className="story-reward flex items-center gap-3 rounded-2xl bg-stamp-ink p-3 text-white">
                <Icon icon={Gift} className="size-6 shrink-0" />
                <span className="text-sm font-semibold">{m.reward}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      {fixed ? null : (
        <div role="group" aria-label={c.nav.howItWorks} className="flex items-center gap-2">
          {c.home.steps.map((s, i) => (
            <button
              key={s.title}
              type="button"
              data-story-dot={String(i + 1)}
              aria-label={`${i + 1}. ${s.title}`}
              aria-pressed={i === 0}
              className="story-dot inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1 transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp-ink"
            >
              <span aria-hidden="true" className="story-dot-bar block h-2 w-2 rounded-full bg-ink/25 transition-all duration-300 dark:bg-chalk/25" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Rotating circular seal (decorative). The ring spins as its own element, so it stays on the compositor. */
export function Seal({ className = '', id }: { className?: string; id: string }) {
  const text = `${SITE.product} ✳ `.repeat(3);
  return (
    <div aria-hidden="true" className={className}>
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full animate-spin-slow">
        <defs>
          <path id={id} d="M100,100 m-76,0 a76,76 0 1,1 152,0 a76,76 0 1,1 -152,0" />
        </defs>
        <text className="fill-current font-mono text-[17px] font-semibold tracking-[0.32em]" direction="ltr">
          <textPath href={`#${id}`}>{text}</textPath>
        </text>
      </svg>
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full">
        <circle cx="100" cy="100" r="52" className="fill-stamp" />
        <path d="M78 101l15 15 30-33" fill="none" stroke="#fbf8f2" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** Mini visual on each earning-model ticket. */
export function ModelVisual({ kind }: { kind: 'per_visit' | 'per_service' | 'per_amount' }) {
  if (kind === 'per_visit')
    return (
      <div className="mv-visit flex gap-1.5" dir="ltr">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className={`size-5 rounded-full ${i < 5 ? 'mv-dot bg-stamp' : `border-[1.5px] border-dashed border-ink/30 dark:border-chalk/30 ${i === 5 ? 'mv-next relative' : ''}`}`} />
        ))}
      </div>
    );
  if (kind === 'per_service')
    return (
      <div className="mv-service flex gap-2 font-mono text-sm font-semibold" dir="ltr">
        {['+10', '+15', '+5'].map((x, i) => (
          <span key={x} className={`mv-pill rounded-full px-3 py-1.5 ${i === 1 ? 'mv-pill-featured bg-stamp-ink text-white dark:bg-ember dark:text-night' : 'bg-ink/[0.07] dark:bg-chalk/10'}`}>
            {x}
          </span>
        ))}
      </div>
    );
  return (
    <div className="mv-amount flex items-center gap-3 font-mono text-sm font-semibold" dir="ltr">
      <span className="mv-amt rounded-full bg-ink/[0.07] px-3 py-1.5 dark:bg-chalk/10">45.000</span>
      <Icon icon={ArrowRight} className="mv-arrow size-4 opacity-60" />
      <span className="mv-bonus rounded-full bg-stamp-ink px-3 py-1.5 text-white dark:bg-ember dark:text-night">+45</span>
    </div>
  );
}
