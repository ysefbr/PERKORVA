import { CATEGORY_COPY } from '../../content/categories.js';
import type { Locale } from '../../content/schema.js';
import type { PageContext } from '../shared/context.js';
import { useC } from '../shared/context.js';
import { Container, SectionHead } from '../shared/ui.js';
import { PaperCard } from '../shared/art.js';
import { CategoryIndex } from '../shared/sections.js';

/** The sample business shown for a business type (from its page copy), or the generic one when it has none. */
export function previewName(code: string, locale: Locale, fallback: string): string {
  return CATEGORY_COPY[locale][code]?.mockBusiness ?? fallback;
}

/** Business types: the index (chips on phones); from lg a sticky card names the sample business of the hovered row. */
export function Types({ ctx }: { ctx: PageContext }) {
  const { c } = useC(ctx.locale);
  const h = c.home;
  const cats = ctx.snapshot.categories[ctx.locale];
  const name = (code: string) => previewName(code, ctx.locale, h.mock.business);
  return (
    <section aria-labelledby="categories" className="py-20 sm:py-24">
      <Container>
        <SectionHead id="categories" kicker={c.nav.businesses} title={h.categoriesTitle} />
        <div className="grid gap-12 lg:grid-cols-[1fr_20rem] lg:gap-14">
          <CategoryIndex ctx={ctx} categories={cats} preview={name} />
          <div className="hidden lg:block">
            <div data-type-preview="" className="type-preview sticky top-28">
              <PaperCard m={{ ...h.mock, business: cats[0] ? name(cats[0].code) : h.mock.business }} tone="stamp" filled={5} animate={false} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
