import { z } from 'zod';
import { readKeyRing, type KeyRingName, type KeyRings } from '../core/crypto/key-rings.js';

/**
 * Environment validation (plan §27.3). Each process kind validates only its own subset and exits
 * on missing or malformed values. Credential separation is enforced here as well:
 *  - the tenant API and the worker must NOT hold platform (BYPASSRLS) credentials (plan §3.1, §5.9);
 *  - the platform API must NOT hold the tenant app credentials;
 *  - only the migrator holds the owner credentials.
 */
export type ProcessKind = 'api-tenant' | 'api-platform' | 'worker' | 'migrate';

const postgresUrl = z
  .string()
  .url()
  .refine((u) => u.startsWith('postgres://') || u.startsWith('postgresql://'), 'must be a postgres:// URL');

/** Exact browser origin (scheme + host + optional port, no path), used for CORS and the Origin check. */
const origin = z
  .string()
  .url()
  .refine((u) => new URL(u).origin === u, 'must be an origin like https://app.example.com (no path or trailing slash)');

/** base64-encoded secret of at least 32 bytes. */
const key32 = z
  .string()
  .refine((s) => Buffer.from(s, 'base64').length >= 32, 'must be base64 encoding at least 32 bytes');

/**
 * Payment gateway (plan §15.5, ADR 0012): `none` until DEC-12/EXT-04 pick and verify a real gateway;
 * `fake` is the development and test gateway and is refused in production.
 */
const payments = {
  PAYMENT_PROVIDER: z.enum(['none', 'fake']).default('none'),
  /** HMAC secret of the fake gateway's webhooks (development only). */
  FAKE_GATEWAY_SECRET: z.string().min(16).optional(),
};
const noFakeInProduction = (e: { APP_ENV: string; PAYMENT_PROVIDER: string }, ctx: z.RefinementCtx) => {
  if (e.APP_ENV === 'production' && e.PAYMENT_PROVIDER === 'fake') ctx.addIssue({ code: 'custom', path: ['PAYMENT_PROVIDER'], message: 'the fake gateway is not allowed in production' });
};

/**
 * Wallet passes (plan §18, ADR 0014). Optional: with no provider configured the card simply shows no
 * wallet buttons. Certificates, keys and the service account are base64 secrets from the secret
 * store, never files in the repository. `WALLET_PROVIDERS=fake` (development and tests) is refused in
 * production. Each provider is configured all-or-nothing.
 */
const b64 = z.string().min(16).refine((s) => Buffer.from(s, 'base64').length > 0, 'must be base64');
const wallet = {
  WALLET_PROVIDERS: z.enum(['live', 'fake']).default('live'),
  APPLE_PASS_TYPE_ID: z.string().regex(/^pass\.[A-Za-z0-9.-]+$/).optional(),
  APPLE_TEAM_ID: z.string().regex(/^[A-Z0-9]{10}$/).optional(),
  APPLE_PASS_CERT_PEM_B64: b64.optional(),
  APPLE_PASS_KEY_PEM_B64: b64.optional(),
  APPLE_PASS_KEY_PASSPHRASE: z.string().min(1).optional(),
  APPLE_WWDR_PEM_B64: b64.optional(),
  APPLE_PASS_AUTH_KEY_V1: key32.optional(),
  APNS_ORIGIN: z.string().url().default('https://api.push.apple.com'),
  GOOGLE_WALLET_ISSUER_ID: z.string().regex(/^\d{5,25}$/).optional(),
  GOOGLE_WALLET_SERVICE_ACCOUNT_B64: b64.optional(),
  GOOGLE_WALLET_LOGO_URL: z.string().url().refine((u) => u.startsWith('https://'), 'must be https').optional(),
  GOOGLE_WALLET_API_ORIGIN: z.string().url().default('https://walletobjects.googleapis.com'),
  /** Directory with real pass artwork (icon.png, logo.png and @2x/@3x); placeholders otherwise. */
  WALLET_ASSETS_DIR: z.string().min(1).optional(),
  /** Product name printed on passes ("Powered by …"); DEC-24. */
  PRODUCT_NAME: z.string().min(1).default('PERKORVA'),
};
// APPLE_PASS_AUTH_KEY is a ring (any version, §12.4): checked in loadEnv, not as V1 here.
const APPLE_KEYS = ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_PASS_CERT_PEM_B64', 'APPLE_PASS_KEY_PEM_B64', 'APPLE_WWDR_PEM_B64'] as const;
const GOOGLE_KEYS = ['GOOGLE_WALLET_ISSUER_ID', 'GOOGLE_WALLET_SERVICE_ACCOUNT_B64', 'GOOGLE_WALLET_LOGO_URL'] as const;
const walletRules = (e: Record<string, unknown> & { APP_ENV: string; WALLET_PROVIDERS: string }, ctx: z.RefinementCtx) => {
  if (e.APP_ENV === 'production' && e.WALLET_PROVIDERS === 'fake') ctx.addIssue({ code: 'custom', path: ['WALLET_PROVIDERS'], message: 'fake wallet providers are not allowed in production' });
  for (const group of [APPLE_KEYS, GOOGLE_KEYS]) {
    const set = group.filter((k) => e[k] !== undefined);
    if (set.length && set.length !== group.length) {
      for (const k of group.filter((k) => e[k] === undefined)) ctx.addIssue({ code: 'custom', path: [k], message: `required when ${set[0]} is set` });
    }
  }
};

const extractEmailAddress = (raw: string): string => {
  const match = /^[^<>\r\n]*<([^<>\r\n]+)>$/.exec(raw.trim());
  return (match ? match[1]! : raw).trim();
};

const emailConfig = {
  /** `log` (dev), `capture` (tests), `file` (dev/e2e outbox, refused in staging/prod), or `resend` (live delivery). */
  EMAIL_MODE: z.enum(['log', 'capture', 'file', 'resend']).default('log'),
  EMAIL_OUTBOX_DIR: z.string().min(1).default('.data/outbox'),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z
    .string()
    .trim()
    .min(3)
    .refine((s) => !/[\r\n]/.test(s) && z.email().safeParse(extractEmailAddress(s)).success, 'must be an email or "Name <email@domain>"')
    .optional(),
  RESEND_API_ORIGIN: z.string().url().default('https://api.resend.com'),
};

const emailRules = (
  e: { APP_ENV: string; EMAIL_MODE: string; RESEND_API_KEY?: string | undefined; EMAIL_FROM?: string | undefined },
  ctx: z.RefinementCtx,
) => {
  if ((e.APP_ENV === 'production' || e.APP_ENV === 'staging') && e.EMAIL_MODE === 'file') {
    ctx.addIssue({ code: 'custom', path: ['EMAIL_MODE'], message: 'the file outbox is for development and tests only' });
  }
  if (e.EMAIL_MODE === 'resend') {
    if (!e.RESEND_API_KEY) ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'required when EMAIL_MODE=resend' });
    if (!e.EMAIL_FROM) ctx.addIssue({ code: 'custom', path: ['EMAIL_FROM'], message: 'required when EMAIL_MODE=resend' });
  }
};

/** Private object storage (plan §13.7, §19.4): `local` for dev/tests, `r2` (Cloudflare R2) for production. */
const objectStore = {
  OBJECT_STORE_PROVIDER: z.enum(['local', 'r2']).default('local'),
  OBJECT_STORE_DIR: z.string().min(1).default('.data/objects'),
  R2_ENDPOINT: z.string().url().refine((u) => u.startsWith('https://') || u.startsWith('http://'), 'must be an http(s) URL').optional(),
  R2_BUCKET: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  R2_REGION: z.string().min(1).default('auto'),
};
const R2_KEYS = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const;
const objectStoreRules = (e: Record<string, unknown> & { OBJECT_STORE_PROVIDER: string }, ctx: z.RefinementCtx) => {
  if (e.OBJECT_STORE_PROVIDER !== 'r2') return;
  for (const k of R2_KEYS) {
    if (!e[k]) ctx.addIssue({ code: 'custom', path: [k], message: 'required when OBJECT_STORE_PROVIDER=r2' });
  }
};

const common = z.object({
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Number of trusted reverse-proxy hops in front of Express (`app.set('trust proxy', N)`). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** Error tracking (§27.4); optional. The release is the commit SHA of the deployed image. */
  SENTRY_DSN: z.string().url().optional(),
  /** Connections per process to PostgreSQL (§27.2 sizing: replicas × pool ≤ the server's limit). */
  DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(10),
  SENTRY_RELEASE: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/).optional(),
});

const schemas = {
  'api-tenant': common.extend({
    SURFACE: z.literal('tenant'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL_APP: postgresUrl,
    APP_ORIGIN: origin,
    PUBLIC_APP_URL: z.string().url(),
    CSRF_SECRET: key32,
    /** Versioned keys (`_V1`, `_V2`, … and optional `_CURRENT`) are read as key rings, see loadEnv. */
    MFA_ENCRYPTION_KEY_V1: key32.optional(),
    ...emailConfig,
    /** §12.2: keyed hashes of customer tokens; QR token derivation. 32 random bytes each, base64. */
    TOKEN_PEPPER_V1: key32.optional(),
    QR_DERIVATION_KEY_V1: key32.optional(),
    /** Customer card app base URL (card.DOMAIN); card links are `${CARD_APP_URL}/c/{token}`. */
    CARD_APP_URL: z.string().url(),
    ...objectStore,
    /** Cloudflare Turnstile secret for self sign-up (EXT-11). Required in staging and production. */
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    /** Public base URL of this API (gateway webhook URLs). */
    PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),
    /** Signs 60-second Apple pass download tickets (§4.4, §12.2). */
    WALLET_TICKET_KEY: key32.optional(),
    /** Public website (P15): its origin (contact-form CORS, legal links in emails) and the sales inbox. */
    SITE_ORIGIN: origin.optional(),
    CONTACT_INBOX: z.email().optional(),
    ...payments,
    ...wallet,
  }).superRefine((e, ctx) => {
    if ((e.APP_ENV === 'staging' || e.APP_ENV === 'production') && !e.TURNSTILE_SECRET_KEY) {
      ctx.addIssue({ code: 'custom', path: ['TURNSTILE_SECRET_KEY'], message: 'required in staging and production' });
    }
    if (e.APPLE_PASS_TYPE_ID && !e.WALLET_TICKET_KEY) ctx.addIssue({ code: 'custom', path: ['WALLET_TICKET_KEY'], message: 'required with Apple Wallet' });
    noFakeInProduction(e, ctx);
    emailRules(e, ctx);
    objectStoreRules(e, ctx);
    walletRules(e, ctx);
  }),
  'api-platform': common.extend({
    SURFACE: z.literal('platform'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL_PLATFORM: postgresUrl,
    ADMIN_ORIGIN: origin,
    CSRF_SECRET: key32,
    MFA_ENCRYPTION_KEY_V1: key32.optional(),
    ...emailConfig,
    ...objectStore,
    /** Staff app base URL, for links in support emails (resent invitations). */
    PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
    ...payments,
  }).superRefine((e, ctx) => {
    noFakeInProduction(e, ctx);
    emailRules(e, ctx);
    objectStoreRules(e, ctx);
  }),
  worker: common.extend({
    DATABASE_URL_APP: postgresUrl,
    ...objectStore,
    /** Staff app base URL for links in billing emails. */
    PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
    PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),
    ...emailConfig,
    /** Wallet jobs rebuild pass content: QR derivation (§12.1) and Apple token hashes need these. */
    TOKEN_PEPPER_V1: key32.optional(),
    QR_DERIVATION_KEY_V1: key32.optional(),
    CARD_APP_URL: z.string().url().optional(),
    /** Public website origin (P15): privacy link in email footers. */
    SITE_ORIGIN: origin.optional(),
    ...payments,
    ...wallet,
  }).superRefine((e, ctx) => {
    noFakeInProduction(e, ctx);
    emailRules(e, ctx);
    objectStoreRules(e, ctx);
    walletRules(e, ctx);
  }),
  migrate: common.extend({
    DATABASE_URL_OWNER: postgresUrl,
  }),
} as const;

const forbidden: Record<ProcessKind, readonly string[]> = {
  'api-tenant': ['DATABASE_URL_PLATFORM', 'DATABASE_URL_OWNER'],
  'api-platform': ['DATABASE_URL_APP', 'DATABASE_URL_OWNER'],
  worker: ['DATABASE_URL_PLATFORM', 'DATABASE_URL_OWNER'],
  migrate: [],
};

/** Key rings each process reads, and whether at least one version is required (plan §12.4, §27.3). */
const RINGS: Record<ProcessKind, { name: KeyRingName; required: boolean }[]> = {
  'api-tenant': [
    { name: 'TOKEN_PEPPER', required: true },
    { name: 'QR_DERIVATION_KEY', required: true },
    { name: 'MFA_ENCRYPTION_KEY', required: true },
    { name: 'APPLE_PASS_AUTH_KEY', required: false },
  ],
  'api-platform': [{ name: 'MFA_ENCRYPTION_KEY', required: true }],
  worker: [
    { name: 'TOKEN_PEPPER', required: false },
    { name: 'QR_DERIVATION_KEY', required: false },
    { name: 'APPLE_PASS_AUTH_KEY', required: false },
  ],
  migrate: [],
};

export type EnvFor<K extends ProcessKind> = z.infer<(typeof schemas)[K]> & { keyRings: KeyRings };

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvError';
  }
}

export function loadEnv<K extends ProcessKind>(kind: K, source: NodeJS.ProcessEnv = process.env): EnvFor<K> {
  const issues: string[] = [];
  if (source.NODE_ENV === 'production' && !source.APP_ENV) {
    issues.push('APP_ENV: required when NODE_ENV=production (refusing to default to development)');
  }
  for (const name of forbidden[kind]) {
    if (source[name]) issues.push(`${name} must not be set for process kind "${kind}" (credential separation)`);
  }
  const parsed = schemas[kind].safeParse(source);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) issues.push(`${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  const keyRings: KeyRings = {};
  for (const { name, required } of RINGS[kind]) {
    const r = readKeyRing(source, name);
    issues.push(...r.issues);
    if (r.ring) keyRings[name] = r.ring;
    else if (required && !r.issues.length) issues.push(`${name}_V1: required (at least one ${name}_V{n})`);
  }
  if ((kind === 'api-tenant' || kind === 'worker') && parsed.success && (parsed.data as { APPLE_PASS_TYPE_ID?: string }).APPLE_PASS_TYPE_ID && !keyRings.APPLE_PASS_AUTH_KEY) {
    issues.push('APPLE_PASS_AUTH_KEY_V1: required with Apple Wallet (at least one APPLE_PASS_AUTH_KEY_V{n})');
  }
  if (kind === 'worker' && parsed.success) {
    const e = parsed.data as { WALLET_PROVIDERS?: string; APPLE_PASS_TYPE_ID?: string; GOOGLE_WALLET_ISSUER_ID?: string };
    const anyWallet = e.WALLET_PROVIDERS === 'fake' || !!e.APPLE_PASS_TYPE_ID || !!e.GOOGLE_WALLET_ISSUER_ID;
    if (anyWallet && (!keyRings.TOKEN_PEPPER || !keyRings.QR_DERIVATION_KEY)) issues.push('QR_DERIVATION_KEY_V1: TOKEN_PEPPER_V{n} and QR_DERIVATION_KEY_V{n} are required for wallet jobs');
  }
  if (issues.length > 0 || !parsed.success) throw new EnvError(issues);
  return { ...(parsed.data as object), keyRings } as EnvFor<K>;
}
