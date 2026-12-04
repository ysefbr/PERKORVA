import { z } from 'zod';

/**
 * Page copy of the public website (plan §P15.2 "content/", §P15.5). Every locale fills the same typed
 * shape; the build refuses empty strings. `{PRODUCT}` is filled from the build's `PRODUCT_NAME` (PERKORVA, DEC-24); the copy is
 * a draft until EXT-15 delivers it and EXT-13 reviews the Arabic. No internal terms ("tenant", "earning
 * model", "ledger") and no deferred feature (§1.5): the forbidden-terms test enforces the wording rules.
 */
const text = z.string().trim().min(1);
const item = z.strictObject({ title: text, text });
const qa = z.strictObject({ q: text, a: text });

export const Content = z.strictObject({
  meta: z.strictObject({ siteName: text, tagline: text, draftNotice: text }),
  nav: z.strictObject({
    home: text,
    features: text,
    howItWorks: text,
    businesses: text,
    pricing: text,
    customers: text,
    contact: text,
    startTrial: text,
    signIn: text,
    menu: text,
    language: text,
    skip: text,
  }),
  footer: z.strictObject({ legal: text, terms: text, privacy: text, dpa: text, imprint: text, notPos: text, rights: text }),
  home: z.strictObject({
    title: text,
    description: text,
    heroBadge: text,
    heroTitle: text,
    heroText: text,
    heroSecondary: text,
    trust: z.array(text).length(3),
    mock: z.strictObject({ business: text, hello: text, progress: text, next: text, reward: text, member: text, confirmed: text }),
    benefits: z.array(item).length(3),
    stepsTitle: text,
    steps: z.array(item).length(3),
    modelsTitle: text,
    models: z.strictObject({ per_visit: item, per_service: item, per_amount: item }),
    cardTitle: text,
    cardText: text,
    cardPoints: z.array(text).length(3),
    categoriesTitle: text,
    pricingTitle: text,
    pricingText: text,
    pricingCta: text,
    faqTitle: text,
    faq: z.array(qa).min(3),
    finalTitle: text,
    finalText: text,
  }),
  features: z.strictObject({ title: text, description: text, heading: text, items: z.array(item).min(6), walletItem: item }),
  how: z.strictObject({ title: text, description: text, heading: text, intro: text, steps: z.array(item).min(4), keepTitle: text, keepText: text }),
  business: z.strictObject({
    title: text,
    description: text,
    heading: text,
    intro: text,
    exampleTitle: text,
    exampleText: text,
    stepsTitle: text,
    cta: text,
    others: text,
  }),
  pricing: z.strictObject({
    title: text,
    description: text,
    heading: text,
    intro: text,
    monthly: text,
    yearly: text,
    perMonth: text,
    perYear: text,
    trial: text,
    vatNote: text,
    unlimited: text,
    entitlements: z.strictObject({
      customers_limit: text,
      seats_limit: text,
      branches_limit: text,
      services_limit: text,
      earning_models: text,
      custom_branding: text,
      analytics_advanced: text,
      notifications: text,
      export: text,
      apple_wallet: text,
      google_wallet: text,
    }),
    earningModels: z.strictObject({ per_visit: text, per_service: text, per_amount: text }),
    faqTitle: text,
    faq: z.array(qa).min(3),
  }),
  customers: z.strictObject({ title: text, description: text, heading: text, sections: z.array(item).min(4) }),
  contact: z.strictObject({
    title: text,
    description: text,
    heading: text,
    intro: text,
    fields: z.strictObject({ name: text, businessName: text, category: text, categoryNone: text, phone: text, email: text, message: text, locale: text }),
    submit: text,
    sending: text,
    sent: text,
    failed: text,
    invalid: text,
    directTitle: text,
    emailLabel: text,
    whatsappLabel: text,
    stored: text,
  }),
  legal: z.strictObject({
    terms: text,
    privacy: text,
    dpa: text,
    imprint: text,
    description: text,
    pending: text,
    declaredAmounts: text,
  }),
  notFound: z.strictObject({ title: text, text, home: text, signup: text }),
});
export type Content = z.infer<typeof Content>;

export const LOCALES = ['fr', 'ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
