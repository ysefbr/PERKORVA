import { Fragment } from 'react';
import { Check, Pause, Play } from 'lucide-react';
import { CategoryIcon } from '@lp/ui/category-icons';
import { SITE } from '../../env.js';
import { DIR, href, signupUrl, useC, whatsappUrl, type PageContext } from '../shared/context.js';
import { Container, Cta, DISPLAY, Icon, Kicker, MUTED } from '../shared/ui.js';
import { PaperCard, Seal } from '../shared/art.js';

/** Hero: one-colour title whose words rise in turn, the trial CTA, a talk link, and the 3D card (static card first). */
export function Hero({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const m = h.mock;
  const copy = JSON.stringify({ business: m.business, hello: m.hello, next: m.next, reward: m.reward, member: m.member, product: SITE.product, locale: ctx.locale, rtl: DIR[ctx.locale] === 'rtl' });
  const words = t(h.heroTitle).split(/\s+/);
  const talk = SITE.whatsapp ? whatsappUrl(SITE.whatsapp) : href(ctx.locale, 'contact');
  return (
    <section className="hero-grid relative overflow-hidden">
      <Container className="grid items-center gap-6 pb-14 pt-10 sm:pt-16 lg:grid-cols-[1.05fr_1fr] lg:gap-4 lg:pb-20 lg:pt-20">
        <div className="relative z-10 min-w-0">
          <div className="hero-enter hero-enter-1">
            <Kicker>{h.heroBadge}</Kicker>
          </div>
          <h1 className={`${DISPLAY} mt-6 text-[clamp(2.6rem,6.4vw,4.75rem)] leading-[1] rtl:leading-[1.35] sm:mt-7`}>
            {words.map((w, i) => (
              <Fragment key={i}>
                {i ? ' ' : null}
                <span className="hero-word">{w}</span>
              </Fragment>
            ))}
          </h1>
          <svg viewBox="0 0 300 16" aria-hidden="true" className="mt-4 h-4 w-56 text-stamp rtl:-scale-x-100">
            <path className="draw" pathLength={1} d="M3 11C58 3 112 3 160 7s92 6 137-2" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
          </svg>
          <p className={`hero-enter hero-enter-2 mt-6 max-w-xl text-lg sm:text-xl ${MUTED}`}>{t(h.heroText)}</p>
          <div data-hero-ctas="" className="hero-enter hero-enter-3 mt-9 flex flex-wrap gap-3">
            <Cta href={signupUrl(ctx.locale)} variant="stamp">
              {c.nav.startTrial}
            </Cta>
            <Cta href={href(ctx.locale, 'how-it-works')} variant="secondary">
              {h.heroSecondary}
            </Cta>
          </div>
          <p className="hero-enter hero-enter-3 mt-5">
            <a href={talk} className="font-semibold underline decoration-stamp decoration-2 underline-offset-[0.35em] hover:decoration-stamp-ink dark:hover:decoration-ember">
              {h.talk}
            </a>
          </p>
          <ul className={`stagger-fast mt-8 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[0.8rem] sm:mt-10 sm:gap-x-6 ${MUTED}`}>
            {h.trust.map((x) => (
              <li key={x} className="hero-enter flex items-center gap-2">
                <Icon icon={Check} className="size-4 shrink-0 text-stamp-ink dark:text-ember" />
                {x}
              </li>
            ))}
          </ul>
        </div>
        <div data-island="hero3d" data-copy={copy} className="hero-stage touch-pan-y select-none relative mx-auto grid aspect-[11/10] w-full min-w-0 max-w-[40rem] place-items-center sm:aspect-[5/4] lg:aspect-square">
          <Seal id="seal-hero" className="pointer-events-none absolute end-0 top-2 z-10 hidden size-32 text-ink lg:block dark:text-chalk" />
          <div className="table-card mt-5 w-[min(82%,24rem)] sm:mt-0 sm:w-[min(88%,27rem)]">
            <PaperCard m={m} />
          </div>
        </div>
      </Container>
    </section>
  );
}

/** Business types as a moving band (decorative; the list with links is further down), with a pause button. */
export function Marquee({ ctx }: { ctx: PageContext }) {
  const h = useC(ctx.locale).c.home;
  const cats = ctx.snapshot.categories[ctx.locale];
  return (
    <div className="marquee relative">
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
      <button
        type="button"
        data-island="marquee"
        aria-pressed="false"
        aria-label={h.pause}
        data-pause={h.pause}
        data-play={h.play}
        className="marquee-btn absolute end-3 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-paper text-ink ring-1 ring-ink/15 transition-colors hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp-ink sm:end-5 dark:bg-night dark:text-chalk dark:ring-night-line dark:hover:bg-night-2 dark:focus-visible:outline-ember"
      >
        <Icon icon={Pause} className="marquee-icon-pause size-4" />
        <Icon icon={Play} className="marquee-icon-play size-4" />
      </button>
    </div>
  );
}
