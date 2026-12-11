import { ShieldCheck } from 'lucide-react';
import { useC, type PageContext } from './shared/context.js';
import { Container, DISPLAY, Icon, MUTED, RULE } from './shared/ui.js';
import { InkMark } from './shared/art.js';
import { breadcrumbLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { CtaBand, PageHero } from './shared/sections.js';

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
