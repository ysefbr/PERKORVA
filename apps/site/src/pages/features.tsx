import { BarChart3, Download, Gift, MapPin, Scale, ScanLine, Smartphone, Sparkles, Users, Wallet, type LucideIcon } from 'lucide-react';
import { SITE } from '../env.js';
import { signupUrl, useC, type PageContext } from './shared/context.js';
import { Container, Cta, DISPLAY, Icon, MUTED, RULE } from './shared/ui.js';
import { breadcrumbLd } from './shared/structured-data.js';
import { Shell } from './shared/shell.js';
import { CtaBand, PageHero } from './shared/sections.js';

const FEATURE_ICONS: LucideIcon[] = [Smartphone, ScanLine, Gift, Scale, BarChart3, Users, MapPin, Download];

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
