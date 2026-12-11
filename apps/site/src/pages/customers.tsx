import { MessageCircle, QrCode, ShieldCheck, Smartphone, Sparkles, type LucideIcon } from 'lucide-react';
import { useC, type PageContext } from './shared/context.js';
import { Container, DISPLAY, Icon, MUTED, RULE } from './shared/ui.js';
import { StoryPhone } from './shared/art.js';
import { breadcrumbLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { PageHero } from './shared/sections.js';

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
