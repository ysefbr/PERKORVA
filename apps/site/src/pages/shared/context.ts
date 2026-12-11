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

function limitLines(c: Content, p: Plan): string[] {
  const e = p.entitlements;
  const lines: string[] = [];
  for (const key of ['customers_limit', 'seats_limit', 'branches_limit', 'services_limit'] as const) {
    if (e[key] === undefined) continue;
    lines.push(fill(c.pricing.entitlements[key], { value: e[key] === null ? c.pricing.unlimited : String(e[key]) }));
  }
  return lines;
}

function featureLines(c: Content, p: Plan, locale: Locale): string[] {
  const e = p.entitlements;
  const lines: string[] = [];
  if (Array.isArray(e.earning_models)) {
    const names = (e.earning_models as string[]).map((m) => c.pricing.earningModels[m as keyof Content['pricing']['earningModels']] ?? m);
    lines.push(fill(c.pricing.entitlements.earning_models, { models: new Intl.ListFormat(locale, { type: 'disjunction' }).format(names) }));
  }
  const flags = ['custom_branding', 'analytics_advanced', 'notifications', 'export', ...(SITE.wallets ? (['apple_wallet', 'google_wallet'] as const) : [])] as const;
  for (const key of flags) if (e[key] === true) lines.push(c.pricing.entitlements[key]);
  return lines;
}

/**
 * Plans that are shown: limit lines first (always), then feature lines in plain words; wallets only when
 * enabled in production. With `previous` (the plan before it in the list), features it already has fold
 * into one "Everything in {previous}" line, followed by only what this plan adds.
 */
export function planLines(c: Content, p: Plan, locale: Locale, previous?: Plan): string[] {
  const features = featureLines(c, p, locale);
  if (!previous) return [...limitLines(c, p), ...features];
  const before = new Set(featureLines(c, previous, locale));
  const shared = features.some((l) => before.has(l));
  if (!shared) return [...limitLines(c, p), ...features];
  return [...limitLines(c, p), fill(c.pricing.everythingIn, { plan: previous.name }), ...features.filter((l) => !before.has(l))];
}

export const price = (amountMinor: number, l: Locale, currency: string) => formatMillimes(amountMinor, l, currency);

/** A WhatsApp chat link; the number may be written with "+", spaces or dashes. */
export const whatsappUrl = (n: string) => `https://wa.me/${n.replace(/\D/g, '')}`;
