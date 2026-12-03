import { z } from 'zod';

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

const common = z.object({
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

const schemas = {
  'api-tenant': common.extend({
    SURFACE: z.literal('tenant'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL_APP: postgresUrl,
    APP_ORIGIN: origin,
    PUBLIC_APP_URL: z.string().url(),
    CSRF_SECRET: key32,
    MFA_ENCRYPTION_KEY_V1: key32,
    EMAIL_MODE: z.enum(['log', 'capture']).default('log'),
    /** §12.2: keyed hashes of customer tokens; QR token derivation. 32 random bytes each, base64. */
    TOKEN_PEPPER_V1: key32,
    QR_DERIVATION_KEY_V1: key32,
    /** Customer card app base URL (card.DOMAIN); card links are `${CARD_APP_URL}/c/{token}`. */
    CARD_APP_URL: z.string().url(),
    OBJECT_STORE_DIR: z.string().min(1).default('.data/objects'),
    /** Cloudflare Turnstile secret for self sign-up (EXT-11). Required in staging and production. */
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    /** Public base URL of this API (gateway webhook URLs). */
    PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),
    ...payments,
  }).superRefine((e, ctx) => {
    if ((e.APP_ENV === 'staging' || e.APP_ENV === 'production') && !e.TURNSTILE_SECRET_KEY) {
      ctx.addIssue({ code: 'custom', path: ['TURNSTILE_SECRET_KEY'], message: 'required in staging and production' });
    }
    noFakeInProduction(e, ctx);
  }),
  'api-platform': common.extend({
    SURFACE: z.literal('platform'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL_PLATFORM: postgresUrl,
    ADMIN_ORIGIN: origin,
    CSRF_SECRET: key32,
    MFA_ENCRYPTION_KEY_V1: key32,
    OBJECT_STORE_DIR: z.string().min(1).default('.data/objects'),
    /** Staff app base URL, for links in support emails (resent invitations). */
    PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
    ...payments,
  }).superRefine(noFakeInProduction),
  worker: common.extend({
    DATABASE_URL_APP: postgresUrl,
    OBJECT_STORE_DIR: z.string().min(1).default('.data/objects'),
    /** Staff app base URL for links in billing emails. */
    PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
    PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),
    EMAIL_MODE: z.enum(['log', 'capture']).default('log'),
    ...payments,
  }).superRefine(noFakeInProduction),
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

export type EnvFor<K extends ProcessKind> = z.infer<(typeof schemas)[K]>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvError';
  }
}

export function loadEnv<K extends ProcessKind>(kind: K, source: NodeJS.ProcessEnv = process.env): EnvFor<K> {
  const issues: string[] = [];
  for (const name of forbidden[kind]) {
    if (source[name]) issues.push(`${name} must not be set for process kind "${kind}" (credential separation)`);
  }
  const parsed = schemas[kind].safeParse(source);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) issues.push(`${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  if (issues.length > 0 || !parsed.success) throw new EnvError(issues);
  return parsed.data as EnvFor<K>;
}
