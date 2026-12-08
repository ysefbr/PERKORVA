import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

export const inputClass =
  'block w-full min-h-12 rounded-xl border border-charcoal/15 bg-white px-3 text-base text-charcoal ' +
  'focus-visible:outline-2 focus-visible:outline-brand-500 aria-[invalid=true]:border-danger-600 ' +
  'disabled:bg-neutral-100 dark:border-white/12 dark:bg-[#14161b] dark:text-[#f4f4f5] dark:disabled:bg-white/5';

/** Label + control + hint/error, wired for screen readers (plan §21.1). */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-neutral-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ invalid, className = '', id, ...props }, ref) {
  return (
    <input
      ref={ref}
      id={id}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={id ? (invalid ? `${id}-error` : `${id}-hint`) : undefined}
      className={`${inputClass} ${className}`}
      {...props}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className = '', ...props }, ref) {
  return <select ref={ref} className={`${inputClass} ${className}`} {...props} />;
});

export function Checkbox({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="inline-flex min-h-12 items-center gap-3">
      <input type="checkbox" className="size-5 accent-brand-600" {...props} />
      <span>{label}</span>
    </label>
  );
}

type Tone = 'info' | 'success' | 'warning' | 'danger';
const TONES: Record<Tone, string> = {
  info: 'border-info-600 bg-info-600/10',
  success: 'border-success-600 bg-success-600/10',
  warning: 'border-warning-600 bg-warning-600/10',
  danger: 'border-danger-600 bg-danger-600/10',
};

export function Alert({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-lg border-s-4 p-4 ${TONES[tone]}`}>
      {children}
    </div>
  );
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`rounded-2xl border border-charcoal/10 bg-white p-4 shadow-xs sm:p-6 dark:border-white/[0.08] dark:bg-charcoal-soft ${className}`}>
      {children}
    </section>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-3 p-6 text-neutral-500">
      <span className="size-5 animate-spin rounded-full border-2 border-current border-e-transparent" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** Loading placeholder shaped like the final content (plan §21.4: skeletons, spinners only in buttons). */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-neutral-200 dark:bg-neutral-700 ${className}`} />;
}
