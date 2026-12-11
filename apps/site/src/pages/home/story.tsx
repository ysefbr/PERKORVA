import type { PageContext } from '../shared/context.js';
import { useC } from '../shared/context.js';
import { Container, DISPLAY, SectionHead } from '../shared/ui.js';
import { StoryPhone } from '../shared/art.js';

/** Decorative strips that blend the light page into a night chapter and back (flat in dark theme). */
export const BlendIn = () => <div aria-hidden="true" className="blend-in h-[clamp(7.5rem,12vw,10.5rem)]" />;
export const BlendOut = () => <div aria-hidden="true" className="blend-out h-[clamp(7.5rem,12vw,10.5rem)]" />;

/** How it works, as a night chapter: the sticky phone follows the steps; a rail fills as the steps pass. */
export function Story({ ctx }: { ctx: PageContext }) {
  const { c, t } = useC(ctx.locale);
  const h = c.home;
  return (
    <>
      <BlendIn />
      <section aria-labelledby="steps" className="night py-16 sm:py-20">
        <Container data-island="story" className="grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-24">
          <div className="min-w-0 lg:col-start-2 lg:row-start-1">
            <SectionHead id="steps" kicker={c.nav.howItWorks} title={t(h.stepsTitle)} className="mb-6 lg:mb-8" night />
          </div>
          {/* Below lg the phone (drawn smaller) stays pinned under the header while the steps scroll beneath it. */}
          <div className="story-sticky sticky top-16 z-10 flex min-w-0 items-center justify-center self-start bg-night pb-3 pt-2 lg:top-20 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:h-[calc(100vh-6rem)] lg:bg-transparent lg:p-0">
            <StoryPhone c={c} />
          </div>
          <div className="min-w-0 lg:col-start-2">
            <div className="relative ps-6 sm:ps-8">
              <span aria-hidden="true" className="story-rail" />
              <ol data-story-steps="">
                {h.steps.map((s, i) => (
                  <li key={s.title} data-step={String(i + 1)} className="story-step flex min-h-[52vh] cursor-pointer flex-col justify-center gap-3 border-t border-night-line py-8 lg:min-h-[42vh] lg:py-10">
                    <span className="step-num font-display text-6xl font-bold leading-none text-ember sm:text-7xl" dir="ltr" aria-hidden="true">
                      0{i + 1}
                    </span>
                    <h3 className={`${DISPLAY} text-3xl sm:text-4xl`}>{s.title}</h3>
                    <p className="max-w-md text-lg text-dim">{s.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </Container>
      </section>
      <BlendOut />
    </>
  );
}
