import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatMillimes } from '@lp/contracts/money';
import { describe, expect, it } from 'vitest';
import { CATEGORY_COPY } from '../src/content/categories.js';
import { CONTENT } from '../src/content/index.js';
import { LOCALES } from '../src/content/schema.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { planLines, price, signupUrl } from '../src/pages/site.js';
import { PlanCards, Proof } from '../src/pages/shared/sections.js';
import { whatsappUrl } from '../src/pages/shared/context.js';
import type { Plan } from '../src/snapshot/types.js';
import { fillCount, nextLine } from '../src/client/mock-copy.js';
import { previewName } from '../src/pages/home/types.js';

/** P15.9 unit tests: content schema, wording rules (P15.5), price formatting, plan lines, sign-up links. */
function strings(obj: unknown, path = ''): [string, string][] {
  if (typeof obj === 'string') return [[path, obj]];
  if (obj && typeof obj === 'object') return Object.entries(obj).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}
const shape = (obj: unknown): unknown => (typeof obj === 'string' ? 's' : Array.isArray(obj) ? obj.map(shape) : obj && typeof obj === 'object' ? Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, shape(v)])) : obj);

// Same lists as the card and dashboard check (§11.17, §21.1), plus the P15.5 scope list (§1.5 deferred features).
const THRESHOLD_ONLY = [/\bbalance\b/i, /\bsolde\b/i, /رصيد/, /\bcatalog(ue)?\b/i, /كتالوج/, /spend your points/i, /dépensez vos points/i, /اصرف نقاط/];
const INDUSTRY = [/\bbarber/i, /\bhaircut/i, /\bcoiffure\b/i, /\bcar ?wash\b/i, /\blavage\b/i, /\bspa\b/i, /\bmassage\b/i, /\bmanucure\b/i, /\bfitness\b/i, /\bgym\b/i, /حلاق/, /غسيل/];
const DEFERRED = [/\binventor/i, /\bstock\b/i, /\bvehicle/i, /véhicule/i, /\bprepaid/i, /prépayé/i, /points wallet/i, /portefeuille de points/i, /\bcampaign/i, /\bcampagne/i, /native app/i, /application native/i, /\bSMS\b/];
const INTERNAL = [/\btenant\b/i, /earning model/i, /\bledger\b/i];

describe('site content', () => {
  it('every locale fills the same schema, with no empty string', () => {
    const fr = shape(CONTENT.fr);
    for (const l of LOCALES) {
      expect(shape(CONTENT[l]), l).toEqual(fr);
      expect(strings(CONTENT[l]).filter(([, s]) => !s.trim())).toEqual([]);
    }
  });

  it('wording rules: threshold rewards only, no industry terms, no deferred feature, no internal terms', () => {
    const all = LOCALES.flatMap((l) => strings(CONTENT[l], l));
    const hits = (ps: RegExp[]) => all.filter(([, s]) => ps.some((p) => p.test(s))).map(([k, s]) => `${k}: ${s}`);
    expect(hits(THRESHOLD_ONLY)).toEqual([]);
    expect(hits(INDUSTRY)).toEqual([]);
    expect(hits(DEFERRED)).toEqual([]);
    expect(hits(INTERNAL)).toEqual([]);
  });

  it('per-category copy: every locale covers the same categories; industry terms allowed, the other wording rules apply', () => {
    const codes = (l: (typeof LOCALES)[number]) => Object.keys(CATEGORY_COPY[l]).sort();
    for (const l of LOCALES) expect(codes(l), l).toEqual(codes('fr'));
    // Every category of the committed fixture has copy (a category added later falls back to the generic text).
    const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'scripts', 'fixture-snapshot.json'), 'utf8')) as { categories: { fr: { code: string }[] } };
    expect(fixture.categories.fr.map((c) => c.code).filter((c) => !CATEGORY_COPY.fr[c])).toEqual([]);
    const all = LOCALES.flatMap((l) => strings(CATEGORY_COPY[l], `categories.${l}`));
    const hits = (ps: RegExp[]) => all.filter(([, s]) => ps.some((p) => p.test(s))).map(([k, s]) => `${k}: ${s}`);
    expect(hits(THRESHOLD_ONLY)).toEqual([]);
    expect(hits(DEFERRED)).toEqual([]);
    expect(hits(INTERNAL)).toEqual([]);
  });

  it('meta descriptions are long enough to sell the page (SEO), and short enough not to be cut', () => {
    const descriptions = LOCALES.flatMap((l) => [
      ...['home', 'features', 'how', 'pricing', 'customers', 'contact'].map((k) => [`${l}.${k}`, (CONTENT[l] as unknown as Record<string, { description: string }>)[k]!.description] as const),
      ...Object.entries(CATEGORY_COPY[l]).map(([code, c]) => [`${l}.category.${code}`, c.description] as const),
    ]);
    const bad = descriptions.filter(([, d]) => d.replace('{PRODUCT}', 'PERKORVA').length < 70 || d.replace('{PRODUCT}', 'PERKORVA').length > 165);
    expect(bad).toEqual([]);
  });

  it('the scope sentence says what the product is not (P15.3 Home, §29)', () => {
    expect(CONTENT.en.home.heroText).toContain('Keep your booking and payment tools');
    for (const l of LOCALES) expect(CONTENT[l].legal.declaredAmounts.length).toBeGreaterThan(20);
  });
});

describe('Home content', () => {
  it('WhatsApp links keep digits only', () => {
    expect(whatsappUrl('+216 20-123 456')).toBe('https://wa.me/21620123456');
  });

  it('the quotes section renders nothing until real quotes exist', () => {
    for (const l of LOCALES) expect(CONTENT[l].home.proof.items).toEqual([]);
    expect(Proof({ proof: CONTENT.en.home.proof })).toBeNull();
  });

  it('the switch section pairs one "before" line with each benefit', () => {
    for (const l of LOCALES) expect(CONTENT[l].home.before.length, l).toBe(CONTENT[l].home.benefits.length);
  });

  it('the business-types preview names the sample business of the hovered type, or the generic one', () => {
    expect(previewName('barbershop', 'en', 'Maison Nour')).toBe('Nour Barbers');
    expect(previewName('no-such-type', 'en', 'Maison Nour')).toBe('Maison Nour');
  });
});

describe('card counters', () => {
  it('the next line agrees with the remaining visits in every locale', () => {
    expect(nextLine(CONTENT.en.home.mock.next, 'en', 1)).toBe('1 more visit to: a free service');
    expect(nextLine(CONTENT.en.home.mock.next, 'en', 5)).toBe('5 more visits to: a free service');
    expect(nextLine(CONTENT.fr.home.mock.next, 'fr', 1)).toBe('Encore 1 passage pour : une prestation offerte');
    expect(nextLine(CONTENT.fr.home.mock.next, 'fr', 3)).toBe('Encore 3 passages pour : une prestation offerte');
    expect(nextLine(CONTENT.ar.home.mock.next, 'ar', 1)).toBe('زيارة واحدة أخرى للحصول على: خدمة مجانية');
    expect(nextLine(CONTENT.ar.home.mock.next, 'ar', 2)).toBe('زيارتان أخريان للحصول على: خدمة مجانية');
    expect(nextLine(CONTENT.ar.home.mock.next, 'ar', 5)).toBe('5 زيارات أخرى للحصول على: خدمة مجانية');
    for (const l of LOCALES)
      for (let r = 1; r <= 8; r++) {
        const s = nextLine(CONTENT[l].home.mock.next, l, r);
        expect(s).not.toContain('{n}');
        if (r >= 3) expect(s).toContain(String(r));
      }
  });

  it('falls back to the "other" form for a plural category the copy lacks', () => {
    expect(nextLine({ one: 'a', two: 'b', few: 'c', other: '{n} x' }, 'ar', 11)).toBe('11 x');
  });

  it('the progress label is filled from the stamp count', () => {
    expect(fillCount(CONTENT.en.home.mock.progress, 7)).toBe('7 of 8 visits');
    expect(fillCount(CONTENT.ar.home.mock.progress, 4)).toBe('4 من 8 زيارات');
  });
});

describe('prices and plans', () => {
  it('formats TND with 3 decimals exactly like the dashboard', () => {
    for (const l of LOCALES) expect(price(29000, l, 'TND')).toBe(formatMillimes(29000, l, 'TND'));
    expect(price(29000, 'fr', 'TND')).toMatch(/^29[,.]000 TND$/);
  });

  it('describes entitlements in plain words and hides wallets unless enabled', () => {
    const plan: Plan = {
      code: 'pro',
      name: 'Pro',
      description: null,
      trialDays: 14,
      prices: { month: { amountMinor: 59000, currency: 'TND' }, year: null },
      entitlements: { customers_limit: 2000, seats_limit: null, earning_models: ['per_visit', 'per_amount'], apple_wallet: true, export: true, analytics_advanced: false },
    };
    const lines = planLines(CONTENT.en, plan, 'en');
    expect(lines).toEqual(['Customers: 2000', 'Users: unlimited', 'Rewards per visit or per amount', 'Customer export']);
  });

  const fixturePlans = () => (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'scripts', 'fixture-snapshot.json'), 'utf8')) as { plans: Plan[] }).plans;

  it('a higher plan lists its limits, then "Everything in" the previous plan, then only what it adds', () => {
    const [starter, pro, business] = fixturePlans() as [Plan, Plan, Plan];
    expect(planLines(CONTENT.en, pro, 'en', starter)).toEqual([
      'Customers: 2000', 'Users: 6', 'Locations: 2', 'Services: 100', 'Everything in Starter',
      'Rewards per visit, per service, or per amount', 'Card in your colours', 'Advanced statistics', 'Emails to your customers',
    ]);
    expect(planLines(CONTENT.en, business, 'en', pro)).toEqual(['Customers: unlimited', 'Users: 15', 'Locations: 5', 'Services: 300', 'Everything in Pro']);
    expect(planLines(CONTENT.en, starter, 'en').some((l) => l.startsWith('Everything in'))).toBe(false);
  });

  it('no "Everything in" line when the previous plan shares no feature', () => {
    const [starter, pro] = fixturePlans() as [Plan, Plan];
    const bare: Plan = { ...pro, entitlements: { customers_limit: 10, custom_branding: true } };
    expect(planLines(CONTENT.en, bare, 'en', starter).some((l) => l.startsWith('Everything in'))).toBe(false);
  });

  it('Recommended only with three or more plans', () => {
    const plans = fixturePlans();
    const ctx = { locale: 'en' as const, path: '', snapshot: { plans, categories: { fr: [], ar: [], en: [] } } as never, assets: { css: '', js: '' } };
    const three = renderToStaticMarkup(createElement(PlanCards, { ctx, plans }));
    expect(three).toContain('data-featured=""');
    expect(three).toContain('Recommended');
    const two = renderToStaticMarkup(createElement(PlanCards, { ctx, plans: plans.slice(0, 2) }));
    expect(two).not.toContain('data-featured');
    expect(two).not.toContain('Recommended');
  });

  it('every sign-up link carries the language and, when given, the plan and category hints', () => {
    const u = new URL(signupUrl('ar', { plan: 'pro', category: 'some_category' }));
    expect(u.pathname).toBe('/register');
    expect(Object.fromEntries(u.searchParams)).toEqual({ lang: 'ar', plan: 'pro', category: 'some_category' });
  });
});
