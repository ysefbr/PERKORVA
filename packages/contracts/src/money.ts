/**
 * Money helpers (plan §11.16, §15.2). All amounts are integers of minor units.
 * TND has 3 decimals: 1 TND = 1000 millimes. No floating-point arithmetic is used for money:
 * parsing is string-based and formatting composes integer parts.
 */

export const TND_EXPONENT = 3;

/** Largest accepted amount: 999,999,999.999 TND — far above any realistic visit amount. */
export const MAX_MILLIMES = 999_999_999_999;

const DECIMAL_STRING = /^(\d{1,9})(?:\.(\d{1,3}))?$/;

export type ParseMillimesResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'format' | 'negative' | 'not_integer' | 'too_large' };

/**
 * Accepts either a decimal string in TND ("145.500", "145.5", "145") or a non-negative safe
 * integer that is already in millimes. Rejects signs, exponents, separators, whitespace and
 * more than 3 decimals (e.g. "145.5001").
 */
export function parseMillimes(input: string | number): ParseMillimesResult {
  if (typeof input === 'number') {
    if (!Number.isSafeInteger(input)) return { ok: false, reason: 'not_integer' };
    if (input < 0) return { ok: false, reason: 'negative' };
    if (input > MAX_MILLIMES) return { ok: false, reason: 'too_large' };
    return { ok: true, value: input };
  }
  if (input.startsWith('-')) return { ok: false, reason: 'negative' };
  const m = DECIMAL_STRING.exec(input);
  if (!m) return { ok: false, reason: 'format' };
  const whole = m[1] ?? '0';
  const frac = (m[2] ?? '').padEnd(TND_EXPONENT, '0');
  const value = Number(whole) * 1000 + Number(frac);
  if (value > MAX_MILLIMES) return { ok: false, reason: 'too_large' };
  return { ok: true, value };
}

/**
 * Formats millimes for display without converting to a float, e.g. 145500 → "145,500 TND" (fr)
 * or "145.500 TND" (en). Grouping and the decimal separator come from Intl for the locale.
 */
export function formatMillimes(millimes: number, locale: string, currency = 'TND'): string {
  if (!Number.isSafeInteger(millimes)) throw new RangeError('millimes must be a safe integer');
  const negative = millimes < 0;
  const digits = Math.abs(millimes).toString().padStart(TND_EXPONENT + 1, '0');
  const wholePart = BigInt(digits.slice(0, -TND_EXPONENT));
  const fracPart = digits.slice(-TND_EXPONENT);
  const nf = new Intl.NumberFormat(locale, { useGrouping: true });
  const decimalSep =
    new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).formatToParts(1.5).find((p) => p.type === 'decimal')
      ?.value ?? '.';
  return `${negative ? '-' : ''}${nf.format(wholePart)}${decimalSep}${fracPart} ${currency}`;
}

/** API money shape (plan §19.1): integer minor units + ISO currency. */
export interface Money {
  amountMinor: number;
  currency: string;
}

/** bigint columns arrive from pg as strings; amounts stay far below 2^53 (MAX_MILLIMES). */
export function money(minor: string | number | null | undefined, currency = 'TND'): Money | null {
  if (minor === null || minor === undefined) return null;
  const amountMinor = typeof minor === 'number' ? minor : Number(minor);
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError('money: amount is not a safe integer');
  return { amountMinor, currency };
}
