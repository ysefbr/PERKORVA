import type { PageContext } from '../shared/context.js';
import { useC } from '../shared/context.js';
import { Container, DISPLAY, MUTED, SectionHead } from '../shared/ui.js';
import { ModelVisual } from '../shared/art.js';

const MODELS = ['per_visit', 'per_service', 'per_amount'] as const;

/** Three ways to earn, as tickets: stacked on phones, three across from md; they tilt toward a fine pointer. */
export function Models({ ctx }: { ctx: PageContext }) {
  const h = useC(ctx.locale).c.home;
  return (
    <section aria-labelledby="models" className="py-16 sm:py-24">
      <Container>
        <SectionHead id="models" title={h.modelsTitle} />
        <ul className="stagger grid gap-4 md:grid-cols-3 md:gap-5">
          {MODELS.map((k) => (
            <li key={k} className="reveal">
              <div data-tilt="" className="tilt h-full">
                <div className="ticket flex h-full flex-col rounded-[1.5rem] bg-card text-ink dark:bg-night-2 dark:text-chalk">
                  <div className="flex h-[6.5rem] items-center px-7">
                    <ModelVisual kind={k} />
                  </div>
                  <div className="mx-6 border-t-2 border-dashed border-line dark:border-night-line" />
                  <div className="flex flex-col gap-2 p-7">
                    <h3 className={`${DISPLAY} text-2xl`}>{h.models[k].title}</h3>
                    <p className={MUTED}>{h.models[k].text}</p>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
