import { SITE } from '../../env.js';
import type { PageContext } from '../shared/context.js';
import { href, signupUrl, useC, whatsappUrl } from '../shared/context.js';
import { Container, Cta, DISPLAY } from '../shared/ui.js';
import { PaperCard } from '../shared/art.js';
import { BlendIn } from './story.js';

/** Closing night chapter: the call to start, a talk link, and a card whose eighth stamp lands as it comes into view. */
export function FinalCta({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  const talk = SITE.whatsapp ? whatsappUrl(SITE.whatsapp) : href(ctx.locale, 'contact');
  return (
    <>
      <BlendIn />
      <section data-cta-band="" aria-labelledby="final" className="night overflow-hidden pb-24 pt-12 sm:pb-32 sm:pt-16">
        <Container className="grid items-center gap-14 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
          <div className="reveal min-w-0">
            <h2 id="final" className={`${DISPLAY} text-[clamp(2.6rem,6.5vw,5.5rem)] leading-[0.98] rtl:leading-[1.35]`}>
              {t(h.finalTitle)}
            </h2>
            <p className="mt-6 max-w-xl text-lg text-dim sm:text-xl">{t(h.finalText)}</p>
            <div className="mt-10 flex flex-wrap items-center gap-x-7 gap-y-5">
              <Cta href={signupUrl(ctx.locale)} variant="ember">
                {c.nav.startTrial}
              </Cta>
              <a href={talk} className="font-semibold text-chalk underline decoration-ember decoration-2 underline-offset-[0.35em] hover:decoration-chalk">
                {h.talk}
              </a>
            </div>
          </div>
          <div className="reveal mx-auto w-[min(88%,26rem)] min-w-0 lg:w-full">
            <div className="final-card -rotate-3">
              <PaperCard m={h.mock} filled={8} animate={false} landing />
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
