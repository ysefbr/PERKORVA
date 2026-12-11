import { ArrowRight } from 'lucide-react';
import { href, useC, type PageContext } from './shared/context.js';
import { Container, Icon, RULE, SectionHead } from './shared/ui.js';
import { appLd, faqLd, orgLd, websiteLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { Faq, PlanCards, Proof } from './shared/sections.js';
import { Hero, Marquee } from './home/hero.js';
import { Switch } from './home/switch.js';
import { Story } from './home/story.js';
import { Models } from './home/models.js';
import { Owner } from './home/owner.js';
import { Colours } from './home/colours.js';
import { Types } from './home/types.js';
import { FinalCta } from './home/final.js';
import { StickyCta } from './home/sticky.js';

export function Home({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  return (
    <Shell ctx={ctx} title={t(h.title)} description={t(h.description)} jsonLd={[orgLd(ctx.locale), websiteLd(ctx.locale), appLd(ctx), faqLd(h.faq, t)]}>
      <Hero ctx={ctx} />
      <Marquee ctx={ctx} />
      <Switch ctx={ctx} />
      <Story ctx={ctx} />
      <Models ctx={ctx} />
      <Owner ctx={ctx} />
      <Colours ctx={ctx} />
      <Proof proof={h.proof} />
      <Types ctx={ctx} />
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
      <FinalCta ctx={ctx} />
      <StickyCta ctx={ctx} />
    </Shell>
  );
}
