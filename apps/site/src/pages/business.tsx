import { Gift } from 'lucide-react';
import { CategoryIcon } from '@lp/ui/category-icons';
import { CATEGORY_COPY } from '../content/categories.js';
import type { Category } from '../snapshot/types.js';
import { signupUrl, slugOf, useC, type PageContext } from './shared/context.js';
import { Container, Cta, DISPLAY, Icon, Kicker, MUTED, RULE, SectionHead } from './shared/ui.js';
import { PaperCard } from './shared/art.js';
import { breadcrumbLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { CategoryIndex, Faq } from './shared/sections.js';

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
