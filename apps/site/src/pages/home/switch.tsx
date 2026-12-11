import type { PageContext } from '../shared/context.js';
import { useC } from '../shared/context.js';
import { Container, DISPLAY, MUTED, RULE, SectionHead } from '../shared/ui.js';
import { PaperToDigital } from '../shared/art.js';

/** Before → after: each "before" line (struck through) paired with the benefit that replaces it. */
export function Switch({ ctx }: { ctx: PageContext }) {
  const h = useC(ctx.locale).c.home;
  return (
    <section id="switch" aria-labelledby="switch-title" className="py-20 sm:py-28">
      <Container className="grid items-center gap-14 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
        <div className="min-w-0">
          <SectionHead id="switch-title" kicker={h.switchKicker} title={h.switchTitle} className="mb-10" />
          <ol className={`stagger border-t ${RULE}`}>
            {h.benefits.map((b, i) => (
              <li key={b.title} className={`reveal grid gap-1.5 border-b py-6 ${RULE}`}>
                <s className={`font-mono text-sm decoration-clay decoration-2 ${MUTED}`}>{h.before[i]}</s>
                <h3 className={`${DISPLAY} text-2xl sm:text-3xl`}>{b.title}</h3>
                <p className={`text-lg ${MUTED}`}>{b.text}</p>
              </li>
            ))}
          </ol>
        </div>
        <div className="min-w-0">
          <PaperToDigital m={h.mock} />
        </div>
      </Container>
    </section>
  );
}
