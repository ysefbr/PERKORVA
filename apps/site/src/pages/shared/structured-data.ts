import { SITE } from '../../env.js';
import { CONTENT } from '../../content/index.js';
import type { Locale } from '../../content/schema.js';
import { abs, useC, type PageContext } from './context.js';

export const faqLd = (faq: { q: string; a: string }[], t: (s: string) => string) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: t(f.q), acceptedAnswer: { '@type': 'Answer', text: t(f.a) } })),
});

// Structured data (P15.6). The logo is a square PNG (Google ignores SVG logos), generated with the share
// images. The contact point appears only once a real address is configured.
const ORG_ID = () => `${SITE.url}/#organization`;
export function orgLd(l: Locale) {
  const email = SITE.contactEmail.endsWith('.invalid') ? null : SITE.contactEmail;
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID(),
    name: SITE.product,
    url: SITE.url,
    logo: { '@type': 'ImageObject', url: `${SITE.url}/logo.png`, width: 512, height: 512 },
    description: CONTENT[l].meta.tagline,
    ...(email ? { email, contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email, availableLanguage: ['fr', 'ar', 'en'] } } : {}),
  };
}
export const websiteLd = (l: Locale) => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE.url}/#website`,
  name: SITE.product,
  url: abs(l, ''),
  inLanguage: l,
  publisher: { '@id': ORG_ID() },
});
export function appLd(ctx: PageContext) {
  const { c, t } = useC(ctx.locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE.product,
    description: t(c.home.description),
    url: abs(ctx.locale, ''),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    publisher: { '@id': ORG_ID() },
    offers: ctx.snapshot.plans
      .filter((p) => p.prices.month)
      .map((p) => ({
        '@type': 'Offer',
        name: p.name,
        url: abs(ctx.locale, 'pricing'),
        price: (p.prices.month!.amountMinor / 1000).toFixed(3),
        priceCurrency: p.prices.month!.currency,
        priceSpecification: { '@type': 'UnitPriceSpecification', price: (p.prices.month!.amountMinor / 1000).toFixed(3), priceCurrency: p.prices.month!.currency, unitCode: 'MON', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' } },
      })),
  };
}
/** Home › … › current page. `trail` is [name, path] after Home. */
export function breadcrumbLd(ctx: PageContext, trail: [string, string][]) {
  const { c } = useC(ctx.locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [[c.nav.home, ''] as [string, string], ...trail].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(ctx.locale, path) })),
  };
}
