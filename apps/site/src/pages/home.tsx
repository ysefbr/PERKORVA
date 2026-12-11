import { ArrowRight, Palette, QrCode, WifiOff, type LucideIcon } from 'lucide-react';
import { href, useC, type PageContext } from './shared/context.js';
import { Container, DISPLAY, Icon, MUTED, RULE, SectionHead } from './shared/ui.js';
import { ModelVisual, PaperCard } from './shared/art.js';
import { appLd, faqLd, orgLd, websiteLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { CategoryIndex, CtaBand, Faq, PlanCards } from './shared/sections.js';
import { Hero, Marquee } from './home/hero.js';
import { Switch } from './home/switch.js';
import { Story } from './home/story.js';

const CARD_POINT_ICONS: LucideIcon[] = [Palette, WifiOff, QrCode];

export function Home({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const m = h.mock;
  const cats = ctx.snapshot.categories[ctx.locale];
  return (
    <Shell ctx={ctx} title={t(h.title)} description={t(h.description)} jsonLd={[orgLd(ctx.locale), websiteLd(ctx.locale), appLd(ctx), faqLd(h.faq, t)]}>
      <Hero ctx={ctx} />
      <Marquee ctx={ctx} />
      <Switch ctx={ctx} />
      <Story ctx={ctx} />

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
