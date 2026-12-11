import { Palette, QrCode, WifiOff, type LucideIcon } from 'lucide-react';
import type { PageContext } from '../shared/context.js';
import { useC } from '../shared/context.js';
import { Container, Icon, RULE, SectionHead } from '../shared/ui.js';
import { PaperCard, type CardTone } from '../shared/art.js';

const POINT_ICONS: LucideIcon[] = [Palette, WifiOff, QrCode];
/** Swatch order matches `home.tones` (teal, clay, navy, paper). */
const SWATCHES: { tone: CardTone; dot: string }[] = [
  { tone: 'stamp', dot: 'bg-stamp-ink' },
  { tone: 'clay', dot: 'bg-clay' },
  { tone: 'ink', dot: 'bg-ink ring-1 ring-chalk/20' },
  { tone: 'paper', dot: 'bg-card ring-1 ring-ink/20' },
];

/**
 * Your card, your colours: a fan of cards; the swatches re-tint the front one. The front card holds one drawing per
 * tone and `data-tone` shows one (styles.css). The swatches stay hidden until the island wires them.
 */
export function Colours({ ctx }: { ctx: PageContext }) {
  const h = useC(ctx.locale).c.home;
  const m = h.mock;
  return (
    <section aria-labelledby="card" className="overflow-hidden py-20 sm:py-24">
      <Container className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div className="flex min-w-0 flex-col items-center gap-8">
          <div data-island="fan" className="fan fan-scroll grid w-full place-items-center py-10">
            {(['clay', 'ink'] as const).map((tone) => (
              <div key={tone} data-fan-card={tone} className="fan-card w-[min(68%,18rem)] cursor-pointer sm:w-[min(78%,22rem)] [grid-area:1/1]">
                <PaperCard m={m} tone={tone} filled={4} animate={false} />
              </div>
            ))}
            <div data-fan-card="front" className="fan-card w-[min(68%,18rem)] cursor-pointer sm:w-[min(78%,22rem)] [grid-area:1/1]">
              <div data-tone-target="" data-tone="stamp" className="tone-stack grid">
                {SWATCHES.map(({ tone }) => (
                  <div key={tone} data-card-tone={tone} className="tone-card [grid-area:1/1]">
                    <PaperCard m={m} tone={tone} filled={7} animate={false} />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div role="radiogroup" data-island="swatches" aria-label={h.swatches} hidden className="flex items-center gap-2 rounded-full bg-card p-1.5 ring-1 ring-ink/10 dark:bg-night-2 dark:ring-night-line">
            {SWATCHES.map(({ tone, dot }, i) => (
              <button
                key={tone}
                type="button"
                role="radio"
                data-tone={tone}
                aria-checked={tone === 'stamp'}
                aria-label={h.tones[i]}
                tabIndex={tone === 'stamp' ? 0 : -1}
                className="swatch inline-flex size-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp-ink aria-checked:bg-ink/[0.07] dark:focus-visible:outline-ember dark:aria-checked:bg-chalk/10"
              >
                <span className={`block size-6 rounded-full ${dot}`} />
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <SectionHead id="card" title={h.cardTitle} text={h.cardText} className="mb-10" />
          <ul className={`stagger border-t ${RULE}`}>
            {h.cardPoints.map((p, i) => (
              <li key={p} className={`reveal group flex items-center gap-3.5 border-b py-4 text-base font-semibold sm:gap-5 sm:py-5 sm:text-xl ${RULE}`}>
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-transform duration-300 group-hover:scale-110 group-hover:bg-stamp-ink sm:size-11 dark:bg-chalk dark:text-night dark:group-hover:bg-ember">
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
