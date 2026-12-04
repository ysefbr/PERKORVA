/**
 * Build-time settings (plan §P15.2 "Env vars"). Read by the pre-render script in Node; only public values
 * end up in pages. Placeholders keep local builds working until DEC-02 (domain) and DEC-24 (name).
 */
const e = process.env;
export const SITE = {
  /** Canonical origin of the site (https://DOMAIN). */
  url: (e.SITE_URL ?? 'https://example.invalid').replace(/\/$/, ''),
  /** Staff app, for "Start free trial" (https://app.DOMAIN). */
  appUrl: (e.VITE_APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  /** Public API origin, for the contact form. */
  apiUrl: (e.VITE_API_URL ?? '').replace(/\/$/, ''),
  turnstileSiteKey: e.VITE_TURNSTILE_SITE_KEY ?? '1x00000000000000000000AA',
  env: e.VITE_APP_ENV ?? 'development',
  sentryDsn: e.VITE_SENTRY_DSN ?? '',
  product: e.PRODUCT_NAME ?? '{PRODUCT}',
  /** Wallet features are mentioned only when enabled in production (P15.5, P11 flags). */
  wallets: e.SITE_WALLETS === 'on',
  contactEmail: e.SITE_CONTACT_EMAIL ?? 'contact@example.invalid',
  /** WhatsApp number in international format without "+" (DEC-39). */
  whatsapp: e.SITE_WHATSAPP ?? '',
} as const;

/** Only production is indexed; staging and previews send noindex (P15.6). */
export const INDEXABLE = SITE.env === 'production';
