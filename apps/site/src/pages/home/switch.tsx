import type { PageContext } from '../shared/context.js';
import { DIR, useC } from '../shared/context.js';
import { Container, DISPLAY, MUTED, RULE, SectionHead } from '../shared/ui.js';
import { PaperToDigital } from '../shared/art.js';

/**
 * Before → after: each "before" line, struck through as it scrolls in, paired with the benefit that replaces it.
 * Below lg the cards come right after the heading, so the wipe happens as the section is entered.
 */
export function Switch({ ctx }: { ctx: PageContext }) {
  const h = useC(ctx.locale).c.home;
  return (
    <section id="switch" aria-labelledby="switch-title" className="py-20 sm:py-28">
      <Container className="grid items-center gap-y-10 lg:grid-cols-[1fr_1.05fr] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-0">
        <SectionHead id="switch-title" kicker={h.switchKicker} title={h.switchTitle} className="mb-0 lg:mb-10" />
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <PaperToDigital m={h.mock} rtl={DIR[ctx.locale] === 'rtl'} />
        </div>
        <ol className={`stagger min-w-0 self-start border-t lg:col-start-1 ${RULE}`}>
          {h.benefits.map((b, i) => (
            <li key={b.title} className={`reveal grid gap-1.5 border-b py-6 ${RULE}`}>
              <s className={`strike justify-self-start font-mono text-sm no-underline ${MUTED}`}>{h.before[i]}</s>
              <h3 className={`${DISPLAY} text-2xl sm:text-3xl`}>{b.title}</h3>
              <p className={`text-lg ${MUTED}`}>{b.text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
