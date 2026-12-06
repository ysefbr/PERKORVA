import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * Modal dialog on the native <dialog> element: focus trap, Escape and the top layer come from the
 * browser (plan §21.1). Rendered only while open; Escape calls onClose.
 */
export function Dialog({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-charcoal/10 bg-white p-0 text-charcoal shadow-xl backdrop:bg-charcoal/60 dark:border-white/10 dark:bg-charcoal-soft dark:text-offwhite"
    >
      <div className="flex flex-col gap-4 p-5">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

/** Small status pill. */
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'warning' | 'danger' | 'success' }) {
  const tones = {
    neutral: 'bg-charcoal/5 text-charcoal dark:bg-white/10 dark:text-offwhite',
    brand: 'bg-brand-50 text-brand-700 dark:bg-accent-cyan/15 dark:text-accent-cyan',
    warning: 'bg-warning-600/15 text-warning-600',
    danger: 'bg-danger-600/15 text-danger-600',
    success: 'bg-success-600/15 text-success-600',
  } as const;
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

/** Accessible tab bar (buttons with aria-selected); the caller renders the active panel. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-charcoal/10 dark:border-white/10">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`min-h-12 whitespace-nowrap px-3.5 text-sm transition ${value === t.id ? 'border-b-2 border-brand-600 font-semibold text-brand-700 dark:border-accent-cyan dark:text-accent-cyan' : 'text-neutral-600 hover:text-charcoal dark:text-neutral-400 dark:hover:text-white'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
