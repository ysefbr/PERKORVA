import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LOCALES, type Locale } from './i18n.js';

type Variant = 'primary' | 'secondary' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700',
  secondary: 'bg-transparent text-current ring-1 ring-current/20 hover:bg-current/5',
  danger: 'bg-danger-600 text-white hover:opacity-90',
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
      className={`min-h-12 rounded-lg px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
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
      <span>{label ?? t('common.language')}</span>
      <select
        className="min-h-12 rounded-lg border border-current/20 bg-transparent px-2"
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
