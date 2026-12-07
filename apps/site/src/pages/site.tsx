import type { ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Download,
  Gift,
  Languages,
  Mail,
  Moon,
  MapPin,
  MessageCircle,
  Palette,
  Plus,
  QrCode,
  Scale,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Users,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { formatMillimes } from '@lp/contracts/money';
import { CategoryIcon } from '@lp/ui/category-icons';
import { INDEXABLE, SITE } from '../env.js';
import { CATEGORY_COPY } from '../content/categories.js';
import { CONTENT, fill } from '../content/index.js';
import { LOCALES, type Content, type Locale } from '../content/schema.js';
import type { Category, Plan, Snapshot } from '../snapshot/types.js';

/**
 * Page templates of the public website (plan §P15.3, §P15.5), rendered to static HTML at build time with
 * react-dom/server. No React reaches the browser: interactive parts are `data-island` elements wired by
 * the small vanilla script in src/client (menu, price toggle, contact form, story, 3D hero). Category
 * pages come from ONE generic template and the category data; no category-code conditional anywhere.
 *
 * Design (ADR 0019): the paper stamp card, reinvented. Warm paper, ink and one stamp red; a display
 * grotesque; tickets, stamps and cards as the visual language instead of generic icon tiles. Motion is
 * CSS (stamps pressing, scroll-driven reveals) plus a lazily loaded WebGL hero on large screens; all of
 * it stops under prefers-reduced-motion. Logical properties only (RTL-safe); no letter-spacing on Arabic.
 */
export interface PageContext {
  locale: Locale;
  /** Path after the locale, without slashes ("" for home, "pricing", "businesses/x"). */
  path: string;
  snapshot: Snapshot;
  assets: { css: string; js: string; fonts?: { latin: string; arabic: string } };
}

export const slugOf = (code: string) => code.replace(/_/g, '-');
const href = (l: Locale, path: string) => `/${l}/${path ? `${path}/` : ''}`;
const abs = (l: Locale, path: string) => `${SITE.url}${href(l, path)}`;
const DIR: Record<Locale, 'rtl' | 'ltr'> = { fr: 'ltr', ar: 'rtl', en: 'ltr' };

export function signupUrl(l: Locale, hints: { plan?: string; category?: string } = {}): string {
  const q = new URLSearchParams({ lang: l, ...(hints.plan ? { plan: hints.plan } : {}), ...(hints.category ? { category: hints.category } : {}) });
  return `${SITE.appUrl}/register?${q.toString()}`;
}

function useC(l: Locale) {
  const c = CONTENT[l];
  const t = (s: string, vars: Record<string, string | number> = {}) => fill(s, { PRODUCT: SITE.product, ...vars });
  return { c, t };
}

/** Plans that are shown: entitlement lines in plain words; wallets only when enabled in production. */
export function planLines(c: Content, p: Plan): string[] {
  const t = (s: string, v: Record<string, string>) => fill(s, v);
  const e = p.entitlements;
  const lines: string[] = [];
  for (const key of ['customers_limit', 'seats_limit', 'branches_limit', 'services_limit'] as const) {
    if (e[key] === undefined) continue;
    lines.push(t(c.pricing.entitlements[key], { value: e[key] === null ? c.pricing.unlimited : String(e[key]) }));
  }
  if (Array.isArray(e.earning_models)) {
    const names = (e.earning_models as string[]).map((m) => c.pricing.earningModels[m as keyof Content['pricing']['earningModels']] ?? m);
    lines.push(t(c.pricing.entitlements.earning_models, { models: names.join(', ') }));
  }
  const flags = ['custom_branding', 'analytics_advanced', 'notifications', 'export', ...(SITE.wallets ? (['apple_wallet', 'google_wallet'] as const) : [])] as const;
  for (const key of flags) if (e[key] === true) lines.push(c.pricing.entitlements[key]);
  return lines;
}

export const price = (amountMinor: number, l: Locale, currency: string) => formatMillimes(amountMinor, l, currency);

// ───────────────────────────── type & building blocks ─────────────────────────────

/** Display headings: tight Latin tracking, none on Arabic (it would break letter joining). */
const DISPLAY = 'font-display font-bold tracking-[-0.035em] rtl:tracking-normal';
const MUTED = 'text-muted dark:text-dim';
const RULE = 'border-ink/15 dark:border-night-line';

const Container = ({ children, className = '', ...rest }: { children: ReactNode; className?: string } & Record<`data-${string}`, string>) => (
  <div className={`mx-auto w-full max-w-7xl px-5 sm:px-8 ${className}`} {...rest}>
    {children}
  </div>
);

const Icon = ({ icon: I, className = 'size-6' }: { icon: LucideIcon; className?: string }) => <I aria-hidden="true" className={className} strokeWidth={1.75} />;

/** PERKORVA geometric ribbon "P" monogram. */
export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={`shrink-0 text-ink dark:text-ember ${className}`}>
      <path
        d="M22 10h19c10.5 0 18 7.2 18 17s-7.5 17-18 17H28.5c-4.2 0-7.5 2.7-8.7 6.5L17 58H9v-9.5c0-8.6 6.7-15.5 15.5-15.5H40c5.5 0 9.5-3.4 9.5-8S45.5 17 40 17H29v11.5h-9V10z"
        fill="currentColor"
      />
      <path
        d="M20 34.5c-6.2 2.2-11 8-11 15V58h8.5c5.8 0 10.5-4.7 10.5-10.5V43h-8v4.5c0 1.4-1.1 2.5-2.5 2.5H16v-.5c0-3.5 2.2-6.6 5.5-7.8l-1.5-7.2z"
        fill="currentColor"
        opacity="0.88"
      />
    </svg>
  );
}

function Wordmark() {
  return (
    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap sm:gap-2.5" dir="ltr">
      <Logo className="size-7 shrink-0 text-ink sm:size-8 dark:text-ember" />
      <span className="font-display text-lg font-extrabold tracking-[-0.02em] sm:text-xl">{SITE.product}</span>
    </span>
  );
}

/** Small mono label with a stamp dot, above section titles. */
const Kicker = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <p className={`flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.16em] rtl:tracking-normal ${MUTED} ${className}`}>
    <span aria-hidden="true" className="kicker-dot size-2 shrink-0 rounded-full bg-stamp" />
    {children}
  </p>
);

function Cta({ href: to, children, hint, variant = 'primary', size = 'lg', className = '' }: { href: string; children: ReactNode; hint?: string; variant?: 'primary' | 'secondary' | 'stamp'; size?: 'md' | 'lg'; className?: string }) {
  const v = {
    primary: 'bg-ink text-paper hover:bg-stamp-ink hover:shadow-[0_12px_28px_-10px_rgb(15_23_42/0.35)] dark:bg-chalk dark:text-night dark:hover:bg-ember dark:hover:shadow-[0_12px_28px_-10px_rgb(45_212_191/0.3)]',
    stamp: 'bg-stamp-ink text-white hover:bg-ink hover:shadow-[0_12px_28px_-10px_rgb(15_118_110/0.45)] dark:bg-ember dark:text-night dark:hover:bg-chalk dark:hover:shadow-[0_12px_28px_-10px_rgb(45_212_191/0.35)]',
    secondary: 'text-ink ring-1 ring-ink/25 hover:bg-ink/5 dark:text-chalk dark:ring-chalk/30 dark:hover:bg-chalk/10',
  }[variant];
  const s = size === 'lg' ? 'min-h-12 px-5 text-sm sm:min-h-13 sm:px-7 sm:text-base' : 'min-h-11 px-5 text-sm';
  return (
    <a
      href={to}
      {...(variant !== 'secondary' ? { 'data-cta': hint ?? 'trial' } : {})}
      className={`group inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-all duration-300 active:scale-[0.98] md:hover:-translate-y-0.5 sm:gap-2.5 ${s} ${v} ${className}`}
    >
      {children}
      <Icon icon={ArrowRight} className="size-4 transition-transform duration-300 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
    </a>
  );
}

function SectionHead({ id, kicker, title, text, className = '' }: { id: string; kicker?: string; title: string; text?: string; className?: string }) {
  return (
    <div className={`reveal mb-14 max-w-3xl ${className}`}>
      {kicker ? <Kicker className="mb-5">{kicker}</Kicker> : null}
      <h2 id={id} className={`${DISPLAY} text-[clamp(2.1rem,4.5vw,3.5rem)] leading-[1.02] rtl:leading-[1.4]`}>
        {title}
      </h2>
      {text ? <p className={`mt-5 max-w-2xl text-lg ${MUTED}`}>{text}</p> : null}
    </div>
  );
}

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

function InkMark({ className = '' }: { className?: string }) {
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
} as const;

/**
 * The customer's loyalty card as a physical object (illustration; texts are copy, nothing is data).
 * `animate` presses the stamps in one by one on load.
 */
function PaperCard({ m, filled = 6, tone = 'paper', animate = true, className = '' }: { m: Content['home']['mock']; filled?: number; tone?: keyof typeof CARD_TONES; animate?: boolean; className?: string }) {
  const onPaper = tone === 'paper';
  return (
    <div
      aria-hidden="true"
      className={`relative flex aspect-[1.586] w-full flex-col rounded-[1.35rem] p-[6%] shadow-[0_1px_0_rgb(255_255_255/0.6)_inset,0_40px_70px_-30px_rgb(22_20_17/0.55),0_12px_24px_-12px_rgb(22_20_17/0.25)] ring-1 ring-ink/10 ${CARD_TONES[tone]} ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-display text-[clamp(1rem,2.4vw,1.55rem)] font-bold leading-tight">{m.business}</p>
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
            {i < filled ? <InkMark className={`absolute -inset-[14%] ${animate ? 'stamp-mark' : ''}`} /> : null}
          </li>
        ))}
      </ol>
      <div className={`mt-[5%] flex items-end justify-between gap-3 border-t border-dashed pt-[4%] ${onPaper ? 'border-ink/20' : 'border-current/30'}`}>
        <p className="font-mono text-[clamp(0.65rem,1.3vw,0.8rem)] font-semibold">{m.progress}</p>
        <Logo className={`size-5 ${onPaper ? '' : 'opacity-90'}`} />
      </div>
    </div>
  );
}

/** Phone with three screens for the "how it works" story; `data-story` picks the visible one. */
function StoryPhone({ c, fixed }: { c: Content; fixed?: 1 | 2 | 3 }) {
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
function Seal({ className = '', id }: { className?: string; id: string }) {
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

const OG_LOCALE: Record<Locale, string> = { fr: 'fr_TN', ar: 'ar_TN', en: 'en_US' };
/** One static share image per locale (P15.6), generated by scripts/og-images.ts into public/og/. */
export const OG_IMAGE = { width: 1200, height: 630, path: (l: Locale) => `/og/${l}.png` } as const;

/**
 * `noindex`: pages that must stay reachable but out of search results (the 404 pages, legal texts until
 * they are published). They are also left out of sitemap.xml. Every non-production build is noindex anyway.
 */
function Head({ ctx, title, description, jsonLd, noindex = false }: { ctx: PageContext; title: string; description: string; jsonLd?: object[]; noindex?: boolean }) {
  const { c } = useC(ctx.locale);
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <title>{title}</title>
      <meta name="description" content={description} />
      {/* Placeholder: the pre-render step puts the theme script here (inline, allowed by its CSP hash). */}
      <meta name="x-theme-script" content="" />
      <meta name="theme-color" content="#f5f5f5" media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content="#14161b" media="(prefers-color-scheme: dark)" />
      {!INDEXABLE ? <meta name="robots" content="noindex, nofollow" /> : noindex ? <meta name="robots" content="noindex, follow" /> : null}
      <link rel="canonical" href={abs(ctx.locale, ctx.path)} />
      {LOCALES.map((l) => (
        <link key={l} rel="alternate" hrefLang={l} href={abs(l, ctx.path)} />
      ))}
      <link rel="alternate" hrefLang="x-default" href={abs('fr', ctx.path)} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={SITE.product} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={abs(ctx.locale, ctx.path)} />
      <meta property="og:locale" content={OG_LOCALE[ctx.locale]} />
      {LOCALES.filter((l) => l !== ctx.locale).map((l) => (
        <meta key={l} property="og:locale:alternate" content={OG_LOCALE[l]} />
      ))}
      <meta property="og:image" content={`${SITE.url}${OG_IMAGE.path(ctx.locale)}`} />
      <meta property="og:image:type" content="image/png" />
      <meta property="og:image:width" content={String(OG_IMAGE.width)} />
      <meta property="og:image:height" content={String(OG_IMAGE.height)} />
      <meta property="og:image:alt" content={`${SITE.product} — ${c.meta.tagline}`} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={`${SITE.url}${OG_IMAGE.path(ctx.locale)}`} />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="icon" href="/favicon.ico" sizes="32x32" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      {ctx.assets.fonts ? <link rel="preload" href={`/${ctx.locale === 'ar' ? ctx.assets.fonts.arabic : ctx.assets.fonts.latin}`} as="font" type="font/woff2" crossOrigin="anonymous" /> : null}
      <link rel="stylesheet" href={`/${ctx.assets.css}`} />
      <script type="module" src={`/${ctx.assets.js}`} />
      {/* Structured data travels as an escaped attribute; the pre-render step turns it into JSON-LD
          (no dangerouslySetInnerHTML, §25). */}
      {(jsonLd ?? []).map((d, i) => (
        <meta key={i} name="x-jsonld" content={JSON.stringify(d)} />
      ))}
    </head>
  );
}

function Header({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  const l = ctx.locale;
  const links: [string, string][] = [
    ['features', c.nav.features],
    ['how-it-works', c.nav.howItWorks],
    ['pricing', c.nav.pricing],
    ['customers', c.nav.customers],
    ['contact', c.nav.contact],
  ];
  const navLink =
    'inline-flex min-h-11 items-center whitespace-nowrap px-2.5 text-[0.95rem] text-ink-2 decoration-stamp decoration-2 underline-offset-[0.55em] transition-colors hover:text-stamp-ink aria-[current=page]:font-semibold aria-[current=page]:underline dark:text-chalk/85 dark:hover:text-ember';
  return (
    <header data-island="header" className="site-header sticky top-0 z-40 border-b border-ink/10 bg-paper/95 backdrop-blur-sm transition-[box-shadow,background-color] duration-300 pt-[env(safe-area-inset-top)] dark:border-night-line dark:bg-night/95">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-2 focus:rounded focus:bg-card focus:px-3 focus:py-2">
        {c.nav.skip}
      </a>
      <Container className="flex flex-wrap items-center gap-y-2 py-2.5 sm:py-3 lg:flex-nowrap lg:gap-x-4">
        <div className="flex w-full flex-nowrap items-center justify-between gap-2 lg:contents">
          <a href={href(l, '')} aria-label={`${SITE.product} — ${c.nav.home}`} className="shrink-0">
            <Wordmark />
          </a>
          <div className="no-scrollbar flex min-w-0 shrink items-center gap-1.5 overflow-x-auto sm:gap-2 lg:order-last lg:shrink-0 lg:overflow-visible">
            <nav aria-label={c.nav.language} className="flex shrink-0 flex-nowrap items-center font-mono text-xs">
              {LOCALES.map((x) => (
                <a
                  key={x}
                  href={href(x, ctx.path)}
                  hrefLang={x}
                  lang={x}
                  aria-label={{ fr: 'FR · Français', ar: 'ع · العربية', en: 'EN · English' }[x]}
                  aria-current={x === l ? 'true' : undefined}
                  className="inline-flex min-h-9 min-w-7 shrink-0 items-center justify-center rounded-full px-1.5 text-muted transition-colors hover:text-ink aria-[current=true]:bg-ink aria-[current=true]:text-paper sm:min-w-9 sm:px-2 dark:text-dim dark:hover:text-chalk dark:aria-[current=true]:bg-chalk dark:aria-[current=true]:text-night"
                >
                  {x === 'ar' ? <span className="text-base leading-none [font-family:system-ui,sans-serif]">ع</span> : x.toUpperCase()}
                </a>
              ))}
            </nav>
            <button
              type="button"
              data-island="theme"
              aria-pressed="false"
              aria-label={c.nav.darkMode}
              title={c.nav.darkMode}
              className="theme-btn inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-2 ring-1 ring-ink/20 transition-all duration-300 hover:bg-ink hover:text-paper active:scale-90 sm:size-10 dark:text-chalk dark:ring-chalk/25 dark:hover:bg-chalk dark:hover:text-night"
            >
              <Icon icon={Moon} className="theme-icon size-[1.15rem] dark:hidden" />
              <Icon icon={Sun} className="theme-icon hidden size-[1.15rem] dark:block" />
            </button>
            <button type="button" data-island="menu" aria-expanded="false" aria-controls="site-nav" className="min-h-9 shrink-0 whitespace-nowrap rounded-full px-2.5 text-xs font-medium ring-1 ring-ink/25 transition-all duration-200 active:scale-95 sm:min-h-11 sm:px-4 sm:text-sm lg:hidden dark:ring-chalk/30">
              {c.nav.menu}
            </button>
            <span className="hidden xl:inline-flex">
              <a href={`${SITE.appUrl}/sign-in`} className={navLink}>
                {c.nav.signIn}
              </a>
            </span>
            <span className="hidden sm:inline-flex">
              <Cta href={signupUrl(l)} size="md">
                {c.nav.startTrial}
              </Cta>
            </span>
          </div>
        </div>
        <nav id="site-nav" data-open="false" aria-label={c.nav.menu} className="nav-drawer max-lg:absolute max-lg:inset-x-0 max-lg:top-full max-lg:z-30 max-lg:grid max-lg:bg-paper max-lg:shadow-[0_24px_48px_-16px_rgb(15_23_42/0.22)] max-lg:dark:bg-night max-lg:dark:shadow-[0_24px_48px_-16px_rgb(0_0_0/0.65)] w-full lg:me-auto lg:ms-4 lg:flex lg:w-auto lg:overflow-visible">
          <div className="min-h-0 overflow-hidden max-lg:max-h-[calc(100dvh-4.5rem)] max-lg:overflow-y-auto lg:contents">
            <ul className="flex flex-col gap-1 border-y border-ink/10 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 max-lg:px-5 sm:max-lg:px-8 lg:flex-row lg:items-center lg:gap-0 lg:border-y-0 lg:p-0 dark:border-night-line">
            {links.map(([p, label]) => (
              <li key={p}>
                <a href={href(l, p)} aria-current={ctx.path === p ? 'page' : undefined} className={navLink}>
                  {label}
                </a>
              </li>
            ))}
            <li className="xl:hidden">
              <a href={`${SITE.appUrl}/sign-in`} className={navLink}>
                {c.nav.signIn}
              </a>
            </li>
            <li className="mt-2 sm:hidden">
              <Cta href={signupUrl(l)} size="md" className="w-full">
                {c.nav.startTrial}
              </Cta>
            </li>
            </ul>
          </div>
        </nav>
      </Container>
    </header>
  );
}

function Footer({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const l = ctx.locale;
  const product: [string, string][] = [
    ['features', c.nav.features],
    ['how-it-works', c.nav.howItWorks],
    ['pricing', c.nav.pricing],
    ['customers', c.nav.customers],
    ['contact', c.nav.contact],
  ];
  const link = 'text-paper/75 transition-colors hover:text-ember dark:text-chalk/75';
  return (
    <footer className="bg-stamp-ink text-white dark:border-t dark:border-night-line dark:bg-night-2 dark:text-chalk">
      <Container className="grid gap-10 pb-10 pt-16 sm:gap-12 sm:pt-20 md:grid-cols-[2fr_1fr_1fr]">
        <div className="flex min-w-0 flex-col gap-4">
          <span className="[&_svg]:text-white dark:[&_svg]:text-ember">
            <Wordmark />
          </span>
          <p className="max-w-sm text-lg text-paper/85 dark:text-chalk/85">{c.meta.tagline}</p>
          <p className="max-w-md text-sm text-paper/65 dark:text-chalk/65">{t(c.footer.notPos)}</p>
        </div>
        <div className="grid grid-cols-2 gap-8 md:contents">
          <nav aria-label={SITE.product}>
            <h2 className="mb-4 font-mono text-xs uppercase tracking-[0.16em] text-paper/65 rtl:tracking-normal dark:text-chalk/65">{SITE.product}</h2>
            <ul className="flex flex-col gap-2.5">
              {product.map(([p, label]) => (
                <li key={p}>
                  <a href={href(l, p)} className={link}>
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label={c.footer.legal}>
            <h2 className="mb-4 font-mono text-xs uppercase tracking-[0.16em] text-paper/65 rtl:tracking-normal dark:text-chalk/65">{c.footer.legal}</h2>
            <ul className="flex flex-col gap-2.5">
              {(['terms', 'privacy', 'dpa', 'imprint'] as const).map((k) => (
                <li key={k}>
                  <a href={href(l, `legal/${k}`)} className={link}>
                    {c.footer[k]}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </Container>
      <Container className="overflow-hidden">
        <svg viewBox="0 0 1000 150" aria-hidden="true" className="block w-full text-paper/[0.07] dark:text-chalk/[0.06]">
          <text x="500" y="146" textAnchor="middle" textLength="990" lengthAdjust="spacingAndGlyphs" fontSize="200" className="fill-current font-display font-extrabold">
            {SITE.product}
          </text>
        </svg>
      </Container>
      <Container className="no-scrollbar flex flex-nowrap items-center justify-between gap-6 overflow-x-auto whitespace-nowrap border-t border-paper/15 py-6 font-mono text-xs text-paper/65 dark:border-night-line dark:text-chalk/65">
        <span>{t(c.footer.rights, { year: new Date().getFullYear() })}</span>
        <span dir="ltr">Français · العربية · English</span>
      </Container>
    </footer>
  );
}

function Shell({ ctx, title, description, jsonLd, noindex, children }: { ctx: PageContext; title: string; description: string; jsonLd?: object[]; noindex?: boolean; children: ReactNode }) {
  const { c } = useC(ctx.locale);
  return (
    <html lang={ctx.locale} dir={DIR[ctx.locale]} data-sentry-dsn={SITE.sentryDsn || undefined} data-env={SITE.env}>
      <Head ctx={ctx} title={title} description={description} {...(jsonLd ? { jsonLd } : {})} {...(noindex ? { noindex } : {})} />
      <body className="grain bg-paper font-sans text-ink antialiased selection:bg-stamp selection:text-white dark:bg-night dark:text-chalk">
        {SITE.env !== 'production' ? <p className="border-b border-line bg-paper-2 px-4 py-2 text-center font-mono text-xs text-ink dark:border-night-line dark:bg-night-2 dark:text-chalk">{c.meta.draftNotice}</p> : null}
        <Header ctx={ctx} />
        <main id="main">{children}</main>
        <Footer ctx={ctx} />
      </body>
    </html>
  );
}

/** Title band of the inner pages. */
function PageHero({ kicker, title, text, children }: { kicker: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <section className={`border-b ${RULE}`}>
      <Container className="py-16 sm:py-24">
        <Kicker>{kicker}</Kicker>
        <h1 className={`${DISPLAY} mt-6 max-w-5xl text-[clamp(2.5rem,6.5vw,5.25rem)] leading-[0.98] rtl:leading-[1.35]`}>{title}</h1>
        {text ? <p className={`mt-6 max-w-2xl text-lg sm:text-xl ${MUTED}`}>{text}</p> : null}
        {children ? <div className="no-scrollbar max-sm:-mx-5 max-sm:px-5 mt-9 flex flex-nowrap gap-3 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">{children}</div> : null}
      </Container>
    </section>
  );
}

function Faq({ id, title, faq, t }: { id: string; title: string; faq: { q: string; a: string }[]; t: (s: string) => string }) {
  return (
    <section aria-labelledby={id} className="py-24">
      <Container className="grid gap-10 lg:grid-cols-[1fr_1.7fr] lg:gap-20">
        <div className="min-w-0">
          <h2 id={id} className={`${DISPLAY} text-[clamp(2.1rem,4.5vw,3.5rem)] leading-[1.02] rtl:leading-[1.4] lg:sticky lg:top-28`}>
            {title}
          </h2>
        </div>
        <div className={`min-w-0 border-t ${RULE}`}>
          {faq.map((f) => (
            <details key={f.q} className={`faq-item group border-b ${RULE}`}>
              <summary className="flex min-h-18 cursor-pointer list-none items-center justify-between gap-6 py-5 font-display text-lg font-semibold sm:text-xl [&::-webkit-details-marker]:hidden">
                {t(f.q)}
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full ring-1 ring-ink/20 transition-all duration-300 group-open:rotate-45 group-open:bg-stamp-ink group-open:text-white group-open:ring-0 motion-reduce:transition-none dark:ring-chalk/25 dark:group-open:bg-ember dark:group-open:text-night">
                  <Icon icon={Plus} className="size-4" />
                </span>
              </summary>
              <p className={`faq-body max-w-2xl pb-7 text-lg ${MUTED}`}>{t(f.a)}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

const faqLd = (faq: { q: string; a: string }[], t: (s: string) => string) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: t(f.q), acceptedAnswer: { '@type': 'Answer', text: t(f.a) } })),
});

// Structured data (P15.6). The logo is a square PNG (Google ignores SVG logos), generated with the share
// images. The contact point appears only once a real address is configured.
const ORG_ID = () => `${SITE.url}/#organization`;
function orgLd(l: Locale) {
  const email = SITE.contactEmail.endsWith('.invalid') ? null : SITE.contactEmail;
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID(),
    name: SITE.product,
    url: SITE.url,
    logo: { '@type': 'ImageObject', url: `${SITE.url}/logo.png`, width: 512, height: 512 },
    description: CONTENT[l].meta.tagline,
    ...(email ? { email, contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email, availableLanguage: ['fr', 'ar', 'en'] } } : {}),
  };
}
const websiteLd = (l: Locale) => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE.url}/#website`,
  name: SITE.product,
  url: abs(l, ''),
  inLanguage: l,
  publisher: { '@id': ORG_ID() },
});
function appLd(ctx: PageContext) {
  const { c, t } = useC(ctx.locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE.product,
    description: t(c.home.description),
    url: abs(ctx.locale, ''),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    publisher: { '@id': ORG_ID() },
    offers: ctx.snapshot.plans
      .filter((p) => p.prices.month)
      .map((p) => ({
        '@type': 'Offer',
        name: p.name,
        url: abs(ctx.locale, 'pricing'),
        price: (p.prices.month!.amountMinor / 1000).toFixed(3),
        priceCurrency: p.prices.month!.currency,
        priceSpecification: { '@type': 'UnitPriceSpecification', price: (p.prices.month!.amountMinor / 1000).toFixed(3), priceCurrency: p.prices.month!.currency, unitCode: 'MON', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' } },
      })),
  };
}
/** Home › … › current page. `trail` is [name, path] after Home. */
function breadcrumbLd(ctx: PageContext, trail: [string, string][]) {
  const { c } = useC(ctx.locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [[c.nav.home, ''] as [string, string], ...trail].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(ctx.locale, path) })),
  };
}

/** Business types as an index: single-row horizontal cards on mobile, 2-col index on md+. */
function CategoryIndex({ ctx, categories }: { ctx: PageContext; categories: Category[] }) {
  return (
    <ul className={`stagger-grid no-scrollbar max-md:-mx-5 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:gap-3 max-md:overflow-x-auto max-md:px-5 max-md:pb-2 md:grid md:grid-cols-2 md:gap-x-14 md:border-t ${RULE}`}>
      {categories.map((cat) => (
        <li key={cat.code} className={`reveal max-md:shrink-0 max-md:snap-start md:border-b ${RULE}`}>
          <a
            href={href(ctx.locale, `businesses/${slugOf(cat.code)}`)}
            className={`group flex min-h-16 items-center gap-3.5 whitespace-nowrap font-display text-lg font-semibold transition-all duration-300 hover:text-stamp-ink active:scale-[0.99] max-md:rounded-2xl max-md:border max-md:bg-card max-md:px-4 max-md:py-3 md:min-h-22 md:gap-5 md:py-4 md:text-2xl dark:hover:text-ember max-md:dark:bg-night-2 ${RULE}`}
          >
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full ring-1 ring-ink/15 transition-all duration-300 group-hover:scale-105 group-hover:bg-stamp-ink group-hover:text-white group-hover:ring-0 md:size-12 dark:ring-chalk/20 dark:group-hover:bg-ember dark:group-hover:text-night">
              <CategoryIcon iconKey={cat.iconKey} className="size-4 md:size-5" />
            </span>
            <span>{cat.name}</span>
            <Icon icon={ArrowUpRight} className="ms-auto size-5 shrink-0 transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1 md:size-6" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function CtaBand({ ctx, title, text }: { ctx: PageContext; title: string; text: string }) {
  const { c } = useC(ctx.locale);
  return (
    <section className="px-3 pb-3 sm:px-5 sm:pb-5">
      <div className="relative overflow-hidden rounded-[2rem] bg-stamp-ink px-6 py-20 text-white sm:px-14 sm:py-28 dark:bg-night-2 dark:ring-1 dark:ring-night-line">
        <Seal id="seal-cta" className="pointer-events-none absolute -bottom-10 -end-10 size-48 text-white/25 opacity-75 sm:-bottom-12 sm:-end-10 sm:size-72 sm:opacity-100 md:-bottom-10 md:-end-6 md:size-96 dark:[&_circle]:fill-ember" />
        <div className="reveal relative max-w-3xl">
          <h2 className={`${DISPLAY} text-[clamp(2.5rem,6vw,5rem)] leading-[0.98] rtl:leading-[1.35]`}>{title}</h2>
          <p className="mt-5 max-w-xl text-lg text-white/90 sm:text-xl dark:text-chalk/85">{text}</p>
          <div className="mt-10">
            <a
              href={signupUrl(ctx.locale)}
              data-cta="trial"
              className="group inline-flex min-h-14 items-center gap-3 rounded-full bg-white px-8 text-lg font-semibold text-ink transition-all duration-300 hover:bg-ink hover:text-white hover:shadow-[0_14px_30px_-10px_rgb(0_0_0/0.35)] active:scale-[0.98] md:hover:-translate-y-0.5 dark:bg-ember dark:text-night dark:hover:bg-chalk"
            >
              {c.nav.startTrial}
              <Icon icon={ArrowRight} className="size-5 transition-transform duration-300 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

function PlanCards({ ctx, plans, level = 2 }: { ctx: PageContext; plans: Plan[]; level?: 2 | 3 }) {
  const { c, t } = useC(ctx.locale);
  const H = level === 2 ? 'h2' : 'h3';
  // The middle plan is drawn as the featured one (a layout choice, no claim attached).
  const featured = plans.length >= 3 ? plans[Math.floor(plans.length / 2)]!.code : null;
  return (
    <div className="flex flex-col items-center gap-10">
      <div data-island="price-toggle" role="radiogroup" aria-label={`${c.pricing.monthly} / ${c.pricing.yearly}`} className="no-scrollbar inline-flex max-w-full flex-nowrap overflow-x-auto rounded-full p-1 ring-1 ring-ink/20 dark:ring-chalk/25">
        {(['month', 'year'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === 'month'}
            data-interval={i}
            className="min-h-11 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-medium text-ink-2 transition-colors aria-checked:bg-ink aria-checked:text-paper sm:px-6 sm:text-base dark:text-chalk/85 dark:aria-checked:bg-chalk dark:aria-checked:text-night"
          >
            {i === 'month' ? c.pricing.monthly : c.pricing.yearly}
          </button>
        ))}
      </div>
      <ul className="stagger no-scrollbar max-md:-mx-5 max-md:flex max-md:w-auto max-md:snap-x max-md:snap-mandatory max-md:gap-4 max-md:self-stretch max-md:overflow-x-auto max-md:px-5 max-md:py-2 md:grid md:w-full md:grid-cols-3 md:items-stretch md:gap-5">
        {plans.map((p) => {
          const hi = p.code === featured;
          return (
            <li
              key={p.code}
              data-plan={p.code}
              className={`reveal relative flex flex-col gap-6 overflow-hidden rounded-[1.75rem] p-6 transition-[opacity,transform,box-shadow] duration-300 max-md:w-[82vw] max-md:max-w-[21rem] max-md:shrink-0 max-md:snap-center md:hover:-translate-y-1.5 sm:gap-7 sm:p-8 ${hi ? 'bg-stamp-ink text-white md:-my-4 md:py-12 md:hover:shadow-[0_24px_50px_-20px_rgb(15_118_110/0.45)] dark:bg-chalk dark:text-night' : 'bg-card text-ink ring-1 ring-ink/10 md:hover:shadow-[0_20px_40px_-24px_rgb(15_23_42/0.2)] dark:bg-night-2 dark:text-chalk dark:ring-night-line'}`}
            >
              {hi ? <InkMark className="ink-float pointer-events-none absolute -end-6 -top-6 size-28 rotate-12 opacity-90" /> : null}
              <H className={`${DISPLAY} text-2xl`}>{p.name}</H>
              {(['month', 'year'] as const).map((i) =>
                p.prices[i] ? (
                  <p key={i} data-interval-price={i} hidden={i === 'year'} className="flex flex-wrap items-baseline gap-x-2">
                    <span data-amount-minor={p.prices[i]!.amountMinor} className="whitespace-nowrap font-display text-[2.25rem] font-bold tracking-[-0.04em] tabular-nums sm:text-5xl" dir="ltr">
                      {price(p.prices[i]!.amountMinor, ctx.locale, p.prices[i]!.currency)}
                    </span>
                    <span className={hi ? 'opacity-75' : MUTED}>{i === 'month' ? c.pricing.perMonth : c.pricing.perYear}</span>
                  </p>
                ) : null,
              )}
              <ul className={`flex flex-col border-t border-dashed pt-6 text-[0.95rem] ${hi ? 'border-current/25' : 'border-ink/20 dark:border-night-line'}`}>
                {planLines(c, p).map((line) => (
                  <li key={line} className="flex items-start gap-3 py-1.5">
                    <Icon icon={Check} className={`mt-0.5 size-4 shrink-0 ${hi ? 'text-stamp' : 'text-stamp-ink dark:text-ember'}`} />
                    <span>{t(line)}</span>
                  </li>
                ))}
              </ul>
              <a
                href={signupUrl(ctx.locale, { plan: p.code })}
                data-cta="trial"
                className={`mt-auto inline-flex min-h-13 items-center justify-center rounded-full px-5 font-semibold transition-colors ${hi ? 'bg-white text-ink hover:bg-stamp dark:bg-stamp-ink dark:text-white dark:hover:bg-ink' : 'bg-stamp-ink text-white hover:bg-ink dark:bg-chalk dark:text-night dark:hover:bg-ember'}`}
              >
                {t(c.pricing.trial, { days: p.trialDays })}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Mini visual on each earning-model ticket. */
function ModelVisual({ kind }: { kind: 'per_visit' | 'per_service' | 'per_amount' }) {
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

// ───────────────────────────── pages ─────────────────────────────

const BENEFIT_ICONS: LucideIcon[] = [Smartphone, ScanLine, ShieldCheck];
const FEATURE_ICONS: LucideIcon[] = [Smartphone, ScanLine, Gift, Scale, BarChart3, Users, MapPin, Download];
const CARD_POINT_ICONS: LucideIcon[] = [Palette, WifiOff, QrCode];

export function Home({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const m = h.mock;
  const cats = ctx.snapshot.categories[ctx.locale];
  const copy = JSON.stringify({ business: m.business, hello: m.hello, next: m.next, reward: m.reward, member: m.member, product: SITE.product, rtl: DIR[ctx.locale] === 'rtl' });
  return (
    <Shell ctx={ctx} title={t(h.title)} description={t(h.description)} jsonLd={[orgLd(ctx.locale), websiteLd(ctx.locale), appLd(ctx), faqLd(h.faq, t)]}>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <Container className="grid items-center gap-6 pb-14 pt-10 sm:pt-16 lg:grid-cols-[1.05fr_1fr] lg:gap-4 lg:pb-20 lg:pt-20">
          <div className="relative z-10 min-w-0">
            <div className="hero-enter hero-enter-1">
              <Kicker>{h.heroBadge}</Kicker>
            </div>
            <h1 className={`${DISPLAY} mt-6 text-[clamp(2.35rem,7.2vw,6rem)] leading-[0.95] rtl:leading-[1.3] sm:mt-7`}>{t(h.heroTitle)}</h1>
            <svg viewBox="0 0 300 16" aria-hidden="true" className="mt-4 h-4 w-56 text-stamp rtl:-scale-x-100">
              <path className="draw" pathLength={1} d="M3 11C58 3 112 3 160 7s92 6 137-2" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
            </svg>
            <p className={`hero-enter hero-enter-2 mt-6 max-w-xl text-lg sm:text-xl ${MUTED}`}>{t(h.heroText)}</p>
            <div className="hero-enter hero-enter-3 no-scrollbar max-sm:-mx-5 max-sm:px-5 mt-9 flex flex-nowrap gap-2.5 overflow-x-auto pb-1 sm:flex-wrap sm:gap-3 sm:overflow-visible sm:pb-0">
              <Cta href={signupUrl(ctx.locale)} variant="stamp">
                {c.nav.startTrial}
              </Cta>
              <Cta href={href(ctx.locale, 'how-it-works')} variant="secondary">
                {h.heroSecondary}
              </Cta>
            </div>
            <ul className={`stagger-fast no-scrollbar max-sm:-mx-5 max-sm:px-5 mt-8 flex flex-nowrap gap-x-5 overflow-x-auto whitespace-nowrap pb-1 font-mono text-[0.8rem] sm:mt-10 sm:flex-wrap sm:gap-x-6 sm:gap-y-2 sm:overflow-visible sm:pb-0 ${MUTED}`}>
              {h.trust.map((x) => (
                <li key={x} className="hero-enter flex shrink-0 items-center gap-2">
                  <Icon icon={Check} className="size-4 shrink-0 text-stamp-ink dark:text-ember" />
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <div data-island="hero3d" data-copy={copy} className="hero-stage touch-pan-y select-none relative mx-auto grid aspect-[11/10] w-full min-w-0 max-w-[40rem] place-items-center sm:aspect-[5/4] lg:aspect-square">
            <Seal id="seal-hero" className="pointer-events-none absolute -top-1 end-0 z-10 size-16 text-ink sm:top-0 sm:size-28 lg:top-2 lg:size-32 dark:text-chalk" />
            <div className="table-card mt-5 w-[min(82%,24rem)] sm:mt-0 sm:w-[min(88%,27rem)]">
              <PaperCard m={m} />
            </div>
          </div>
        </Container>
      </section>

      {/* Business types, as a moving band (decorative; the list with links is further down) */}
      <div aria-hidden="true" className="marquee-band overflow-hidden border-y border-line bg-card py-6 text-ink dark:border-night-line dark:bg-night-2 dark:text-chalk">
        <div className="marquee-track flex w-max animate-marquee">
          {[0, 1].map((k) => (
            <ul key={k} className="flex shrink-0 items-center">
              {[...cats, ...cats].map((cat, i) => (
                <li key={`${cat.code}-${i}`} className="group flex items-center gap-10 pe-10 font-display text-3xl font-semibold sm:text-4xl">
                  <span className="flex items-center gap-4 transition-transform duration-300 group-hover:scale-[1.03]">
                    <CategoryIcon iconKey={cat.iconKey} className="size-7 opacity-70" />
                    {cat.name}
                  </span>
                  <span className="size-3 rounded-full bg-stamp" />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      {/* Benefits */}
      <section aria-label={h.heroBadge} className="py-16 sm:py-24">
        <Container>
          <ul className={`stagger no-scrollbar max-md:-mx-5 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:gap-4 max-md:overflow-x-auto max-md:px-5 max-md:pb-2 md:grid md:grid-cols-3 md:border-t ${RULE}`}>
            {h.benefits.map((b, i) => (
              <li key={b.title} className={`reveal group flex flex-col gap-4 max-md:w-[82vw] max-md:max-w-[20rem] max-md:shrink-0 max-md:snap-start max-md:rounded-2xl max-md:border max-md:bg-card max-md:p-6 md:border-e md:px-8 md:py-10 md:first:ps-0 md:last:border-e-0 md:hover:-translate-y-1 max-md:dark:bg-night-2 ${RULE}`}>
                <div className="flex items-center justify-between">
                  <span className={`font-mono text-sm ${MUTED}`} dir="ltr">
                    0{i + 1}
                  </span>
                  <Icon icon={BENEFIT_ICONS[i]!} className="size-6 text-stamp-ink transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 dark:text-ember" />
                </div>
                <h2 className={`${DISPLAY} text-3xl`}>{b.title}</h2>
                <p className={`text-lg ${MUTED}`}>{b.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* How it works: a phone that follows the steps */}
      <section aria-labelledby="steps" className="bg-paper-2 py-20 sm:py-24 dark:bg-night-2">
        <Container data-island="story" className="grid gap-10 lg:grid-cols-2 lg:gap-24">
          <div className="flex min-w-0 items-center justify-center self-start lg:sticky lg:top-20 lg:h-[calc(100vh-6rem)]">
            <StoryPhone c={c} />
          </div>
          <div className="min-w-0">
            <SectionHead id="steps" kicker={c.nav.howItWorks} title={t(h.stepsTitle)} className="mb-6" />
            <ol data-story-steps="" className="no-scrollbar max-lg:-mx-5 max-lg:flex max-lg:snap-x max-lg:snap-mandatory max-lg:gap-4 max-lg:overflow-x-auto max-lg:px-5 max-lg:pb-2">
              {h.steps.map((s, i) => (
                <li key={s.title} data-step={String(i + 1)} className={`story-step cursor-pointer flex flex-col justify-center gap-4 border-t py-8 transition-[opacity,transform,border-color,box-shadow] duration-300 max-lg:w-[82vw] max-lg:max-w-[20rem] max-lg:shrink-0 max-lg:snap-start max-lg:rounded-2xl max-lg:border max-lg:bg-card max-lg:p-6 lg:min-h-[62vh] lg:py-10 max-lg:dark:bg-night-2 ${RULE}`}>
                  <span className="font-display text-7xl font-bold leading-none text-stamp" dir="ltr" aria-hidden="true">
                    0{i + 1}
                  </span>
                  <h3 className={`${DISPLAY} text-3xl sm:text-4xl`}>{s.title}</h3>
                  <p className={`max-w-md text-lg ${MUTED}`}>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </Container>
      </section>

      {/* Earning models, as tickets */}
      <section aria-labelledby="models" className="py-16 sm:py-24">
        <Container>
          <SectionHead id="models" title={h.modelsTitle} />
          <ul className="stagger no-scrollbar max-md:-mx-5 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:gap-4 max-md:overflow-x-auto max-md:px-5 max-md:pb-2 md:grid md:grid-cols-3 md:gap-5">
            {(['per_visit', 'per_service', 'per_amount'] as const).map((k) => (
              <li key={k} className="reveal max-md:w-[82vw] max-md:max-w-[20rem] max-md:shrink-0 max-md:snap-start">
                <div className="ticket flex h-full flex-col rounded-[1.5rem] bg-card text-ink transition-transform duration-300 md:hover:-translate-y-1.5 dark:bg-night-2 dark:text-chalk">
                  <div className="flex h-[6.5rem] items-center px-7">
                    <ModelVisual kind={k} />
                  </div>
                  <div className="mx-6 border-t-2 border-dashed border-line dark:border-night-line" />
                  <div className="flex flex-col gap-2 p-7">
                    <h3 className={`${DISPLAY} text-2xl`}>{h.models[k].title}</h3>
                    <p className={MUTED}>{h.models[k].text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* The card: your colours */}
      <section aria-labelledby="card" className="overflow-hidden bg-paper-2 py-20 sm:py-24 dark:bg-night-2">
        <Container className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div data-island="fan" className="fan fan-scroll grid min-w-0 place-items-center py-10">
            {(['sage', 'ink', 'stamp'] as const).map((tone) => (
              <div key={tone} data-fan-card={tone} className="fan-card w-[min(68%,18rem)] cursor-pointer sm:w-[min(78%,22rem)] [grid-area:1/1]">
                <PaperCard m={m} tone={tone} filled={tone === 'stamp' ? 7 : 4} animate={false} />
              </div>
            ))}
          </div>
          <div className="min-w-0">
            <SectionHead id="card" title={h.cardTitle} text={h.cardText} className="mb-10" />
            <ul className={`stagger border-t ${RULE}`}>
              {h.cardPoints.map((p, i) => (
                <li key={p} className={`reveal group flex items-center gap-3.5 border-b py-4 text-base font-semibold sm:gap-5 sm:py-5 sm:text-xl ${RULE}`}>
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-transform duration-300 group-hover:scale-110 group-hover:bg-stamp-ink sm:size-11 dark:bg-chalk dark:text-night dark:group-hover:bg-ember">
                    <Icon icon={CARD_POINT_ICONS[i]!} className="size-4 sm:size-5" />
                  </span>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </section>

      {/* Categories */}
      <section aria-labelledby="categories" className="py-24">
        <Container>
          <SectionHead id="categories" kicker={c.nav.businesses} title={h.categoriesTitle} />
          <CategoryIndex ctx={ctx} categories={cats} />
        </Container>
      </section>

      {/* Pricing teaser */}
      <section aria-labelledby="pricing-teaser" className={`border-t py-24 ${RULE}`}>
        <Container>
          <SectionHead id="pricing-teaser" kicker={c.nav.pricing} title={h.pricingTitle} text={h.pricingText} className="mx-auto text-center [&>p:first-child]:justify-center" />
          <PlanCards ctx={ctx} plans={ctx.snapshot.plans} level={3} />
          <p className="mt-12 text-center">
            <a href={href(ctx.locale, 'pricing')} className="group inline-flex items-center gap-2 font-semibold underline decoration-stamp decoration-2 underline-offset-[0.4em]">
              {h.pricingCta}
              <Icon icon={ArrowRight} className="size-4 transition-transform group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
            </a>
          </p>
        </Container>
      </section>

      <Faq id="faq" title={h.faqTitle} faq={h.faq} t={t} />
      <CtaBand ctx={ctx} title={h.finalTitle} text={h.finalText} />
    </Shell>
  );
}

export function Features({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const items = [...c.features.items.map((x, i) => [FEATURE_ICONS[i] ?? Sparkles, x] as const), ...(SITE.wallets ? [[Wallet, c.features.walletItem] as const] : [])];
  return (
    <Shell ctx={ctx} title={t(c.features.title)} description={t(c.features.description)} jsonLd={[breadcrumbLd(ctx, [[c.nav.features, 'features']])]}>
      <PageHero kicker={c.nav.features} title={c.features.heading} text={t(c.features.description)}>
        <Cta href={signupUrl(ctx.locale)} variant="stamp">
          {c.nav.startTrial}
        </Cta>
      </PageHero>
      <section className="py-20" aria-label={c.features.heading}>
        <Container>
          <ul className={`stagger-grid no-scrollbar max-sm:-mx-5 max-sm:flex max-sm:snap-x max-sm:snap-mandatory max-sm:gap-4 max-sm:overflow-x-auto max-sm:px-5 max-sm:pb-2 sm:grid sm:grid-cols-2 sm:border-s sm:border-t lg:grid-cols-4 ${RULE}`}>
            {items.map(([icon, x], i) => (
              <li key={x.title} className={`reveal group flex flex-col gap-4 p-6 transition-colors hover:bg-card max-sm:w-[78vw] max-sm:max-w-[18.5rem] max-sm:shrink-0 max-sm:snap-start max-sm:rounded-2xl max-sm:border max-sm:bg-card sm:border-b sm:border-e sm:p-7 dark:hover:bg-night-2 max-sm:dark:bg-night-2 ${RULE}`}>
                <div className="flex items-center justify-between">
                  <Icon icon={icon} className="size-7 text-stamp-ink transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 dark:text-ember" />
                  <span className={`font-mono text-xs ${MUTED}`} dir="ltr">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                </div>
                <h2 className={`${DISPLAY} mt-6 text-xl`}>{x.title}</h2>
                <p className={MUTED}>{x.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>
      <CtaBand ctx={ctx} title={c.home.finalTitle} text={c.home.finalText} />
    </Shell>
  );
}

export function HowItWorks({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={t(c.how.title)} description={t(c.how.description)} jsonLd={[breadcrumbLd(ctx, [[c.nav.howItWorks, 'how-it-works']])]}>
      <PageHero kicker={c.nav.howItWorks} title={c.how.heading} text={c.how.intro} />
      <section className="py-20" aria-label={c.how.heading}>
        <Container className="grid gap-16 lg:grid-cols-[1.4fr_1fr]">
          <ol className={`min-w-0 border-t ${RULE}`}>
            {c.how.steps.map((s, i) => (
              <li key={s.title} className={`reveal grid grid-cols-[4.5rem_1fr] gap-6 border-b py-10 sm:grid-cols-[7rem_1fr] ${RULE}`}>
                <span className="font-display text-6xl font-bold leading-none text-stamp sm:text-7xl" dir="ltr">
                  {i + 1}
                </span>
                <div>
                  <h2 className={`${DISPLAY} text-2xl sm:text-3xl`}>{s.title}</h2>
                  <p className={`mt-2 text-lg ${MUTED}`}>{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <aside className="relative h-fit min-w-0 overflow-hidden rounded-[1.75rem] bg-stamp-ink p-7 text-white sm:p-9 lg:sticky lg:top-28 dark:bg-night-2 dark:text-chalk dark:ring-1 dark:ring-night-line">
            <InkMark className="absolute -end-8 -top-8 size-32 rotate-12" />
            <Icon icon={ShieldCheck} className="size-8 text-stamp" />
            <h2 className={`${DISPLAY} mt-6 text-3xl`}>{c.how.keepTitle}</h2>
            <p className="mt-4 text-lg text-paper/80 dark:text-chalk/80">{t(c.how.keepText)}</p>
          </aside>
        </Container>
      </section>
      <CtaBand ctx={ctx} title={c.home.finalTitle} text={c.home.finalText} />
    </Shell>
  );
}

/**
 * One generic template for every active category (data from GET /categories; P15.3). Per-category copy
 * (CATEGORY_COPY, keyed by code: a lookup, not a conditional) makes each page specific; a category with
 * no copy yet uses the generic `business` texts.
 */
export function Business({ ctx, category }: { ctx: PageContext; category: Category }) {
  const { c, t } = useC(ctx.locale);
  const vars = { category: category.name };
  const cc = CATEGORY_COPY[ctx.locale][category.code];
  const others = ctx.snapshot.categories[ctx.locale].filter((x) => x.code !== category.code);
  const path = `businesses/${slugOf(category.code)}`;
  const title = t(cc?.title ?? c.business.title, vars);
  const examples = cc?.examples ?? [{ title: c.business.exampleTitle, text: c.business.exampleText }];
  const jsonLd = [breadcrumbLd(ctx, [[category.name, path]])];
  return (
    <Shell ctx={ctx} title={title} description={t(cc?.description ?? c.business.description, vars)} jsonLd={jsonLd}>
      <section className={`overflow-hidden border-b ${RULE}`}>
        <Container className="grid items-center gap-12 py-16 sm:py-20 lg:grid-cols-[1.15fr_1fr]">
          <div className="min-w-0">
            <Kicker>{c.nav.businesses}</Kicker>
            <span className="mt-7 inline-flex size-16 items-center justify-center rounded-full bg-stamp-ink text-white dark:bg-ember dark:text-night">
              <CategoryIcon iconKey={category.iconKey} className="size-7" />
            </span>
            <h1 className={`${DISPLAY} mt-6 text-[clamp(2.5rem,6vw,4.75rem)] leading-[0.98] rtl:leading-[1.35]`}>{t(cc?.heading ?? c.business.heading, vars)}</h1>
            {category.description ? <p className="mt-5 text-xl">{category.description}</p> : null}
            {cc ? <p className="mt-3 max-w-xl text-lg">{t(cc.intro)}</p> : null}
            <p className={`mt-3 max-w-xl text-lg ${MUTED}`}>{c.business.intro}</p>
            <div className="mt-9">
              <Cta href={signupUrl(ctx.locale, { category: category.code })} hint="trial-category" variant="stamp">
                {c.business.cta}
              </Cta>
            </div>
          </div>
          <div className="grid place-items-center py-6">
            <div className="table-card w-[min(92%,27rem)]">
              <PaperCard m={cc ? { ...c.home.mock, business: cc.mockBusiness } : c.home.mock} />
            </div>
          </div>
        </Container>
      </section>
      <section className="py-20" aria-labelledby="example">
        <Container>
          <h2 id="example" className={`${DISPLAY} mb-8 text-3xl`}>
            {c.business.exampleTitle}
          </h2>
          <ul className="stagger no-scrollbar max-md:-mx-5 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:gap-4 max-md:overflow-x-auto max-md:px-5 max-md:pb-2 md:grid md:grid-cols-3 md:gap-5">
            {examples.map((x) => (
              <li key={x.title} className="reveal max-md:w-[82vw] max-md:max-w-[20rem] max-md:shrink-0 max-md:snap-start">
                <div className="ticket relative flex h-full flex-col overflow-hidden rounded-[1.5rem] bg-ink text-paper dark:bg-night-2 dark:text-chalk">
                  <div className="flex h-[5.5rem] items-center px-7">
                    <Icon icon={Gift} className="size-8 text-stamp" />
                  </div>
                  <div className="mx-6 border-t-2 border-dashed border-paper/20" />
                  <div className="p-7">
                    <h3 className={`${DISPLAY} text-2xl`}>{x.title}</h3>
                    <p className="mt-3 text-paper/80 dark:text-chalk/80">{t(x.text)}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Container>
      </section>
      <section className={`border-t py-20 ${RULE}`} aria-labelledby="getting-started">
        <Container className="grid gap-10 lg:grid-cols-3">
          <h2 id="getting-started" className={`${DISPLAY} text-3xl`}>
            {c.business.stepsTitle}
          </h2>
          <div className="lg:col-span-2 min-w-0">
            <ol className={`border-t ${RULE}`}>
              {c.home.steps.map((s, i) => (
                <li key={s.title} className={`reveal grid grid-cols-[3.5rem_1fr] gap-4 border-b py-6 ${RULE}`}>
                  <span className="font-display text-4xl font-bold leading-none text-stamp" dir="ltr">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-xl font-semibold">{s.title}</h3>
                    <p className={`mt-1 ${MUTED}`}>{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Container>
      </section>
      {cc ? <Faq id="category-faq" title={c.home.faqTitle} faq={cc.faq} t={t} /> : null}
      <section className="bg-paper-2 py-20 dark:bg-night-2" aria-labelledby="others">
        <Container>
          <SectionHead id="others" title={c.business.others} />
          <CategoryIndex ctx={ctx} categories={others} />
        </Container>
      </section>
    </Shell>
  );
}

export function Pricing({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={t(c.pricing.title)} description={t(c.pricing.description)} jsonLd={[appLd(ctx), breadcrumbLd(ctx, [[c.nav.pricing, 'pricing']]), faqLd(c.pricing.faq, t)]}>
      <PageHero kicker={c.nav.pricing} title={c.pricing.heading} text={c.pricing.intro} />
      <section className="py-20" aria-label={c.pricing.heading}>
        <Container>
          <PlanCards ctx={ctx} plans={ctx.snapshot.plans} />
          <p className={`mt-10 text-center font-mono text-xs ${MUTED}`}>{c.pricing.vatNote}</p>
        </Container>
      </section>
      <Faq id="billing-faq" title={c.pricing.faqTitle} faq={c.pricing.faq} t={t} />
    </Shell>
  );
}

export function Customers({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const icons: LucideIcon[] = [QrCode, Smartphone, MessageCircle, ShieldCheck];
  return (
    <Shell ctx={ctx} title={t(c.customers.title)} description={t(c.customers.description)} jsonLd={[breadcrumbLd(ctx, [[c.nav.customers, 'customers']])]}>
      <PageHero kicker={c.nav.customers} title={c.customers.heading} text={t(c.customers.description)} />
      <section className="py-20" aria-label={c.customers.heading}>
        <Container className="grid items-center gap-12 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
          <ul className={`stagger-grid no-scrollbar max-sm:-mx-5 max-sm:flex max-sm:snap-x max-sm:snap-mandatory max-sm:gap-4 max-sm:overflow-x-auto max-sm:px-5 max-sm:pb-2 min-w-0 sm:grid sm:grid-cols-2 sm:gap-x-10 sm:border-t ${RULE}`}>
            {c.customers.sections.map((s, i) => (
              <li key={s.title} className={`reveal flex flex-col gap-3 max-sm:w-[78vw] max-sm:max-w-[18.5rem] max-sm:shrink-0 max-sm:snap-start max-sm:rounded-2xl max-sm:border max-sm:bg-card max-sm:p-6 sm:border-b sm:py-8 max-sm:dark:bg-night-2 ${RULE}`}>
                <Icon icon={icons[i] ?? Sparkles} className="size-7 text-stamp-ink dark:text-ember" />
                <h2 className={`${DISPLAY} text-2xl`}>{s.title}</h2>
                <p className={MUTED}>{s.text}</p>
              </li>
            ))}
          </ul>
          <StoryPhone c={c} fixed={1} />
        </Container>
      </section>
    </Shell>
  );
}

export function Contact({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const f = c.contact.fields;
  const input =
    'min-h-13 w-full rounded-xl bg-card px-4 text-base text-ink ring-1 ring-ink/15 outline-none transition focus:ring-2 focus:ring-stamp dark:bg-night dark:text-chalk dark:ring-night-line dark:focus:ring-ember';
  const field = (id: keyof typeof f, el: ReactNode, wide = false) => (
    <div className={`flex flex-col gap-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <label htmlFor={`c-${id}`} className="text-sm font-semibold">
        {f[id]}
      </label>
      {el}
    </div>
  );
  return (
    <Shell ctx={ctx} title={t(c.contact.title)} description={t(c.contact.description)} jsonLd={[breadcrumbLd(ctx, [[c.nav.contact, 'contact']])]}>
      <PageHero kicker={c.nav.contact} title={c.contact.heading} text={c.contact.intro} />
      <section className="py-16" aria-label={c.contact.heading}>
        <Container className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          <form data-island="contact" data-api={SITE.apiUrl} data-sitekey={SITE.turnstileSiteKey} noValidate className="grid min-w-0 gap-5 rounded-[1.75rem] bg-paper-2 p-6 sm:grid-cols-2 sm:p-9 dark:bg-night-2">
            {field('name', <input id="c-name" name="name" required maxLength={120} autoComplete="name" className={input} />)}
            {field('businessName', <input id="c-businessName" name="businessName" required maxLength={120} autoComplete="organization" className={input} />)}
            {field(
              'category',
              <select id="c-category" name="categoryCode" className={input}>
                <option value="">{f.categoryNone}</option>
                {ctx.snapshot.categories[ctx.locale].map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.name}
                  </option>
                ))}
              </select>,
            )}
            {field(
              'locale',
              <select id="c-locale" name="locale" defaultValue={ctx.locale} className={input}>
                <option value="fr">Français</option>
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>,
            )}
            {field('email', <input id="c-email" name="email" type="email" dir="ltr" required autoComplete="email" className={input} />)}
            {field('phone', <input id="c-phone" name="phone" type="tel" dir="ltr" autoComplete="tel" className={input} />)}
            {field('message', <textarea id="c-message" name="message" required maxLength={2000} rows={6} className={`${input} py-3`} />, true)}
            <div data-turnstile className="sm:col-span-2" />
            <p data-msg="invalid" hidden role="alert" className="rounded-xl bg-danger-600/10 p-3 text-danger-600 sm:col-span-2">
              {c.contact.invalid}
            </p>
            <p data-msg="sent" hidden role="status" className="rounded-xl bg-success-600/10 p-3 font-medium text-success-600 sm:col-span-2">
              {c.contact.sent}
            </p>
            <p data-msg="failed" hidden role="alert" className="rounded-xl bg-danger-600/10 p-3 text-danger-600 sm:col-span-2">
              {c.contact.failed}
            </p>
            <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
              <button type="submit" data-sending={c.contact.sending} className="min-h-13 rounded-full bg-ink px-9 font-semibold text-paper transition-colors hover:bg-stamp-ink disabled:opacity-60 dark:bg-chalk dark:text-night dark:hover:bg-ember">
                {c.contact.submit}
              </button>
              <p className={`text-sm ${MUTED}`}>{c.contact.stored}</p>
            </div>
          </form>
          <aside aria-labelledby="direct" className="relative h-fit min-w-0 overflow-hidden rounded-[1.75rem] bg-stamp-ink p-7 text-white sm:p-9 dark:bg-night-2 dark:text-chalk dark:ring-1 dark:ring-night-line">
            <InkMark className="absolute -bottom-10 -end-10 size-40 -rotate-12 opacity-90" />
            <h2 id="direct" className={`${DISPLAY} mb-8 text-3xl`}>
              {c.contact.directTitle}
            </h2>
            <ul className="relative flex flex-col gap-6">
              <li className="flex items-center gap-4">
                <span className="inline-flex size-11 items-center justify-center rounded-full ring-1 ring-paper/25">
                  <Icon icon={Mail} className="size-5" />
                </span>
                <span className="flex flex-col">
                  <span className="font-mono text-xs text-paper/70 dark:text-chalk/70">{c.contact.emailLabel}</span>
                  <a href={`mailto:${SITE.contactEmail}`} className="font-semibold underline-offset-4 hover:underline" dir="ltr">
                    {SITE.contactEmail}
                  </a>
                </span>
              </li>
              {SITE.whatsapp ? (
                <li className="flex items-center gap-4">
                  <span className="inline-flex size-11 items-center justify-center rounded-full ring-1 ring-paper/25">
                    <Icon icon={MessageCircle} className="size-5" />
                  </span>
                  <span className="flex flex-col">
                    <span className="font-mono text-xs text-paper/70 dark:text-chalk/70">{c.contact.whatsappLabel}</span>
                    <a href={`https://wa.me/${SITE.whatsapp}`} className="font-semibold underline-offset-4 hover:underline" dir="ltr">
                      +{SITE.whatsapp}
                    </a>
                  </span>
                </li>
              ) : null}
              <li className="flex items-center gap-4">
                <span className="inline-flex size-11 items-center justify-center rounded-full ring-1 ring-paper/25">
                  <Icon icon={Languages} className="size-5" />
                </span>
                <span>Français · العربية · English</span>
              </li>
            </ul>
          </aside>
        </Container>
      </section>
    </Shell>
  );
}

export function Legal({ ctx, doc }: { ctx: PageContext; doc: 'terms' | 'privacy' | 'dpa' | 'imprint' }) {
  const { c, t } = useC(ctx.locale);
  return (
    // Noindex while the text is pending legal review (EXT-06): a placeholder must not rank. When the real
    // texts land, drop `noindex` here and `index: false` on the legal routes in scripts/prerender.tsx.
    <Shell ctx={ctx} title={`${c.legal[doc]} — ${SITE.product}`} description={t(c.legal.description, { doc: c.legal[doc] })} noindex>
      <PageHero kicker={c.footer.legal} title={c.legal[doc]} />
      <section className="py-16">
        <Container className="flex max-w-3xl flex-col gap-6">
          <p data-legal-pending className="rounded-e-xl border-s-4 border-stamp bg-paper-2 p-5 dark:bg-night-2">
            {c.legal.pending}
          </p>
          {doc === 'terms' ? <p className="text-lg">{t(c.legal.declaredAmounts)}</p> : null}
        </Container>
      </section>
    </Shell>
  );
}

export function NotFound({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={`${c.notFound.title} — ${SITE.product}`} description={c.notFound.text} noindex>
      <section className="py-24">
        <Container className="flex max-w-2xl flex-col items-center gap-6 text-center">
          <div className="relative" dir="ltr">
            <p className="font-display text-[clamp(6rem,20vw,11rem)] font-extrabold leading-none tracking-[-0.06em]">404</p>
            <InkMark className="stamp-mark absolute -end-6 -top-4 size-24 [--tilt:14deg]" />
          </div>
          <h1 className={`${DISPLAY} text-4xl sm:text-5xl`}>{c.notFound.title}</h1>
          <p className={`text-lg ${MUTED}`}>{c.notFound.text}</p>
          <div className="no-scrollbar max-sm:-mx-5 max-sm:px-5 flex flex-nowrap gap-2.5 self-stretch overflow-x-auto pb-1 sm:flex-wrap sm:justify-center sm:gap-3 sm:self-auto sm:overflow-visible sm:pb-0">
            <Cta href={signupUrl(ctx.locale)} variant="stamp">
              {c.notFound.signup}
            </Cta>
            <Cta href={href(ctx.locale, '')} variant="secondary">
              {c.notFound.home}
            </Cta>
          </div>
        </Container>
      </section>
    </Shell>
  );
}
