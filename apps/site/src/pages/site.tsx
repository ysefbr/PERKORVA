import type { ReactNode } from 'react';
import { formatMillimes } from '@lp/contracts/money';
import { CategoryIcon } from '@lp/ui/category-icons';
import { INDEXABLE, SITE } from '../env.js';
import { CONTENT, fill } from '../content/index.js';
import { LOCALES, type Content, type Locale } from '../content/schema.js';
import type { Category, Plan, Snapshot } from '../snapshot/types.js';

/**
 * Page templates of the public website (plan §P15.3), rendered to static HTML at build time with
 * react-dom/server. No React reaches the browser: interactive parts are `data-island` elements wired by
 * the small vanilla script in src/client (menu, price toggle, contact form). Category pages come from
 * ONE generic template and the category data; there is no category-code conditional anywhere.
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

function Head({ ctx, title, description, jsonLd }: { ctx: PageContext; title: string; description: string; jsonLd?: object[] }) {
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <meta name="description" content={description} />
      {INDEXABLE ? null : <meta name="robots" content="noindex, nofollow" />}
      <link rel="canonical" href={abs(ctx.locale, ctx.path)} />
      {LOCALES.map((l) => (
        <link key={l} rel="alternate" hrefLang={l} href={abs(l, ctx.path)} />
      ))}
      <link rel="alternate" hrefLang="x-default" href={abs('fr', ctx.path)} />
      <meta property="og:type" content="website" />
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
    <header className="border-b border-neutral-200 dark:border-neutral-800">
      <a href="#main" className="sr-only focus:not-sr-only">
        {c.nav.skip}
      </a>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <a href={href(l, '')} className="text-lg font-bold text-brand-700 dark:text-brand-50">
          {SITE.product}
        </a>
        <button type="button" data-island="menu" aria-expanded="false" aria-controls="site-nav" className="min-h-11 rounded-lg px-3 ring-1 ring-current/20 md:hidden">
          {c.nav.menu}
        </button>
        <nav id="site-nav" aria-label={c.nav.menu} className="hidden w-full md:flex md:w-auto">
          <ul className="flex flex-col gap-1 md:flex-row md:items-center md:gap-4">
            {links.map(([p, label]) => (
              <li key={p}>
                <a href={href(l, p)} aria-current={ctx.path === p ? 'page' : undefined} className="inline-flex min-h-11 items-center hover:underline aria-[current=page]:font-semibold">
                  {label}
                </a>
              </li>
            ))}
            <li>
              <a href={`${SITE.appUrl}/sign-in`} className="inline-flex min-h-11 items-center hover:underline">
                {c.nav.signIn}
              </a>
            </li>
            <li>
              <a href={signupUrl(l)} data-cta="trial" className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 font-medium text-white hover:bg-brand-700">
                {c.nav.startTrial}
              </a>
            </li>
          </ul>
        </nav>
        <nav aria-label={c.nav.language} className="flex gap-2 text-sm">
          {LOCALES.map((x) => (
            <a key={x} href={href(x, ctx.path)} hrefLang={x} lang={x} aria-current={x === l ? 'true' : undefined} className="min-h-11 px-1 leading-[2.75rem] underline-offset-4 aria-[current=true]:font-bold aria-[current=true]:underline">
              {{ fr: 'Français', ar: 'العربية', en: 'English' }[x]}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}

function Footer({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const l = ctx.locale;
  return (
    <footer className="mt-16 border-t border-neutral-200 py-8 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4">
        <nav aria-label={c.footer.legal}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {(['terms', 'privacy', 'dpa', 'imprint'] as const).map((k) => (
              <li key={k}>
                <a href={href(l, `legal/${k}`)} className="underline">
                  {c.footer[k]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p>{t(c.footer.notPos)}</p>
        <p>{t(c.footer.rights, { year: new Date().getFullYear() })}</p>
      </div>
    </footer>
  );
}

function Shell({ ctx, title, description, jsonLd, children }: { ctx: PageContext; title: string; description: string; jsonLd?: object[]; children: ReactNode }) {
  const { c } = useC(ctx.locale);
  return (
    <html lang={ctx.locale} dir={DIR[ctx.locale]} data-sentry-dsn={SITE.sentryDsn || undefined} data-env={SITE.env}>
      <Head ctx={ctx} title={title} description={description} {...(jsonLd ? { jsonLd } : {})} />
      <body className="bg-white text-neutral-900 antialiased dark:bg-neutral-950 dark:text-neutral-100">
        {SITE.env !== 'production' ? <p className="bg-warning-600/20 px-4 py-2 text-center text-sm">{c.meta.draftNotice}</p> : null}
        <Header ctx={ctx} />
        <main id="main" className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-10">
          {children}
        </main>
        <Footer ctx={ctx} />
      </body>
    </html>
  );
}

const Cta = ({ href: to, children, hint }: { href: string; children: ReactNode; hint?: string }) => (
  <a href={to} data-cta={hint ?? 'trial'} className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-5 text-lg font-medium text-white hover:bg-brand-700">
    {children}
  </a>
);

function Items({ items, cols = 3 }: { items: { title: string; text: string }[]; cols?: 2 | 3 | 4 }) {
  const grid = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4' }[cols];
  return (
    <ul className={`grid gap-4 ${grid}`}>
      {items.map((i) => (
        <li key={i.title} className="rounded-xl border border-neutral-200 p-5 dark:border-neutral-800">
          <h3 className="mb-1 font-semibold">{i.title}</h3>
          <p className="text-neutral-700 dark:text-neutral-300">{i.text}</p>
        </li>
      ))}
    </ul>
  );
}

function Faq({ title, faq, t }: { title: string; faq: { q: string; a: string }[]; t: (s: string) => string }) {
  return (
    <section aria-labelledby="faq">
      <h2 id="faq" className="mb-4 text-2xl font-semibold">
        {title}
      </h2>
      <div className="flex flex-col gap-2">
        {faq.map((f) => (
          <details key={f.q} className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <summary className="cursor-pointer font-medium">{t(f.q)}</summary>
            <p className="mt-2">{t(f.a)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

const faqLd = (faq: { q: string; a: string }[], t: (s: string) => string) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: t(f.q), acceptedAnswer: { '@type': 'Answer', text: t(f.a) } })),
});

function CategoryStrip({ ctx, categories }: { ctx: PageContext; categories: Category[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {categories.map((cat) => (
        <li key={cat.code}>
          <a href={href(ctx.locale, `businesses/${slugOf(cat.code)}`)} className="flex min-h-16 items-center gap-3 rounded-xl border border-neutral-200 p-3 hover:border-brand-500 dark:border-neutral-800">
            <CategoryIcon iconKey={cat.iconKey} className="size-6 shrink-0 text-brand-600" />
            <span>{cat.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function PlanCards({ ctx, plans }: { ctx: PageContext; plans: Plan[] }) {
  const { c, t } = useC(ctx.locale);
  return (
    <div className="flex flex-col gap-4">
      <div data-island="price-toggle" role="radiogroup" aria-label={c.pricing.monthly} className="inline-flex w-fit rounded-lg border border-neutral-300 p-1 dark:border-neutral-700">
        {(['month', 'year'] as const).map((i) => (
          <button key={i} type="button" role="radio" aria-checked={i === 'month'} data-interval={i} className="min-h-10 rounded-md px-4 aria-checked:bg-brand-600 aria-checked:text-white">
            {i === 'month' ? c.pricing.monthly : c.pricing.yearly}
          </button>
        ))}
      </div>
      <ul className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => (
          <li key={p.code} data-plan={p.code} className="flex flex-col gap-3 rounded-xl border border-neutral-200 p-5 dark:border-neutral-800">
            <h2 className="text-xl font-semibold">{p.name}</h2>
            {(['month', 'year'] as const).map((i) =>
              p.prices[i] ? (
                <p key={i} data-interval-price={i} hidden={i === 'year'} className="text-2xl font-bold">
                  <span data-amount-minor={p.prices[i]!.amountMinor}>{price(p.prices[i]!.amountMinor, ctx.locale, p.prices[i]!.currency)}</span>{' '}
                  <span className="text-base font-normal text-neutral-600 dark:text-neutral-400">{i === 'month' ? c.pricing.perMonth : c.pricing.perYear}</span>
                </p>
              ) : null,
            )}
            <ul className="flex flex-col gap-1 text-sm">
              {planLines(c, p).map((line) => (
                <li key={line}>✓ {t(line)}</li>
              ))}
            </ul>
            <a href={signupUrl(ctx.locale, { plan: p.code })} data-cta="trial" className="mt-auto inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-600 px-4 font-medium text-white hover:bg-brand-700">
              {t(c.pricing.trial, { days: p.trialDays })}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────────── pages ─────────────────────────────

export function Home({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: SITE.product, url: SITE.url };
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
      <section className="flex flex-col items-start gap-5 py-6">
        <h1 className="text-4xl font-bold md:text-5xl">{t(h.heroTitle)}</h1>
        <p className="max-w-2xl text-xl text-neutral-700 dark:text-neutral-300">{t(h.heroText)}</p>
        <Cta href={signupUrl(ctx.locale)}>{c.nav.startTrial}</Cta>
      </section>
      <section aria-labelledby="steps">
        <h2 id="steps" className="mb-4 text-2xl font-semibold">
          {t(h.stepsTitle)}
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {h.steps.map((s, i) => (
            <li key={s.title} className="rounded-xl border border-neutral-200 p-5 dark:border-neutral-800">
              <span className="mb-2 inline-flex size-8 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{i + 1}</span>
              <h3 className="mb-1 font-semibold">{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="models">
        <h2 id="models" className="mb-4 text-2xl font-semibold">
          {h.modelsTitle}
        </h2>
        <Items items={[h.models.per_visit, h.models.per_service, h.models.per_amount]} />
      </section>
      <section aria-labelledby="card" className="rounded-2xl bg-brand-50 p-6 dark:bg-neutral-900">
        <h2 id="card" className="mb-2 text-2xl font-semibold">
          {h.cardTitle}
        </h2>
        <p>{h.cardText}</p>
      </section>
      <section aria-labelledby="categories">
        <h2 id="categories" className="mb-4 text-2xl font-semibold">
          {h.categoriesTitle}
        </h2>
        <CategoryStrip ctx={ctx} categories={ctx.snapshot.categories[ctx.locale]} />
      </section>
      <section aria-labelledby="pricing-teaser" className="flex flex-col items-start gap-3">
        <h2 id="pricing-teaser" className="text-2xl font-semibold">
          {h.pricingTitle}
        </h2>
        <p>{h.pricingText}</p>
        <a href={href(ctx.locale, 'pricing')} className="underline">
          {h.pricingCta}
        </a>
      </section>
      <Faq title={h.faqTitle} faq={h.faq} t={t} />
      <section className="flex flex-col items-start gap-3 rounded-2xl border border-neutral-200 p-6 dark:border-neutral-800">
        <h2 className="text-2xl font-semibold">{h.finalTitle}</h2>
        <p>{h.finalText}</p>
        <Cta href={signupUrl(ctx.locale)}>{c.nav.startTrial}</Cta>
      </section>
    </Shell>
  );
}

export function Features({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const items = [...c.features.items, ...(SITE.wallets ? [c.features.walletItem] : [])];
  return (
    <Shell ctx={ctx} title={t(c.features.title)} description={t(c.features.description)}>
      <h1 className="text-4xl font-bold">{c.features.heading}</h1>
      <Items items={items} cols={2} />
      <Cta href={signupUrl(ctx.locale)}>{c.nav.startTrial}</Cta>
    </Shell>
  );
}

export function HowItWorks({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={t(c.how.title)} description={t(c.how.description)}>
      <h1 className="text-4xl font-bold">{c.how.heading}</h1>
      <p className="text-xl">{c.how.intro}</p>
      <ol className="flex flex-col gap-4">
        {c.how.steps.map((s, i) => (
          <li key={s.title} className="flex gap-4">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{i + 1}</span>
            <div>
              <h2 className="font-semibold">{s.title}</h2>
              <p>{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <section className="rounded-2xl bg-brand-50 p-6 dark:bg-neutral-900">
        <h2 className="mb-2 text-2xl font-semibold">{c.how.keepTitle}</h2>
        <p>{t(c.how.keepText)}</p>
      </section>
      <Cta href={signupUrl(ctx.locale)}>{c.nav.startTrial}</Cta>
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
      <section className="flex flex-col items-start gap-4">
        <CategoryIcon iconKey={category.iconKey} className="size-12 text-brand-600" />
        <h1 className="text-4xl font-bold">{t(c.business.heading, vars)}</h1>
        {category.description ? <p className="text-xl">{category.description}</p> : null}
        <p>{c.business.intro}</p>
        <Cta href={signupUrl(ctx.locale, { category: category.code })} hint="trial-category">
          {c.business.cta}
        </Cta>
      </section>
      <section>
        <h2 className="mb-2 text-2xl font-semibold">{c.business.exampleTitle}</h2>
        <p>{c.business.exampleText}</p>
      </section>
      <section>
        <h2 className="mb-4 text-2xl font-semibold">{c.business.stepsTitle}</h2>
        <Items items={c.home.steps} />
      </section>
      <section>
        <h2 className="mb-4 text-2xl font-semibold">{c.business.others}</h2>
        <CategoryStrip ctx={ctx} categories={others} />
      </section>
    </Shell>
  );
}

export function Pricing({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={t(c.pricing.title)} description={t(c.pricing.description)} jsonLd={[faqLd(c.pricing.faq, t)]}>
      <h1 className="text-4xl font-bold">{c.pricing.heading}</h1>
      <p>{c.pricing.intro}</p>
      <PlanCards ctx={ctx} plans={ctx.snapshot.plans} />
      <p className="text-sm text-neutral-600 dark:text-neutral-400">{c.pricing.vatNote}</p>
      <Faq title={c.pricing.faqTitle} faq={c.pricing.faq} t={t} />
    </Shell>
  );
}

export function Customers({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={t(c.customers.title)} description={t(c.customers.description)}>
      <h1 className="text-4xl font-bold">{c.customers.heading}</h1>
      <Items items={c.customers.sections} cols={2} />
    </Shell>
  );
}

export function Contact({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const f = c.contact.fields;
  const input = 'min-h-12 w-full rounded-lg border border-neutral-300 bg-transparent px-3 dark:border-neutral-700';
  const field = (id: keyof typeof f, el: ReactNode) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`c-${id}`} className="font-medium">
        {f[id]}
      </label>
      {el}
    </div>
  );
  return (
    <Shell ctx={ctx} title={t(c.contact.title)} description={t(c.contact.description)}>
      <h1 className="text-4xl font-bold">{c.contact.heading}</h1>
      <p>{c.contact.intro}</p>
      <form data-island="contact" data-api={SITE.apiUrl} data-sitekey={SITE.turnstileSiteKey} noValidate className="flex max-w-xl flex-col gap-4">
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
        {field('phone', <input id="c-phone" name="phone" type="tel" dir="ltr" autoComplete="tel" className={input} />)}
        {field('email', <input id="c-email" name="email" type="email" dir="ltr" required autoComplete="email" className={input} />)}
        {field('message', <textarea id="c-message" name="message" required maxLength={2000} rows={6} className={`${input} py-2`} />)}
        {field(
          'locale',
          <select id="c-locale" name="locale" defaultValue={ctx.locale} className={input}>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>,
        )}
        <div data-turnstile />
        <p data-msg="invalid" hidden role="alert" className="text-danger-600">
          {c.contact.invalid}
        </p>
        <p data-msg="sent" hidden role="status" className="text-success-600">
          {c.contact.sent}
        </p>
        <p data-msg="failed" hidden role="alert" className="text-danger-600">
          {c.contact.failed}
        </p>
        <button type="submit" data-sending={c.contact.sending} className="min-h-12 w-fit rounded-lg bg-brand-600 px-6 font-medium text-white hover:bg-brand-700">
          {c.contact.submit}
        </button>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{c.contact.stored}</p>
      </form>
      <section aria-labelledby="direct">
        <h2 id="direct" className="mb-2 text-xl font-semibold">
          {c.contact.directTitle}
        </h2>
        <ul className="flex flex-col gap-1">
          <li>
            {c.contact.emailLabel}:{' '}
            <a href={`mailto:${SITE.contactEmail}`} className="underline" dir="ltr">
              {SITE.contactEmail}
            </a>
          </li>
          {SITE.whatsapp ? (
            <li>
              {c.contact.whatsappLabel}:{' '}
              <a href={`https://wa.me/${SITE.whatsapp}`} className="underline" dir="ltr">
                +{SITE.whatsapp}
              </a>
            </li>
          ) : null}
        </ul>
      </section>
    </Shell>
  );
}

export function Legal({ ctx, doc }: { ctx: PageContext; doc: 'terms' | 'privacy' | 'dpa' | 'imprint' }) {
  const { c, t } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={`${c.legal[doc]} — ${SITE.product}`} description={t(c.legal.description)}>
      <h1 className="text-4xl font-bold">{c.legal[doc]}</h1>
      <p data-legal-pending className="rounded-lg bg-warning-600/15 p-4">
        {c.legal.pending}
      </p>
      {doc === 'terms' ? <p>{t(c.legal.declaredAmounts)}</p> : null}
    </Shell>
  );
}

export function NotFound({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  return (
    <Shell ctx={ctx} title={`${c.notFound.title} — ${SITE.product}`} description={c.notFound.text}>
      <h1 className="text-4xl font-bold">{c.notFound.title}</h1>
      <p>{c.notFound.text}</p>
      <div className="flex flex-wrap gap-4">
        <a href={href(ctx.locale, '')} className="underline">
          {c.notFound.home}
        </a>
        <Cta href={signupUrl(ctx.locale)}>{c.notFound.signup}</Cta>
      </div>
    </Shell>
  );
}
