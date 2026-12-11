import { BarChart3, Scale, Users, type LucideIcon } from 'lucide-react';
import type { PageContext } from '../shared/context.js';
import { useC } from '../shared/context.js';
import { Container, Icon, RULE, SectionHead } from '../shared/ui.js';
import { DashboardMock } from '../shared/art.js';

const POINT_ICONS: LucideIcon[] = [BarChart3, Scale, Users];

/** Behind the counter: what the owner sees (an illustration with sample figures) and three points. */
export function Owner({ ctx }: { ctx: PageContext }) {
  const h = useC(ctx.locale).c.home;
  return (
    <section aria-labelledby="owner" className="bg-paper-2 py-20 sm:py-24 dark:bg-night-2">
      <Container className="grid items-center gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
        <div className="reveal min-w-0 max-lg:order-last">
          <DashboardMock m={h.owner.mock} week={h.week} sample={h.sample} />
        </div>
        <div className="min-w-0">
          <SectionHead id="owner" kicker={h.ownerKicker} title={h.owner.title} text={h.owner.text} className="mb-10" />
          <ul className={`stagger border-t ${RULE}`}>
            {h.owner.points.map((p, i) => (
              <li key={p} className={`reveal flex items-center gap-3.5 border-b py-4 text-base font-semibold sm:gap-5 sm:py-5 sm:text-xl ${RULE}`}>
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-paper sm:size-11 dark:bg-chalk dark:text-night">
                  <Icon icon={POINT_ICONS[i]!} className="size-4 sm:size-5" />
                </span>
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}
