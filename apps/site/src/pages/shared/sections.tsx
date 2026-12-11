import type { ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Check, Plus } from 'lucide-react';
import { CategoryIcon } from '@lp/ui/category-icons';
import type { Content } from '../../content/schema.js';
import type { Category, Plan } from '../../snapshot/types.js';
import { href, planLines, price, signupUrl, slugOf, useC, type PageContext } from './context.js';
import { Container, DISPLAY, Icon, Kicker, MUTED, RULE } from './ui.js';
import { InkMark, Seal } from './art.js';

/** Title band of the inner pages. */
export function PageHero({ kicker, title, text, children }: { kicker: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <section className={`border-b ${RULE}`}>
      <Container className="py-16 sm:py-24">
        <Kicker>{kicker}</Kicker>
        <h1 className={`${DISPLAY} mt-6 max-w-5xl text-[clamp(2.5rem,6.5vw,5.25rem)] leading-[0.98] rtl:leading-[1.35]`}>{title}</h1>
        {text ? <p className={`mt-6 max-w-2xl text-lg sm:text-xl ${MUTED}`}>{text}</p> : null}
        {children ? <div className="no-scrollbar max-sm:-mx-5 max-sm:px-5 mt-9 flex flex-nowrap gap-3 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">{children}</div> : null}
      </Container>
    </section>
  );
}

export function Faq({ id, title, faq, t }: { id: string; title: string; faq: { q: string; a: string }[]; t: (s: string) => string }) {
  return (
    <section aria-labelledby={id} className="py-24">
      <Container className="grid gap-10 lg:grid-cols-[1fr_1.7fr] lg:gap-20">
        <div className="min-w-0">
          <h2 id={id} className={`${DISPLAY} text-[clamp(2.1rem,4.5vw,3.5rem)] leading-[1.02] rtl:leading-[1.4] lg:sticky lg:top-28`}>
            {title}
          </h2>
        </div>
        <div className={`min-w-0 border-t ${RULE}`}>
          {faq.map((f) => (
            <details key={f.q} className={`faq-item group border-b ${RULE}`}>
              <summary className="flex min-h-18 cursor-pointer list-none items-center justify-between gap-6 py-5 font-display text-lg font-semibold sm:text-xl [&::-webkit-details-marker]:hidden">
                {t(f.q)}
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full ring-1 ring-ink/20 transition-all duration-300 group-open:rotate-45 group-open:bg-stamp-ink group-open:text-white group-open:ring-0 motion-reduce:transition-none dark:ring-chalk/25 dark:group-open:bg-ember dark:group-open:text-night">
                  <Icon icon={Plus} className="size-4" />
                </span>
              </summary>
              <p className={`faq-body max-w-2xl pb-7 text-lg ${MUTED}`}>{t(f.a)}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

/** Business types as an index: single-row horizontal cards on mobile, 2-col index on md+. */
/** Business types: wrapping chips on phones, an index from md. `preview` names the sample business a row shows (Home). */
export function CategoryIndex({ ctx, categories, preview }: { ctx: PageContext; categories: Category[]; preview?: (code: string) => string }) {
  return (
    <ul className={`stagger-grid max-md:flex max-md:flex-wrap max-md:gap-2.5 md:grid md:grid-cols-2 md:gap-x-14 md:border-t ${RULE}`}>
      {categories.map((cat) => (
        <li key={cat.code} className={`reveal md:border-b ${RULE}`}>
          <a
            href={href(ctx.locale, `businesses/${slugOf(cat.code)}`)}
            {...(preview ? { 'data-preview-name': preview(cat.code) } : {})}
            className={`group flex items-center gap-3.5 whitespace-nowrap font-display font-semibold transition-all duration-300 hover:text-stamp-ink active:scale-[0.99] max-md:min-h-12 max-md:gap-2.5 max-md:rounded-full max-md:border max-md:bg-card max-md:py-1.5 max-md:pe-4 max-md:ps-1.5 max-md:text-base md:min-h-22 md:gap-5 md:py-4 md:text-2xl dark:hover:text-ember max-md:dark:bg-night-2 ${RULE}`}
          >
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full ring-1 ring-ink/15 transition-all duration-300 group-hover:scale-105 group-hover:bg-stamp-ink group-hover:text-white group-hover:ring-0 md:size-12 dark:ring-chalk/20 dark:group-hover:bg-ember dark:group-hover:text-night">
              <CategoryIcon iconKey={cat.iconKey} className="size-4 md:size-5" />
            </span>
            <span>{cat.name}</span>
            <Icon icon={ArrowUpRight} className="ms-auto size-5 shrink-0 transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 max-md:hidden rtl:-scale-x-100 rtl:group-hover:-translate-x-1 md:size-6" />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function CtaBand({ ctx, title, text }: { ctx: PageContext; title: string; text: string }) {
  const { c } = useC(ctx.locale);
  return (
    <section className="px-3 pb-3 sm:px-5 sm:pb-5">
      <div className="relative overflow-hidden rounded-[2rem] bg-stamp-ink px-6 py-20 text-white sm:px-14 sm:py-28 dark:bg-night-2 dark:ring-1 dark:ring-night-line">
        <Seal id="seal-cta" className="pointer-events-none absolute -bottom-10 -end-10 size-48 text-white/25 opacity-75 sm:-bottom-12 sm:-end-10 sm:size-72 sm:opacity-100 md:-bottom-10 md:-end-6 md:size-96 dark:[&_circle]:fill-ember" />
        <div className="reveal relative max-w-3xl">
          <h2 className={`${DISPLAY} text-[clamp(2.5rem,6vw,5rem)] leading-[0.98] rtl:leading-[1.35]`}>{title}</h2>
          <p className="mt-5 max-w-xl text-lg text-white/90 sm:text-xl dark:text-chalk/85">{text}</p>
          <div className="mt-10">
            <a
              href={signupUrl(ctx.locale)}
              data-cta="trial"
              className="group inline-flex min-h-14 items-center gap-3 rounded-full bg-white px-8 text-lg font-semibold text-ink transition-all duration-300 hover:bg-ink hover:text-white hover:shadow-[0_14px_30px_-10px_rgb(0_0_0/0.35)] active:scale-[0.98] md:hover:-translate-y-0.5 dark:bg-ember dark:text-night dark:hover:bg-chalk"
            >
              {c.nav.startTrial}
              <Icon icon={ArrowRight} className="size-5 transition-transform duration-300 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function PlanCards({ ctx, plans, level = 2 }: { ctx: PageContext; plans: Plan[]; level?: 2 | 3 }) {
  const { c, t } = useC(ctx.locale);
  const H = level === 2 ? 'h2' : 'h3';
  // The middle plan is drawn as the featured one (a layout choice, no claim attached).
  const featured = plans.length >= 3 ? plans[Math.floor(plans.length / 2)]!.code : null;
  return (
    <div className="flex flex-col items-center gap-10">
      <div data-island="price-toggle" role="radiogroup" aria-label={`${c.pricing.monthly} / ${c.pricing.yearly}`} className="no-scrollbar inline-flex max-w-full flex-nowrap overflow-x-auto rounded-full p-1 ring-1 ring-ink/20 dark:ring-chalk/25">
        {(['month', 'year'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === 'month'}
            data-interval={i}
            className="min-h-11 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-medium text-ink-2 transition-colors aria-checked:bg-ink aria-checked:text-paper sm:px-6 sm:text-base dark:text-chalk/85 dark:aria-checked:bg-chalk dark:aria-checked:text-night"
          >
            {i === 'month' ? c.pricing.monthly : c.pricing.yearly}
          </button>
        ))}
      </div>
      <ul className="stagger no-scrollbar max-md:-mx-5 max-md:flex max-md:w-auto max-md:snap-x max-md:snap-mandatory max-md:gap-4 max-md:self-stretch max-md:overflow-x-auto max-md:px-5 max-md:py-2 md:grid md:w-full md:grid-cols-3 md:items-stretch md:gap-5">
        {plans.map((p, idx) => {
          const hi = p.code === featured;
          return (
            <li
              key={p.code}
              data-plan={p.code}
              data-spotlight=""
              {...(hi ? { 'data-featured': '' } : {})}
              className={`reveal relative flex flex-col gap-6 overflow-hidden rounded-[1.75rem] p-6 transition-[opacity,transform,box-shadow] duration-300 max-md:w-[82vw] max-md:max-w-[21rem] max-md:shrink-0 max-md:snap-center md:hover:-translate-y-1.5 sm:gap-7 sm:p-8 ${hi ? 'bg-stamp-ink text-white md:-my-4 md:py-12 md:hover:shadow-[0_24px_50px_-20px_rgb(15_118_110/0.45)] dark:bg-chalk dark:text-night' : 'bg-card text-ink ring-1 ring-ink/10 md:hover:shadow-[0_20px_40px_-24px_rgb(15_23_42/0.2)] dark:bg-night-2 dark:text-chalk dark:ring-night-line'}`}
            >
              {hi ? <InkMark className="ink-float pointer-events-none absolute -end-6 -top-6 size-28 rotate-12 opacity-90" /> : null}
              {hi ? <p className="self-start rounded-full bg-stamp px-3 py-1 font-mono text-xs font-bold text-ink">{c.pricing.recommended}</p> : null}
              <H className={`${DISPLAY} text-2xl`}>{p.name}</H>
              {(['month', 'year'] as const).map((i) =>
                p.prices[i] ? (
                  <p key={i} data-interval-price={i} hidden={i === 'year'} className="flex flex-wrap items-baseline gap-x-2">
                    <span data-amount-minor={p.prices[i]!.amountMinor} className="whitespace-nowrap font-display text-[2.25rem] font-bold tracking-[-0.04em] tabular-nums sm:text-5xl" dir="ltr">
                      {price(p.prices[i]!.amountMinor, ctx.locale, p.prices[i]!.currency)}
                    </span>
                    <span className={hi ? 'opacity-75' : MUTED}>{i === 'month' ? c.pricing.perMonth : c.pricing.perYear}</span>
                  </p>
                ) : null,
              )}
              <ul className={`flex flex-col border-t border-dashed pt-6 text-[0.95rem] ${hi ? 'border-current/25' : 'border-ink/20 dark:border-night-line'}`}>
                {planLines(c, p, ctx.locale, plans[idx - 1]).map((line) => (
                  <li key={line} className="flex items-start gap-3 py-1.5">
                    <Icon icon={Check} className={`mt-0.5 size-4 shrink-0 ${hi ? 'text-stamp' : 'text-stamp-ink dark:text-ember'}`} />
                    <span>{t(line)}</span>
                  </li>
                ))}
              </ul>
              <a
                href={signupUrl(ctx.locale, { plan: p.code })}
                data-cta="trial"
                className={`mt-auto inline-flex min-h-13 items-center justify-center rounded-full px-5 font-semibold transition-colors ${hi ? 'bg-white text-ink hover:bg-stamp dark:bg-stamp-ink dark:text-white dark:hover:bg-ink' : 'bg-stamp-ink text-white hover:bg-ink dark:bg-chalk dark:text-night dark:hover:bg-ember'}`}
              >
                {t(c.pricing.trial, { days: p.trialDays })}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Quotes from businesses, only once real, permitted quotes exist (an empty list renders nothing). */
export function Proof({ proof }: { proof: Content['home']['proof'] }) {
  if (proof.items.length === 0) return null;
  return (
    <section aria-labelledby="proof" className="py-20 sm:py-24">
      <Container>
        <h2 id="proof" className={`${DISPLAY} mb-12 text-[clamp(2.1rem,4.5vw,3.5rem)] leading-[1.02] rtl:leading-[1.4]`}>
          {proof.title}
        </h2>
        <ul className="grid gap-5 md:grid-cols-3">
          {proof.items.map((q) => (
            <li key={q.name} className="reveal">
              <figure className="flex h-full flex-col gap-6 rounded-[1.5rem] bg-card p-7 ring-1 ring-ink/10 dark:bg-night-2 dark:ring-night-line">
                <blockquote className="text-lg">{q.quote}</blockquote>
                <figcaption className={`mt-auto text-sm ${MUTED}`}>
                  <span className="font-semibold text-ink dark:text-chalk">{q.name}</span> · {q.business}
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
