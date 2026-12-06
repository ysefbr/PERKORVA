import { useEffect, useId, type ReactNode } from 'react';

export interface MobileNavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

export type MobileLinkRenderer = (args: {
  item: MobileNavItem;
  activeClass: string;
  inactiveClass: string;
  children: ReactNode;
  onSelect?: () => void;
}) => ReactNode;

/**
 * Accessible slide-over navigation drawer for phones and tablets (< lg).
 * Framework-router agnostic so @lp/ui never couples to react-router.
 */
export function MobileDrawer({
  open,
  onClose,
  title,
  closeLabel,
  navLabel,
  items,
  renderLink,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  closeLabel: string;
  navLabel: string;
  items: MobileNavItem[];
  renderLink: MobileLinkRenderer;
  footer?: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const base = 'flex min-h-12 items-center gap-3 rounded-xl px-3.5 py-2.5 text-base font-medium transition';
  const activeClass = `${base} bg-brand-50 text-brand-700 ring-1 ring-brand-600/20 dark:bg-white/10 dark:text-accent-cyan dark:ring-accent-cyan/25`;
  const inactiveClass = `${base} text-neutral-700 hover:bg-charcoal/5 hover:text-charcoal dark:text-white/80 dark:hover:bg-white/5 dark:hover:text-white`;

  return (
    <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        className="fixed inset-0 bg-charcoal/55 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex h-dvh w-[min(85vw,20rem)] flex-col border-e border-charcoal/10 bg-white pt-[env(safe-area-inset-top)] text-charcoal shadow-2xl dark:border-white/10 dark:bg-charcoal-soft dark:text-offwhite">
        <div className="flex items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-3.5 dark:border-white/10">
          <div id={titleId} className="min-w-0 flex-1">
            {title}
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-neutral-500 transition hover:bg-charcoal/5 hover:text-charcoal dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <nav aria-label={navLabel} className="flex flex-1 flex-col gap-1 overflow-y-auto overscroll-contain p-3">
          {items.map((item) =>
            renderLink({
              item,
              activeClass,
              inactiveClass,
              onSelect: onClose,
              children: (
                <>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0" aria-hidden="true">
                    <path d={item.icon} />
                  </svg>
                  <span className="truncate">{item.label}</span>
                </>
              ),
            }),
          )}
        </nav>
        {footer ? (
          <div className="border-t border-charcoal/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-white/10">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Sticky bottom thumb-zone navigation bar for mobile screens (< lg).
 * Displays up to 4 quick destinations plus a drawer menu trigger.
 */
export function MobileBottomNav({
  items,
  renderLink,
  onMenuOpen,
  menuLabel,
  navLabel,
}: {
  items: MobileNavItem[];
  renderLink: MobileLinkRenderer;
  onMenuOpen: () => void;
  menuLabel: string;
  navLabel: string;
}) {
  const quick = items.slice(0, 4);
  const base = 'flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] font-medium transition';
  const activeClass = `${base} text-brand-700 dark:text-accent-cyan`;
  const inactiveClass = `${base} text-neutral-600 hover:text-charcoal dark:text-neutral-400 dark:hover:text-white`;

  return (
    <nav
      aria-label={navLabel}
      className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-charcoal/10 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-white/10 dark:bg-charcoal-soft/95"
    >
      {quick.map((item) =>
        renderLink({
          item,
          activeClass,
          inactiveClass,
          children: (
            <>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0" aria-hidden="true">
                <path d={item.icon} />
              </svg>
              <span className="max-w-full truncate">{item.label}</span>
            </>
          ),
        }),
      )}
      <button
        type="button"
        onClick={onMenuOpen}
        className={`${inactiveClass} cursor-pointer`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="size-5 shrink-0" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        <span className="max-w-full truncate">{menuLabel}</span>
      </button>
    </nav>
  );
}

/** Prevents wide data tables from breaking the mobile viewport width. */
export function TableWrap({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`w-full overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch] ${className}`}>{children}</div>;
}
