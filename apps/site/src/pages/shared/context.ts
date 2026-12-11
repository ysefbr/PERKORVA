import { formatMillimes } from '@lp/contracts/money';
import { SITE } from '../../env.js';
import { CONTENT, fill } from '../../content/index.js';
import type { Content, Locale } from '../../content/schema.js';
import type { Plan, Snapshot } from '../../snapshot/types.js';

export interface PageContext {
  locale: Locale;
  /** Path after the locale, without slashes ("" for home, "pricing", "businesses/x"). */
  path: string;
  snapshot: Snapshot;
  assets: { css: string; js: string; fonts?: { latin: string; arabic: string } };
}

export const slugOf = (code: string) => code.replace(/_/g, '-');
export const href = (l: Locale, path: string) => `/${l}/${path ? `${path}/` : ''}`;
export const abs = (l: Locale, path: string) => `${SITE.url}${href(l, path)}`;
export const DIR: Record<Locale, 'rtl' | 'ltr'> = { fr: 'ltr', ar: 'rtl', en: 'ltr' };

export function signupUrl(l: Locale, hints: { plan?: string; category?: string } = {}): string {
  const q = new URLSearchParams({ lang: l, ...(hints.plan ? { plan: hints.plan } : {}), ...(hints.category ? { category: hints.category } : {}) });
  return `${SITE.appUrl}/register?${q.toString()}`;
}

export function useC(l: Locale) {
  const c = CONTENT[l];
  const t = (s: string, vars: Record<string, string | number> = {}) => fill(s, { PRODUCT: SITE.product, ...vars });
  return { c, t };
}

/** Plans that are shown: entitlement lines in plain words; wallets only when enabled in production. */
export function planLines(c: Content, p: Plan): string[] {
  const t = (s: string, v: Record<string, string>) => fill(s, v);
  const e = p.entitlements;
  const lines: string[] = [];
  for (const key of ['customers_limit', 'seats_limit', 'branches_limit', 'services_limit'] as const) {
    if (e[key] === undefined) continue;
    lines.push(t(c.pricing.entitlements[key], { value: e[key] === null ? c.pricing.unlimited : String(e[key]) }));
  }
  if (Array.isArray(e.earning_models)) {
    const names = (e.earning_models as string[]).map((m) => c.pricing.earningModels[m as keyof Content['pricing']['earningModels']] ?? m);
    lines.push(t(c.pricing.entitlements.earning_models, { models: names.join(', ') }));
  }
  const flags = ['custom_branding', 'analytics_advanced', 'notifications', 'export', ...(SITE.wallets ? (['apple_wallet', 'google_wallet'] as const) : [])] as const;
  for (const key of flags) if (e[key] === true) lines.push(c.pricing.entitlements[key]);
  return lines;
}

export const price = (amountMinor: number, l: Locale, currency: string) => formatMillimes(amountMinor, l, currency);
