import { ArrowRight, Check, Palette, QrCode, ScanLine, ShieldCheck, Smartphone, WifiOff, type LucideIcon } from 'lucide-react';
import { CategoryIcon } from '@lp/ui/category-icons';
import { SITE } from '../env.js';
import { DIR, href, signupUrl, useC, type PageContext } from './shared/context.js';
import { Container, Cta, DISPLAY, Icon, Kicker, MUTED, RULE, SectionHead } from './shared/ui.js';
import { ModelVisual, PaperCard, Seal, StoryPhone } from './shared/art.js';
import { appLd, faqLd, orgLd, websiteLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { CategoryIndex, CtaBand, Faq, PlanCards } from './shared/sections.js';

const BENEFIT_ICONS: LucideIcon[] = [Smartphone, ScanLine, ShieldCheck];

const CARD_POINT_ICONS: LucideIcon[] = [Palette, WifiOff, QrCode];

export function Home({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const m = h.mock;
  const cats = ctx.snapshot.categories[ctx.locale];
  const copy = JSON.stringify({ business: m.business, hello: m.hello, next: m.next, reward: m.reward, member: m.member, product: SITE.product, locale: ctx.locale, rtl: DIR[ctx.locale] === 'rtl' });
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
