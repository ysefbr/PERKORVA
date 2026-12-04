import type { ReactNode } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  Check,
  ChevronDown,
  Coins,
  Download,
  Gift,
  Languages,
  ListChecks,
  Mail,
  MapPin,
  MessageCircle,
  Palette,
  QrCode,
  Scale,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  WifiOff,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { formatMillimes } from '@lp/contracts/money';
import { CategoryIcon } from '@lp/ui/category-icons';
import { INDEXABLE, SITE } from '../env.js';
import { CONTENT, fill } from '../content/index.js';
import { LOCALES, type Content, type Locale } from '../content/schema.js';
import type { Category, Plan, Snapshot } from '../snapshot/types.js';

/**
 * Page templates of the public website (plan §P15.3, §P15.5), rendered to static HTML at build time with
 * react-dom/server. No React reaches the browser: interactive parts are `data-island` elements wired by
 * the small vanilla script in src/client (menu, price toggle, contact form). Category pages come from
 * ONE generic template and the category data; there is no category-code conditional anywhere.
 *
 * Design: the neutral PERKORVA identity (§21.1 rule 3): one blue accent, neutral greys, line icons, no
 * stock photos; the customer card is shown as a drawn phone mock-up. Logical properties only (RTL-safe),
 * dark mode through the system preference, motion limited to hover states.
 */
export interface PageContext {
  locale: Locale;
  /** Path after the locale, without slashes ("" for home, "pricing", "businesses/x"). */
  path: string;
  snapshot: Snapshot;
  assets: { css: string; js: string };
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

// ───────────────────────────── building blocks ─────────────────────────────

const Container = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${className}`}>{children}</div>;

const Icon = ({ icon: I, className = 'size-6' }: { icon: LucideIcon; className?: string }) => <I aria-hidden="true" className={className} strokeWidth={1.75} />;

/** PERKORVA mark: a stamp ring of eight dots (a loyalty card being filled) around a check. */
export function Logo({ className = 'size-8' }: { className?: string }) {
  const dots = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * 2 * Math.PI - Math.PI / 2;
    return { x: 16 + 9.5 * Math.cos(a), y: 16 + 9.5 * Math.sin(a), on: i < 6 };
  });
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={`text-brand-600 ${className}`}>
      <rect width="32" height="32" rx="8" fill="currentColor" />
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.on ? 1.9 : 1.4} fill="#fff" fillOpacity={d.on ? 1 : 0.45} />
      ))}
      <path d="M12.2 16.3l2.6 2.6 5-5.4" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Wordmark() {
  return (
    <span className="flex items-center gap-2" dir="ltr">
      <Logo />
      <span className="text-lg font-extrabold tracking-[0.14em] text-neutral-900 dark:text-white">{SITE.product}</span>
    </span>
  );
}

const Eyebrow = ({ children }: { children: ReactNode }) => (
  <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700 ring-1 ring-brand-500/20 dark:bg-white/10 dark:text-white dark:ring-white/15">
    <Icon icon={Sparkles} className="size-4" />
    {children}
  </p>
);

function Cta({ href: to, children, hint, variant = 'primary', size = 'lg' }: { href: string; children: ReactNode; hint?: string; variant?: 'primary' | 'secondary' | 'inverse'; size?: 'md' | 'lg' }) {
  const v = {
    primary: 'bg-brand-600 text-white shadow-sm shadow-brand-600/30 hover:bg-brand-700',
    secondary: 'bg-white text-neutral-900 ring-1 ring-neutral-300 hover:ring-neutral-400 dark:bg-white/5 dark:text-white dark:ring-white/20',
    inverse: 'bg-white text-brand-700 hover:bg-brand-50',
  }[variant];
  const s = size === 'lg' ? 'min-h-12 px-6 text-base' : 'min-h-11 px-4 text-sm';
  return (
    <a href={to} {...(variant !== 'secondary' ? { 'data-cta': hint ?? 'trial' } : {})} className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-colors ${s} ${v}`}>
      {children}
      {variant !== 'secondary' ? <Icon icon={ArrowRight} className="size-4 rtl:-scale-x-100" /> : null}
    </a>
  );
}

function SectionHead({ id, title, text, center = false }: { id: string; title: string; text?: string; center?: boolean }) {
  return (
    <div className={`mb-10 max-w-2xl ${center ? 'mx-auto text-center' : ''}`}>
      <h2 id={id} className="text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl dark:text-white">
        {title}
      </h2>
      {text ? <p className="mt-3 text-lg text-neutral-600 dark:text-neutral-300">{text}</p> : null}
    </div>
  );
}

function FeatureCard({ icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <li className="group rounded-2xl border border-neutral-200 bg-white p-6 transition-shadow hover:shadow-lg hover:shadow-neutral-900/5 dark:border-white/10 dark:bg-white/[0.03]">
      <span className="mb-4 inline-flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-500/15 dark:bg-white/10 dark:text-white dark:ring-white/10">
        <Icon icon={icon} />
      </span>
      <h3 className="mb-1.5 font-semibold text-neutral-900 dark:text-white">{title}</h3>
      <p className="text-neutral-600 dark:text-neutral-300">{text}</p>
    </li>
  );
}

/** A decorative, NON-scannable QR-like pattern for the mock-up (finder squares + seeded modules). */
function FakeQr({ className = 'size-28' }: { className?: string }) {
  const n = 21;
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const inFinder = (x: number, y: number) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inFinder(x, y) && rnd() > 0.52) d += `M${x} ${y}h1v1h-1z`;
  // Three finder squares, each drawn as nested rings with the even-odd rule.
  for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]] as const) d += `M${fx} ${fy}h7v7h-7zM${fx + 1} ${fy + 1}v5h5v-5zM${fx + 2} ${fy + 2}h3v3h-3z`;
  return (
    <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} aria-hidden="true" shapeRendering="crispEdges" className={`rounded-lg bg-white ${className}`}>
      <path d={d} fill="#0a0a0a" fillRule="evenodd" />
    </svg>
  );
}

/** The customer card on a phone (illustration; texts are copy, nothing is data). */
function PhoneMock({ c }: { c: Content }) {
  const m = c.home.mock;
  return (
    <div aria-hidden="true" className="relative mx-auto w-[18rem] sm:w-[19rem]">
      <div className="absolute -inset-16 -z-10 bg-[radial-gradient(closest-side,rgb(37_99_235/0.18),transparent)] dark:bg-[radial-gradient(closest-side,rgb(59_130_246/0.25),transparent)]" />
      <div className="rounded-[2.75rem] border-[10px] border-neutral-900 bg-neutral-50 p-3 shadow-2xl shadow-neutral-900/25 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-neutral-300 dark:bg-neutral-700" />
        <div className="overflow-hidden rounded-3xl bg-white shadow-sm dark:bg-neutral-950">
          <div className="bg-linear-to-br from-brand-500 to-brand-700 p-5 text-white">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{m.business}</p>
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs" dir="ltr">
                {m.member} · K7M4Q2
              </span>
            </div>
            <p className="mt-4 text-xl font-bold">{m.hello}</p>
            <div className="mt-3 flex gap-1.5" dir="ltr">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className={`size-5 rounded-full border-2 ${i < 6 ? 'border-white bg-white' : 'border-white/60'}`} />
              ))}
            </div>
            <p className="mt-2 text-sm text-white/90">{m.progress}</p>
          </div>
          <div className="flex flex-col items-center gap-3 p-5">
            <FakeQr />
            <p className="text-center text-sm text-neutral-600 dark:text-neutral-300">{m.next}</p>
          </div>
        </div>
      </div>
      <div className="absolute inset-x-0 -bottom-6 mx-auto flex w-fit items-center gap-2 rounded-2xl bg-white px-3 py-2 text-sm font-semibold text-neutral-900 shadow-xl ring-1 ring-neutral-200 dark:bg-neutral-900 dark:text-white dark:ring-white/10">
        <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-600 text-white">
          <Icon icon={Gift} className="size-4" />
        </span>
        {m.reward}
      </div>
    </div>
  );
}

function Head({ ctx, title, description, jsonLd }: { ctx: PageContext; title: string; description: string; jsonLd?: object[] }) {
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <meta name="description" content={description} />
      <meta name="theme-color" content="#1d4ed8" />
      {INDEXABLE ? null : <meta name="robots" content="noindex, nofollow" />}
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
      <meta property="og:locale" content={{ fr: 'fr_TN', ar: 'ar_TN', en: 'en_US' }[ctx.locale]} />
      <meta name="twitter:card" content="summary" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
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
  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white dark:border-white/10 dark:bg-neutral-950">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-2 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {c.nav.skip}
      </a>
      <Container className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 lg:flex-nowrap">
        <a href={href(l, '')} aria-label={`${SITE.product} — ${c.nav.home}`} className="me-auto">
          <Wordmark />
        </a>
        <button type="button" data-island="menu" aria-expanded="false" aria-controls="site-nav" className="min-h-11 rounded-xl px-3 font-medium ring-1 ring-neutral-300 lg:hidden dark:ring-white/20">
          {c.nav.menu}
        </button>
        <nav id="site-nav" aria-label={c.nav.menu} className="order-last hidden w-full lg:order-none lg:flex lg:w-auto">
          <ul className="flex flex-col gap-1 py-2 lg:flex-row lg:items-center lg:gap-1 lg:py-0">
            {links.map(([p, label]) => (
              <li key={p}>
                <a
                  href={href(l, p)}
                  aria-current={ctx.path === p ? 'page' : undefined}
                  className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-[0.95rem] text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900 aria-[current=page]:font-semibold aria-[current=page]:text-brand-700 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white dark:aria-[current=page]:text-white"
                >
                  {label}
                </a>
              </li>
            ))}
            <li className="xl:hidden">
              <a href={`${SITE.appUrl}/sign-in`} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-[0.95rem] text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10">
                {c.nav.signIn}
              </a>
            </li>
          </ul>
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <nav aria-label={c.nav.language} className="flex items-center rounded-xl p-1 text-sm ring-1 ring-neutral-200 dark:ring-white/15">
            {LOCALES.map((x) => (
              <a
                key={x}
                href={href(x, ctx.path)}
                hrefLang={x}
                lang={x}
                aria-label={{ fr: 'FR · Français', ar: 'ع · العربية', en: 'EN · English' }[x]}
                aria-current={x === l ? 'true' : undefined}
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg px-2 font-medium text-neutral-600 aria-[current=true]:bg-neutral-900 aria-[current=true]:text-white dark:text-neutral-300 dark:aria-[current=true]:bg-white dark:aria-[current=true]:text-neutral-900"
              >
                {{ fr: 'FR', ar: 'ع', en: 'EN' }[x]}
              </a>
            ))}
          </nav>
          <a href={`${SITE.appUrl}/sign-in`} className="hidden min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 xl:inline-flex dark:text-neutral-300 dark:hover:bg-white/10">
            {c.nav.signIn}
          </a>
          <Cta href={signupUrl(l)} size="md">
            {c.nav.startTrial}
          </Cta>
        </div>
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
  return (
    <footer className="border-t border-neutral-200 bg-neutral-50 dark:border-white/10 dark:bg-neutral-900/50">
      <Container className="grid gap-10 py-14 md:grid-cols-[2fr_1fr_1fr]">
        <div className="flex flex-col gap-3">
          <Wordmark />
          <p className="max-w-sm text-neutral-600 dark:text-neutral-400">{c.meta.tagline}</p>
          <p className="max-w-md text-sm text-neutral-500 dark:text-neutral-400">{t(c.footer.notPos)}</p>
        </div>
        <nav aria-label={SITE.product}>
          <h2 className="mb-3 text-sm font-semibold text-neutral-900 dark:text-white">{SITE.product}</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {product.map(([p, label]) => (
              <li key={p}>
                <a href={href(l, p)} className="text-neutral-600 hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-white">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label={c.footer.legal}>
          <h2 className="mb-3 text-sm font-semibold text-neutral-900 dark:text-white">{c.footer.legal}</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {(['terms', 'privacy', 'dpa', 'imprint'] as const).map((k) => (
              <li key={k}>
                <a href={href(l, `legal/${k}`)} className="text-neutral-600 hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-white">
                  {c.footer[k]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
      <Container className="border-t border-neutral-200 py-6 text-sm text-neutral-500 dark:border-white/10 dark:text-neutral-400">
        {t(c.footer.rights, { year: new Date().getFullYear() })}
      </Container>
    </footer>
  );
}

function Shell({ ctx, title, description, jsonLd, children }: { ctx: PageContext; title: string; description: string; jsonLd?: object[]; children: ReactNode }) {
  const { c } = useC(ctx.locale);
  return (
    <html lang={ctx.locale} dir={DIR[ctx.locale]} data-sentry-dsn={SITE.sentryDsn || undefined} data-env={SITE.env}>
      <Head ctx={ctx} title={title} description={description} {...(jsonLd ? { jsonLd } : {})} />
      <body className="bg-white text-neutral-900 antialiased dark:bg-neutral-950 dark:text-neutral-100">
        {SITE.env !== 'production' ? <p className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950 dark:bg-amber-900/40 dark:text-amber-100">{c.meta.draftNotice}</p> : null}
        <Header ctx={ctx} />
        <main id="main">{children}</main>
        <Footer ctx={ctx} />
      </body>
    </html>
  );
}

/** Title band of the inner pages. */
function PageHero({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden border-b border-neutral-200 bg-linear-to-b from-brand-50 to-white dark:border-white/10 dark:from-neutral-900 dark:to-neutral-950">
      <Container className="py-16 sm:py-20">
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-neutral-900 sm:text-5xl dark:text-white">{title}</h1>
        {text ? <p className="mt-4 max-w-2xl text-lg text-neutral-600 dark:text-neutral-300">{text}</p> : null}
        {children ? <div className="mt-8 flex flex-wrap gap-3">{children}</div> : null}
      </Container>
    </section>
  );
}

function Faq({ id, title, faq, t }: { id: string; title: string; faq: { q: string; a: string }[]; t: (s: string) => string }) {
  return (
    <section aria-labelledby={id} className="py-20">
      <Container className="max-w-3xl">
        <SectionHead id={id} title={title} center />
        <div className="divide-y divide-neutral-200 rounded-2xl border border-neutral-200 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.03]">
          {faq.map((f) => (
            <details key={f.q} className="group px-6 py-1">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 font-semibold text-neutral-900 dark:text-white [&::-webkit-details-marker]:hidden">
                {t(f.q)}
                <Icon icon={ChevronDown} className="size-5 shrink-0 text-neutral-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <p className="pb-5 text-neutral-600 dark:text-neutral-300">{t(f.a)}</p>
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

function CategoryGrid({ ctx, categories }: { ctx: PageContext; categories: Category[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {categories.map((cat) => (
        <li key={cat.code}>
          <a
            href={href(ctx.locale, `businesses/${slugOf(cat.code)}`)}
            className="flex min-h-20 items-center gap-3 rounded-2xl border border-neutral-200 bg-white p-4 font-medium text-neutral-900 transition-colors hover:border-brand-500 hover:bg-brand-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-white dark:hover:bg-white/10"
          >
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-brand-700 dark:bg-white/10 dark:text-white">
              <CategoryIcon iconKey={cat.iconKey} className="size-5" />
            </span>
            <span>{cat.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function CtaBand({ ctx, title, text }: { ctx: PageContext; title: string; text: string }) {
  const { c } = useC(ctx.locale);
  return (
    <section className="py-20">
      <Container>
        <div className="relative overflow-hidden rounded-3xl bg-linear-to-br from-brand-600 to-brand-700 px-6 py-14 text-center text-white sm:px-12">
          <div aria-hidden="true" className="absolute -top-24 -end-24 size-72 rounded-full bg-white/10" />
          <div aria-hidden="true" className="absolute -bottom-28 -start-20 size-64 rounded-full bg-white/5" />
          <h2 className="relative text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-lg text-white/90">{text}</p>
          <div className="relative mt-8 flex justify-center">
            <Cta href={signupUrl(ctx.locale)} variant="inverse">
              {c.nav.startTrial}
            </Cta>
          </div>
        </div>
      </Container>
    </section>
  );
}

function PlanCards({ ctx, plans }: { ctx: PageContext; plans: Plan[] }) {
  const { c, t } = useC(ctx.locale);
  // The middle plan is drawn as the featured one (a layout choice, no claim attached).
  const featured = plans.length >= 3 ? plans[Math.floor(plans.length / 2)]!.code : null;
  return (
    <div className="flex flex-col items-center gap-8">
      <div data-island="price-toggle" role="radiogroup" aria-label={`${c.pricing.monthly} / ${c.pricing.yearly}`} className="inline-flex rounded-xl bg-neutral-100 p-1 dark:bg-white/10">
        {(['month', 'year'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === 'month'}
            data-interval={i}
            className="min-h-10 rounded-lg px-5 font-medium text-neutral-700 aria-checked:bg-white aria-checked:text-neutral-900 aria-checked:shadow-sm dark:text-neutral-300 dark:aria-checked:bg-neutral-800 dark:aria-checked:text-white"
          >
            {i === 'month' ? c.pricing.monthly : c.pricing.yearly}
          </button>
        ))}
      </div>
      <ul className="grid w-full gap-6 md:grid-cols-3">
        {plans.map((p) => {
          const hi = p.code === featured;
          return (
            <li
              key={p.code}
              data-plan={p.code}
              className={`flex flex-col gap-5 rounded-3xl p-7 ${hi ? 'bg-neutral-900 text-white shadow-2xl shadow-brand-600/20 ring-2 ring-brand-500 dark:bg-white/[0.06]' : 'border border-neutral-200 bg-white dark:border-white/10 dark:bg-white/[0.03]'}`}
            >
              <h2 className={`text-xl font-bold ${hi ? 'text-white' : 'text-neutral-900 dark:text-white'}`}>{p.name}</h2>
              {(['month', 'year'] as const).map((i) =>
                p.prices[i] ? (
                  <p key={i} data-interval-price={i} hidden={i === 'year'} className="flex items-baseline gap-2">
                    <span data-amount-minor={p.prices[i]!.amountMinor} className="text-4xl font-extrabold tracking-tight" dir="ltr">
                      {price(p.prices[i]!.amountMinor, ctx.locale, p.prices[i]!.currency)}
                    </span>
                    <span className={hi ? 'text-neutral-300' : 'text-neutral-500 dark:text-neutral-400'}>{i === 'month' ? c.pricing.perMonth : c.pricing.perYear}</span>
                  </p>
                ) : null,
              )}
              <ul className="flex flex-col gap-2.5 text-sm">
                {planLines(c, p).map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <Icon icon={Check} className={`mt-0.5 size-4 shrink-0 ${hi ? 'text-white' : 'text-brand-600 dark:text-white'}`} />
                    <span>{t(line)}</span>
                  </li>
                ))}
              </ul>
              <a
                href={signupUrl(ctx.locale, { plan: p.code })}
                data-cta="trial"
                className={`mt-auto inline-flex min-h-12 items-center justify-center rounded-xl px-4 font-semibold transition-colors ${hi ? 'bg-white text-neutral-900 hover:bg-brand-50' : 'bg-brand-600 text-white hover:bg-brand-700'}`}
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

// ───────────────────────────── pages ─────────────────────────────

const STEP_ICONS: LucideIcon[] = [QrCode, ScanLine, Gift];
const BENEFIT_ICONS: LucideIcon[] = [Smartphone, Zap, ShieldCheck];
const FEATURE_ICONS: LucideIcon[] = [Smartphone, ScanLine, Gift, Scale, BarChart3, Users, MapPin, Download];
const CARD_POINT_ICONS: LucideIcon[] = [Palette, WifiOff, QrCode];

export function Home({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: SITE.product, url: SITE.url, logo: `${SITE.url}/favicon.svg` };
  const app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE.product,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    offers: ctx.snapshot.plans.filter((p) => p.prices.month).map((p) => ({ '@type': 'Offer', name: p.name, price: (p.prices.month!.amountMinor / 1000).toFixed(3), priceCurrency: p.prices.month!.currency })),
  };
  return (
    <Shell ctx={ctx} title={t(h.title)} description={t(h.description)} jsonLd={[org, app, faqLd(h.faq, t)]}>
      {/* Hero */}
      <section className="relative overflow-hidden bg-linear-to-b from-brand-50 via-white to-white dark:from-neutral-900 dark:via-neutral-950 dark:to-neutral-950">
        <Container className="grid items-center gap-14 py-16 sm:py-24 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <Eyebrow>{h.heroBadge}</Eyebrow>
            <h1 className="text-4xl font-extrabold tracking-tight text-neutral-900 sm:text-6xl dark:text-white">{t(h.heroTitle)}</h1>
            <p className="mt-6 max-w-xl text-lg text-neutral-600 sm:text-xl dark:text-neutral-300">{t(h.heroText)}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Cta href={signupUrl(ctx.locale)}>{c.nav.startTrial}</Cta>
              <Cta href={href(ctx.locale, 'how-it-works')} variant="secondary">
                {h.heroSecondary}
              </Cta>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-neutral-600 dark:text-neutral-300">
              {h.trust.map((x) => (
                <li key={x} className="flex items-center gap-2">
                  <Icon icon={Check} className="size-4 text-success-600" />
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <PhoneMock c={c} />
        </Container>
      </section>

      {/* Benefits */}
      <section aria-label={h.heroBadge} className="border-y border-neutral-200 bg-white py-12 dark:border-white/10 dark:bg-neutral-950">
        <Container>
          <ul className="grid gap-8 md:grid-cols-3">
            {h.benefits.map((b, i) => (
              <li key={b.title} className="flex gap-4">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900">
                  <Icon icon={BENEFIT_ICONS[i]!} className="size-5" />
                </span>
                <div>
                  <h2 className="font-semibold text-neutral-900 dark:text-white">{b.title}</h2>
                  <p className="mt-1 text-neutral-600 dark:text-neutral-300">{b.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* How it works */}
      <section aria-labelledby="steps" className="py-20">
        <Container>
          <SectionHead id="steps" title={t(h.stepsTitle)} center />
          <ol className="grid gap-6 md:grid-cols-3">
            {h.steps.map((s, i) => (
              <li key={s.title} className="relative rounded-2xl border border-neutral-200 bg-white p-7 dark:border-white/10 dark:bg-white/[0.03]">
                <div className="mb-5 flex items-center justify-between">
                  <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-brand-600 text-white">
                    <Icon icon={STEP_ICONS[i]!} />
                  </span>
                  <span aria-hidden="true" className="text-5xl font-extrabold text-neutral-400 dark:text-neutral-500" dir="ltr">
                    0{i + 1}
                  </span>
                </div>
                <h3 className="mb-1.5 text-lg font-semibold text-neutral-900 dark:text-white">{s.title}</h3>
                <p className="text-neutral-600 dark:text-neutral-300">{s.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* Earning models */}
      <section aria-labelledby="models" className="bg-neutral-50 py-20 dark:bg-neutral-900/40">
        <Container>
          <SectionHead id="models" title={h.modelsTitle} />
          <ul className="grid gap-6 md:grid-cols-3">
            {([
              [CalendarCheck, h.models.per_visit],
              [ListChecks, h.models.per_service],
              [Coins, h.models.per_amount],
            ] as const).map(([icon, m]) => (
              <FeatureCard key={m.title} icon={icon} title={m.title} text={m.text} />
            ))}
          </ul>
        </Container>
      </section>

      {/* The card */}
      <section aria-labelledby="card" className="py-20">
        <Container>
          <SectionHead id="card" title={h.cardTitle} text={h.cardText} center />
          <ul className="grid gap-6 md:grid-cols-3">
            {h.cardPoints.map((p, i) => (
              <li key={p} className="flex flex-col items-center gap-4 rounded-2xl bg-linear-to-b from-brand-50 to-white p-8 text-center dark:from-white/[0.06] dark:to-transparent">
                <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-brand-600 text-white">
                  <Icon icon={CARD_POINT_ICONS[i]!} />
                </span>
                <h3 className="text-lg font-semibold text-neutral-900 dark:text-white">{p}</h3>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* Categories */}
      <section aria-labelledby="categories" className="bg-neutral-50 py-20 dark:bg-neutral-900/40">
        <Container>
          <SectionHead id="categories" title={h.categoriesTitle} />
          <CategoryGrid ctx={ctx} categories={ctx.snapshot.categories[ctx.locale]} />
        </Container>
      </section>

      {/* Pricing teaser */}
      <section aria-labelledby="pricing-teaser" className="py-20">
        <Container>
          <SectionHead id="pricing-teaser" title={h.pricingTitle} text={h.pricingText} center />
          <PlanCards ctx={ctx} plans={ctx.snapshot.plans} />
          <p className="mt-8 text-center">
            <a href={href(ctx.locale, 'pricing')} className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-white">
              {h.pricingCta}
              <Icon icon={ArrowRight} className="size-4 rtl:-scale-x-100" />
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
    <Shell ctx={ctx} title={t(c.features.title)} description={t(c.features.description)}>
      <PageHero title={c.features.heading} text={t(c.features.description)}>
        <Cta href={signupUrl(ctx.locale)}>{c.nav.startTrial}</Cta>
      </PageHero>
      <section className="py-20" aria-label={c.features.heading}>
        <Container>
          <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {items.map(([icon, x]) => (
              <FeatureCard key={x.title} icon={icon} title={x.title} text={x.text} />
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
    <Shell ctx={ctx} title={t(c.how.title)} description={t(c.how.description)}>
      <PageHero title={c.how.heading} text={c.how.intro} />
      <section className="py-20" aria-label={c.how.heading}>
        <Container className="grid gap-14 lg:grid-cols-[1.3fr_1fr]">
          <ol className="relative flex flex-col gap-10 border-s-2 border-brand-500/30 ps-8">
            {c.how.steps.map((s, i) => (
              <li key={s.title} className="relative">
                <span className="absolute -start-[3.15rem] top-0 inline-flex size-10 items-center justify-center rounded-full bg-brand-600 font-bold text-white ring-4 ring-white dark:ring-neutral-950" dir="ltr">
                  {i + 1}
                </span>
                <h2 className="text-xl font-semibold text-neutral-900 dark:text-white">{s.title}</h2>
                <p className="mt-1 text-neutral-600 dark:text-neutral-300">{s.text}</p>
              </li>
            ))}
          </ol>
          <aside className="h-fit rounded-3xl bg-neutral-900 p-8 text-white dark:bg-white/[0.06]">
            <span className="mb-4 inline-flex size-11 items-center justify-center rounded-xl bg-white/10">
              <Icon icon={ShieldCheck} />
            </span>
            <h2 className="text-2xl font-bold">{c.how.keepTitle}</h2>
            <p className="mt-3 text-neutral-300">{t(c.how.keepText)}</p>
          </aside>
        </Container>
      </section>
      <CtaBand ctx={ctx} title={c.home.finalTitle} text={c.home.finalText} />
    </Shell>
  );
}

/** One generic template for every active category (data from GET /categories; P15.3). */
export function Business({ ctx, category }: { ctx: PageContext; category: Category }) {
  const { c, t } = useC(ctx.locale);
  const vars = { category: category.name };
  const others = ctx.snapshot.categories[ctx.locale].filter((x) => x.code !== category.code);
  return (
    <Shell ctx={ctx} title={t(c.business.title, vars)} description={t(c.business.description, vars)}>
      <section className="relative overflow-hidden bg-linear-to-b from-brand-50 to-white dark:from-neutral-900 dark:to-neutral-950">
        <Container className="grid items-center gap-12 py-16 sm:py-20 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <span className="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-600 text-white">
              <CategoryIcon iconKey={category.iconKey} className="size-7" />
            </span>
            <h1 className="text-4xl font-extrabold tracking-tight text-neutral-900 sm:text-5xl dark:text-white">{t(c.business.heading, vars)}</h1>
            {category.description ? <p className="mt-4 text-lg text-neutral-700 dark:text-neutral-200">{category.description}</p> : null}
            <p className="mt-3 max-w-xl text-neutral-600 dark:text-neutral-300">{c.business.intro}</p>
            <div className="mt-8">
              <Cta href={signupUrl(ctx.locale, { category: category.code })} hint="trial-category">
                {c.business.cta}
              </Cta>
            </div>
          </div>
          <PhoneMock c={c} />
        </Container>
      </section>
      <section className="py-20" aria-labelledby="example">
        <Container className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl bg-neutral-900 p-8 text-white lg:col-span-1 dark:bg-white/[0.06]">
            <span className="mb-4 inline-flex size-11 items-center justify-center rounded-xl bg-white/10">
              <Icon icon={Gift} />
            </span>
            <h2 id="example" className="text-2xl font-bold">
              {c.business.exampleTitle}
            </h2>
            <p className="mt-3 text-neutral-300">{c.business.exampleText}</p>
          </div>
          <div className="lg:col-span-2">
            <h2 className="mb-6 text-2xl font-bold text-neutral-900 dark:text-white">{c.business.stepsTitle}</h2>
            <ul className="grid gap-4 sm:grid-cols-3">
              {c.home.steps.map((s, i) => (
                <FeatureCard key={s.title} icon={STEP_ICONS[i]!} title={s.title} text={s.text} />
              ))}
            </ul>
          </div>
        </Container>
      </section>
      <section className="bg-neutral-50 py-20 dark:bg-neutral-900/40" aria-labelledby="others">
        <Container>
          <SectionHead id="others" title={c.business.others} />
          <CategoryGrid ctx={ctx} categories={others} />
        </Container>
      </section>
    </Shell>
  );
}

export function Pricing({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={t(c.pricing.title)} description={t(c.pricing.description)} jsonLd={[faqLd(c.pricing.faq, t)]}>
      <PageHero title={c.pricing.heading} text={c.pricing.intro} />
      <section className="py-16" aria-label={c.pricing.heading}>
        <Container>
          <PlanCards ctx={ctx} plans={ctx.snapshot.plans} />
          <p className="mt-8 text-center text-sm text-neutral-500 dark:text-neutral-400">{c.pricing.vatNote}</p>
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
    <Shell ctx={ctx} title={t(c.customers.title)} description={t(c.customers.description)}>
      <PageHero title={c.customers.heading} text={t(c.customers.description)} />
      <section className="py-20" aria-label={c.customers.heading}>
        <Container className="grid items-center gap-14 lg:grid-cols-[1.4fr_1fr]">
          <ul className="grid gap-6 sm:grid-cols-2">
            {c.customers.sections.map((s, i) => (
              <FeatureCard key={s.title} icon={icons[i] ?? Sparkles} title={s.title} text={s.text} />
            ))}
          </ul>
          <PhoneMock c={c} />
        </Container>
      </section>
    </Shell>
  );
}

export function Contact({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const f = c.contact.fields;
  const input =
    'min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-4 text-neutral-900 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 dark:border-white/15 dark:bg-white/5 dark:text-white';
  const field = (id: keyof typeof f, el: ReactNode, wide = false) => (
    <div className={`flex flex-col gap-1.5 ${wide ? 'sm:col-span-2' : ''}`}>
      <label htmlFor={`c-${id}`} className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
        {f[id]}
      </label>
      {el}
    </div>
  );
  return (
    <Shell ctx={ctx} title={t(c.contact.title)} description={t(c.contact.description)}>
      <PageHero title={c.contact.heading} text={c.contact.intro} />
      <section className="py-16" aria-label={c.contact.heading}>
        <Container className="grid gap-10 lg:grid-cols-[1.6fr_1fr]">
          <form
            data-island="contact"
            data-api={SITE.apiUrl}
            data-sitekey={SITE.turnstileSiteKey}
            noValidate
            className="grid gap-5 rounded-3xl border border-neutral-200 bg-white p-6 sm:grid-cols-2 sm:p-8 dark:border-white/10 dark:bg-white/[0.03]"
          >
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
              <button type="submit" data-sending={c.contact.sending} className="min-h-12 rounded-xl bg-brand-600 px-8 font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
                {c.contact.submit}
              </button>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">{c.contact.stored}</p>
            </div>
          </form>
          <aside aria-labelledby="direct" className="h-fit rounded-3xl bg-neutral-900 p-8 text-white dark:bg-white/[0.06]">
            <h2 id="direct" className="mb-6 text-2xl font-bold">
              {c.contact.directTitle}
            </h2>
            <ul className="flex flex-col gap-5">
              <li className="flex items-center gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-white/10">
                  <Icon icon={Mail} className="size-5" />
                </span>
                <span className="flex flex-col">
                  <span className="text-sm text-neutral-300">{c.contact.emailLabel}</span>
                  <a href={`mailto:${SITE.contactEmail}`} className="font-medium underline-offset-4 hover:underline" dir="ltr">
                    {SITE.contactEmail}
                  </a>
                </span>
              </li>
              {SITE.whatsapp ? (
                <li className="flex items-center gap-3">
                  <span className="inline-flex size-11 items-center justify-center rounded-xl bg-white/10">
                    <Icon icon={MessageCircle} className="size-5" />
                  </span>
                  <span className="flex flex-col">
                    <span className="text-sm text-neutral-300">{c.contact.whatsappLabel}</span>
                    <a href={`https://wa.me/${SITE.whatsapp}`} className="font-medium underline-offset-4 hover:underline" dir="ltr">
                      +{SITE.whatsapp}
                    </a>
                  </span>
                </li>
              ) : null}
              <li className="flex items-center gap-3">
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-white/10">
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
    <Shell ctx={ctx} title={`${c.legal[doc]} — ${SITE.product}`} description={t(c.legal.description)}>
      <PageHero title={c.legal[doc]} />
      <section className="py-16">
        <Container className="flex max-w-3xl flex-col gap-6">
          <p data-legal-pending className="rounded-2xl bg-amber-100 p-5 text-amber-950 dark:bg-amber-900/40 dark:text-amber-100">
            {c.legal.pending}
          </p>
          {doc === 'terms' ? <p className="text-lg text-neutral-700 dark:text-neutral-200">{t(c.legal.declaredAmounts)}</p> : null}
        </Container>
      </section>
    </Shell>
  );
}

export function NotFound({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={`${c.notFound.title} — ${SITE.product}`} description={c.notFound.text}>
      <section className="py-24">
        <Container className="flex max-w-2xl flex-col items-center gap-6 text-center">
          <p className="text-7xl font-extrabold text-brand-600 dark:text-white" dir="ltr">
            404
          </p>
          <h1 className="text-4xl font-bold tracking-tight text-neutral-900 dark:text-white">{c.notFound.title}</h1>
          <p className="text-lg text-neutral-600 dark:text-neutral-300">{c.notFound.text}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Cta href={signupUrl(ctx.locale)}>{c.notFound.signup}</Cta>
            <Cta href={href(ctx.locale, '')} variant="secondary">
              {c.notFound.home}
            </Cta>
          </div>
        </Container>
      </section>
    </Shell>
  );
}
