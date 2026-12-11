import { SITE } from '../env.js';
import { useC, type PageContext } from './shared/context.js';
import { Container } from './shared/ui.js';
import { Shell } from './shared/shell.js';
import { PageHero } from './shared/sections.js';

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
