import type { ReactNode } from 'react';
import { ArrowRight, BarChart3, Check, Download, Gift, Languages, Mail, MapPin, MessageCircle, Palette, QrCode, Scale, ScanLine, ShieldCheck, Smartphone, Sparkles, Users, Wallet, WifiOff, type LucideIcon } from 'lucide-react';
import { CategoryIcon } from '@lp/ui/category-icons';
import { SITE } from '../env.js';
import { CATEGORY_COPY } from '../content/categories.js';
import type { Category } from '../snapshot/types.js';
import { DIR, href, signupUrl, slugOf, useC, type PageContext } from './shared/context.js';
import { Container, Cta, DISPLAY, Icon, Kicker, MUTED, RULE, SectionHead } from './shared/ui.js';
import { InkMark, ModelVisual, PaperCard, Seal, StoryPhone } from './shared/art.js';
import { appLd, breadcrumbLd, faqLd, orgLd, websiteLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { CategoryIndex, CtaBand, Faq, PageHero, PlanCards } from './shared/sections.js';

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
export type { PageContext } from './shared/context.js';
export { slugOf, signupUrl, planLines, price } from './shared/context.js';
export { Logo } from './shared/ui.js';
export { OG_IMAGE } from './shared/shell.js';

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
