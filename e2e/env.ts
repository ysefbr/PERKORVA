import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Browser-test environment: a dedicated database (recreated on every run), the API with test keys and a
 * file email outbox, and the BUILT staff and card apps behind `vite preview` with the production security
 * headers (scripts/security-headers.mjs). Ports are unusual on purpose (no clash with `npm run dev:*`).
 */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PORTS = { api: 3290, web: 5290, card: 5291, site: 5292 } as const;
export const API = `http://localhost:${PORTS.api}`;
export const WEB = `http://localhost:${PORTS.web}`;
export const CARD = `http://localhost:${PORTS.card}`;
export const SITE = `http://localhost:${PORTS.site}`;
export const CONTACT_INBOX = 'sales@e2e.invalid';
/** A category created as data only (like one added in the admin console), to prove the site needs no code for it. */
export const DATA_CATEGORY = { code: 'e2e_generic', name: { fr: 'Activité générique', ar: 'نشاط عام', en: 'Generic activity' } };
export const OUTBOX = join(ROOT, '.data', 'e2e', 'outbox');

const PG = process.env.E2E_PG ?? 'localhost:54329';
export const DB = {
  name: 'loyalty_e2e',
  admin: process.env.E2E_DATABASE_ADMIN_URL ?? `postgres://postgres:dev_superuser_pw@${PG}/postgres`,
  owner: process.env.E2E_DATABASE_OWNER_URL ?? `postgres://lp_owner:dev_owner_pw@${PG}/loyalty_e2e`,
  app: process.env.E2E_DATABASE_APP_URL ?? `postgres://lp_app:dev_app_pw@${PG}/loyalty_e2e`,
  platform: process.env.E2E_DATABASE_PLATFORM_URL ?? `postgres://lp_platform:dev_platform_pw@${PG}/loyalty_e2e`,
};
/** Superuser on the e2e database: assertions on database state (§26.17 "each step asserts database state"). */
export const SUPER_URL = DB.admin.replace(/\/[^/]+$/, `/${DB.name}`);

const b64 = (byte: number) => Buffer.alloc(32, byte).toString('base64');

/** API process environment (test keys only; never real secrets). */
export const apiEnv: Record<string, string> = {
  APP_ENV: 'test',
  LOG_LEVEL: 'warn',
  SURFACE: 'tenant',
  PORT: String(PORTS.api),
  DATABASE_URL_APP: DB.app,
  APP_ORIGIN: WEB,
  PUBLIC_APP_URL: WEB,
  CARD_APP_URL: CARD,
  SITE_ORIGIN: SITE,
  CONTACT_INBOX,
  PUBLIC_API_URL: API,
  CSRF_SECRET: b64(9),
  MFA_ENCRYPTION_KEY_V1: b64(9),
  TOKEN_PEPPER_V1: b64(3),
  QR_DERIVATION_KEY_V1: b64(5),
  EMAIL_MODE: 'file',
  EMAIL_OUTBOX_DIR: OUTBOX,
  OBJECT_STORE_DIR: join(ROOT, '.data', 'e2e', 'objects'),
  PAYMENT_PROVIDER: 'none',
  WALLET_PROVIDERS: 'fake',
  WALLET_TICKET_KEY: b64(11),
  // The database is recreated by setup-db.ts before the server starts.
  TEST_DATABASE_NAME: DB.name,
  TEST_DATABASE_ADMIN_URL: DB.admin,
  TEST_DATABASE_OWNER_URL: DB.owner,
  TEST_DATABASE_APP_URL: DB.app,
  TEST_DATABASE_PLATFORM_URL: DB.platform,
};
