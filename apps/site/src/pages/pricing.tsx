import { useC, type PageContext } from './shared/context.js';
import { Container, MUTED } from './shared/ui.js';
import { appLd, breadcrumbLd, faqLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { Faq, PageHero, PlanCards } from './shared/sections.js';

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
