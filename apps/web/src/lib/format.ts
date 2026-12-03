// Money helpers only: the subpath keeps the zod schemas of the contracts index out of the shared chunk.
import { formatMillimes, parseMillimes } from '@lp/contracts/money';
import type { TFunction } from 'i18next';
import type { PriceType } from './types.js';

/** "25,000 TND", "from 40,000 TND", "on quote", "free" (B-14). Amounts are integer millimes. */
export function priceLabel(t: TFunction, locale: string, s: { priceType: PriceType; priceMinor: number | null; currency?: string }): string {
  if (s.priceType === 'free') return t('services.price.free');
  if (s.priceType === 'variable' || s.priceMinor === null) return t('services.price.variable');
  const amount = formatMillimes(s.priceMinor, locale, s.currency ?? 'TND');
  return s.priceType === 'from' ? t('services.price.fromAmount', { amount }) : amount;
}

/** Millimes → the editable decimal string ("25.000"). */
export const millimesToInput = (m: number | null | undefined) => (m === null || m === undefined ? '' : (m / 1000).toFixed(3));

/** Editable decimal (comma or dot) → millimes, or null for an empty field; undefined when invalid. */
export function inputToMillimes(v: string): number | null | undefined {
  const s = v.trim().replace(',', '.');
  if (s === '') return null;
  const r = parseMillimes(s);
  return r.ok ? r.value : undefined;
}

export const formatDate = (iso: string | null | undefined, locale: string) => (iso ? new Date(iso).toLocaleDateString(locale) : '—');
export const formatDateTime = (iso: string | null | undefined, locale: string) =>
  iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export const needsPrice = (p: PriceType) => p === 'fixed' || p === 'from';

/** Price and duration checks for the service forms; they mirror the API schema, which stays authoritative. */
export function checkPriceAndDuration(priceType: PriceType, price: string, duration: string) {
  const errors: { price?: 'required' | 'invalid'; duration?: 'invalid' } = {};
  const priceMinor = needsPrice(priceType) ? inputToMillimes(price) : null;
  if (needsPrice(priceType) && priceMinor === null) errors.price = 'required';
  else if (priceMinor === undefined) errors.price = 'invalid';
  const d = duration.trim();
  const durationMinutes = d === '' ? null : /^\d+$/.test(d) && Number(d) >= 1 && Number(d) <= 1440 ? Number(d) : undefined;
  if (durationMinutes === undefined) errors.duration = 'invalid';
  return { errors, priceMinor: priceMinor ?? null, durationMinutes: durationMinutes ?? null };
}
