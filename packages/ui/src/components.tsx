import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LOCALES, type Locale } from './i18n.js';

type Variant = 'primary' | 'secondary' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white shadow-xs hover:bg-brand-700 active:scale-[0.99] dark:bg-brand-500 dark:text-[#0b1413] dark:hover:bg-accent-cyan',
  secondary: 'bg-white/70 text-current ring-1 ring-charcoal/15 hover:bg-white dark:bg-[#252932] dark:ring-white/12 dark:hover:bg-white/12',
  danger: 'bg-danger-600 text-white shadow-xs hover:opacity-90',
};

/** Touch-friendly button (≥ 48 px target, plan §21.1). */
export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`min-h-12 cursor-pointer rounded-xl px-4 font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

const LOCALE_NAMES: Record<Locale, string> = { fr: 'Français', ar: 'العربية', en: 'English' };

/** Language switcher; changing language also updates <html lang/dir> (see setupI18n). */
export function LanguageSwitcher({ label }: { label?: ReactNode }) {
  const { i18n, t } = useTranslation();
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span className="sr-only sm:not-sr-only">{label ?? t('common.language')}</span>
      <select
        className="min-h-11 rounded-xl border border-current/20 bg-white px-2.5 text-base text-charcoal sm:min-h-12 sm:text-sm dark:bg-charcoal-soft dark:text-offwhite"
        value={i18n.language}
        onChange={(e) => void i18n.changeLanguage(e.target.value)}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}

const THEME_KEY = 'perkorva.theme';

/**
 * Applies the saved theme (`perkorva.theme` in localStorage, or `?theme=light|dark` hand-off from
 * another Perkorva subdomain) on `<html data-theme>` before rendering.
 */
export function initTheme(): void {
  if (typeof document === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const param = url.searchParams.get('theme');
    if (param === 'light' || param === 'dark') {
      localStorage.setItem(THEME_KEY, param);
      document.documentElement.dataset.theme = param;
      url.searchParams.delete('theme');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      return;
    }
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.dataset.theme = saved;
    }
  } catch {
    // ignore storage / URL errors
  }
}

function readInitialDark(): boolean {
  if (typeof document === 'undefined') return false;
  const attr = document.documentElement.dataset.theme;
  if (attr === 'dark') return true;
  if (attr === 'light') return false;
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark') return true;
  } catch {
    // ignore storage errors
  }
  return false;
}

/** Light / dark mode toggle persisted in localStorage (`perkorva.theme`) and applied via `<html data-theme>`. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [dark, setDark] = useState<boolean>(readInitialDark);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') {
        document.documentElement.dataset.theme = saved;
      }
    } catch {
      // ignore
    }
  }, []);

  const toggle = () => {
    const next = !dark;
    const val = next ? 'dark' : 'light';
    setDark(next);
    document.documentElement.dataset.theme = val;
    try {
      localStorage.setItem(THEME_KEY, val);
    } catch {
      // ignore
    }
  };

  return (
    <button
      type="button"
      aria-pressed={dark}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={toggle}
      className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border border-current/20 px-2.5 text-sm font-medium transition hover:bg-current/10 sm:min-h-12 sm:min-w-12 ${className}`}
    >
      {dark ? '☀' : '☾'}
    </button>
  );
}
