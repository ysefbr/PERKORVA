import type { ReactNode } from 'react';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { SITE } from '../../env.js';

/** Display headings: tight Latin tracking, none on Arabic (it would break letter joining). */
export const DISPLAY = 'font-display font-bold tracking-[-0.035em] rtl:tracking-normal';
export const MUTED = 'text-muted dark:text-dim';
export const RULE = 'border-ink/15 dark:border-night-line';

export const Container = ({ children, className = '', ...rest }: { children: ReactNode; className?: string } & Record<`data-${string}`, string>) => (
  <div className={`mx-auto w-full max-w-7xl px-5 sm:px-8 ${className}`} {...rest}>
    {children}
  </div>
);

export const Icon = ({ icon: I, className = 'size-6' }: { icon: LucideIcon; className?: string }) => <I aria-hidden="true" className={className} strokeWidth={1.75} />;

/** PERKORVA geometric ribbon "P" monogram. */
export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={`shrink-0 text-ink dark:text-ember ${className}`}>
      <path
        d="M22 10h19c10.5 0 18 7.2 18 17s-7.5 17-18 17H28.5c-4.2 0-7.5 2.7-8.7 6.5L17 58H9v-9.5c0-8.6 6.7-15.5 15.5-15.5H40c5.5 0 9.5-3.4 9.5-8S45.5 17 40 17H29v11.5h-9V10z"
        fill="currentColor"
      />
      <path
        d="M20 34.5c-6.2 2.2-11 8-11 15V58h8.5c5.8 0 10.5-4.7 10.5-10.5V43h-8v4.5c0 1.4-1.1 2.5-2.5 2.5H16v-.5c0-3.5 2.2-6.6 5.5-7.8l-1.5-7.2z"
        fill="currentColor"
        opacity="0.88"
      />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap sm:gap-2.5" dir="ltr">
      <Logo className="size-7 shrink-0 text-ink sm:size-8 dark:text-ember" />
      <span className="font-display text-lg font-extrabold tracking-[-0.02em] sm:text-xl">{SITE.product}</span>
    </span>
  );
}

/** Small mono label with a stamp dot, above section titles. `night`: inside a `.night` chapter (both themes). */
export const Kicker = ({ children, className = '', night = false }: { children: ReactNode; className?: string; night?: boolean }) => (
  <p className={`flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.16em] rtl:tracking-normal ${night ? 'text-dim' : MUTED} ${className}`}>
    <span aria-hidden="true" className={`kicker-dot size-2 shrink-0 rounded-full ${night ? 'bg-ember' : 'bg-stamp-ink dark:bg-ember'}`} />
    {children}
  </p>
);

export function Cta({ href: to, children, hint, variant = 'primary', size = 'lg', className = '' }: { href: string; children: ReactNode; hint?: string; variant?: 'primary' | 'secondary' | 'stamp' | 'ember'; size?: 'md' | 'lg'; className?: string }) {
  const v = {
    primary: 'bg-ink text-paper hover:bg-stamp-ink hover:shadow-[0_12px_28px_-10px_rgb(15_23_42/0.35)] dark:bg-chalk dark:text-night dark:hover:bg-ember dark:hover:shadow-[0_12px_28px_-10px_rgb(45_212_191/0.3)]',
    stamp: 'bg-stamp-ink text-white hover:bg-ink hover:shadow-[0_12px_28px_-10px_rgb(15_118_110/0.45)] dark:bg-ember dark:text-night dark:hover:bg-chalk dark:hover:shadow-[0_12px_28px_-10px_rgb(45_212_191/0.35)]',
    ember: 'bg-ember text-night hover:bg-chalk hover:shadow-[0_12px_28px_-10px_rgb(45_212_191/0.4)]',
    secondary: 'text-ink ring-1 ring-ink/25 hover:bg-ink/5 dark:text-chalk dark:ring-chalk/30 dark:hover:bg-chalk/10',
  }[variant];
  const s = size === 'lg' ? 'min-h-12 px-5 text-sm sm:min-h-13 sm:px-7 sm:text-base' : 'min-h-11 px-5 text-sm';
  return (
    <a
      href={to}
      {...(variant !== 'secondary' ? { 'data-cta': hint ?? 'trial', 'data-magnet': '' } : {})}
      className={`group inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-all duration-300 active:scale-[0.98] md:hover:-translate-y-0.5 sm:gap-2.5 ${s} ${v} ${className}`}
    >
      {children}
      <Icon icon={ArrowRight} className="size-4 transition-transform duration-300 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
    </a>
  );
}

export function SectionHead({ id, kicker, title, text, className = '', night = false }: { id: string; kicker?: string; title: string; text?: string; className?: string; night?: boolean }) {
  return (
    <div className={`reveal mb-14 max-w-3xl ${className}`}>
      {kicker ? (
        <Kicker className="mb-5" night={night}>
          {kicker}
        </Kicker>
      ) : null}
      <h2 id={id} className={`${DISPLAY} text-[clamp(2.1rem,4.5vw,3.5rem)] leading-[1.02] rtl:leading-[1.4]`}>
        {title}
      </h2>
      {text ? <p className={`mt-5 max-w-2xl text-lg ${night ? 'text-dim' : MUTED}`}>{text}</p> : null}
    </div>
  );
}
