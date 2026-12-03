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

// ── Billing rounding (plan §15.2). Exact integer arithmetic with BigInt; no floating point. ──

const toBig = (n: number | bigint, what: string): bigint => {
  if (typeof n === 'bigint') return n;
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be a safe integer`);
  return BigInt(n);
};
const toSafe = (b: bigint): number => {
  const n = Number(b);
  if (!Number.isSafeInteger(n)) throw new RangeError('result is not a safe integer');
  return n;
};

/**
 * round_half_up(numerator / denominator) for a non-negative numerator and a positive denominator:
 * halves round up (2.5 → 3). The rounding mode is configuration to be confirmed [EXT-05].
 */
export function divRoundHalfUp(numerator: number | bigint, denominator: number | bigint): number {
  const n = toBig(numerator, 'numerator');
  const d = toBig(denominator, 'denominator');
  if (d <= 0n) throw new RangeError('denominator must be positive');
  if (n < 0n) throw new RangeError('numerator must be non-negative');
  return toSafe((2n * n + d) / (2n * d));
}

/**
 * Line tax (§15.2): round_half_up(quantity × unit_price_minor × tax_rate_bp / 10000), per line.
 * A credit line (negative unit price) gets the negated tax of the same positive amount, so a
 * credit and a charge of equal amounts cancel exactly.
 */
export function lineTax(quantity: number, unitPriceMinor: number, taxRateBp: number): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError('quantity must be a positive integer');
  if (!Number.isSafeInteger(taxRateBp) || taxRateBp < 0 || taxRateBp > 10_000) throw new RangeError('tax rate must be 0–10000 bp');
  const gross = BigInt(quantity) * toBig(unitPriceMinor, 'unit price');
  const abs = gross < 0n ? -gross : gross;
  const tax = divRoundHalfUp(abs * BigInt(taxRateBp), 10_000n);
  return gross < 0n ? -tax : tax;
}

/**
 * Proration (§15.2): round_half_up(price × remaining_seconds / period_seconds). Used for both the
 * credit of the old plan and the charge of the new plan of an upgrade within a period.
 */
export function prorate(priceMinor: number, remainingSeconds: number, periodSeconds: number): number {
  if (priceMinor < 0) throw new RangeError('price must be non-negative');
  if (remainingSeconds < 0 || remainingSeconds > periodSeconds) throw new RangeError('remaining must be within the period');
  return divRoundHalfUp(toBig(priceMinor, 'price') * toBig(remainingSeconds, 'remaining'), toBig(periodSeconds, 'period'));
}
