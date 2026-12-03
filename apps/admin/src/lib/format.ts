import { formatMillimes, parseMillimes } from '@lp/contracts/money';

export const tnd = (minor: number | null | undefined, locale: string, currency = 'TND') => (minor === null || minor === undefined ? '—' : formatMillimes(minor, locale, currency));
export const date = (iso: string | null | undefined, locale: string) => (iso ? new Date(iso).toLocaleDateString(locale) : '—');
export const dateTime = (iso: string | null | undefined, locale: string) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/** "59.000" or "59,000" → millimes; '' → null; invalid → undefined. */
export function toMillimes(v: string): number | null | undefined {
  const s = v.trim().replace(',', '.');
  if (s === '') return null;
  const r = parseMillimes(s);
  return r.ok ? r.value : undefined;
}
export const fromMillimes = (m: number | null | undefined) => (m === null || m === undefined ? '' : (m / 1000).toFixed(3));

/** datetime-local value (local time) → ISO string with offset. */
export const localToIso = (v: string) => new Date(v).toISOString();
export const isoToLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
