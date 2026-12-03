import { sql } from 'kysely';
import { buildApp, type Surface } from './app.js';
import { loadEnv } from './config/env.js';
import { platformAuthConfig, tenantAuthConfig } from './core/auth/config.js';
import { tokenKeysFromEnv } from './core/crypto/tokens.js';
import { TURNSTILE_TEST_SECRET, turnstileVerifier } from './core/captcha/turnstile.js';
import { createDb } from './core/db/pool.js';
import { createBoss, pgBossQueue } from './core/jobs/boss.js';
import { LocalObjectStore } from './core/storage/object-store.js';
import { CaptureEmailSender, LogEmailSender } from './core/email/email.js';
import { createLogger } from './core/logging/logger.js';
import { providerFromEnv } from './modules/billing/index.js';
import { setWalletSignalQueue } from './core/events/wallet-signals.js';
import { walletFromEnv } from './modules/wallet/index.js';

const surface: Surface = process.env.SURFACE === 'platform' ? 'platform' : 'tenant';
const b64 = (s: string) => Buffer.from(s, 'base64');

function boot() {
  if (surface === 'platform') {
    const env = loadEnv('api-platform');
    const logger = createLogger(env.LOG_LEVEL, { service: 'admin-api', env: env.APP_ENV });
    const handle = createDb(env.DATABASE_URL_PLATFORM, { applicationName: 'lp-admin-api' });
    const config = platformAuthConfig({
      allowedOrigin: env.ADMIN_ORIGIN,
      csrfSecret: b64(env.CSRF_SECRET),
      mfaKey: b64(env.MFA_ENCRYPTION_KEY_V1).subarray(0, 32),
    });
    // admin-api only SENDS jobs (manual payments, reprocessing); the worker consumes them.
    const boss = createBoss(env.DATABASE_URL_PLATFORM, { migrate: false, supervise: false, schedule: false });
    boss.on('error', (err) => logger.error({ err }, 'pg-boss error'));
    const store = new LocalObjectStore(env.OBJECT_STORE_DIR);
    const billing = {
      allowUnconfirmedTax: env.APP_ENV !== 'production',
      provider: providerFromEnv(env, store, ''),
      store,
      jobs: pgBossQueue(boss, boss.start()),
      appUrl: '',
      apiUrl: '',
      logger,
    };
    const platform = { appUrl: env.PUBLIC_APP_URL, jobs: billing.jobs };
    // Status changes (suspend, cancel, archive) update or revoke wallet passes (§18.5).
    setWalletSignalQueue(billing.jobs);
    return { env, logger, handle, auth: { db: handle.db, config, email: new LogEmailSender(logger) }, billing, platform };
  }
  const env = loadEnv('api-tenant');
  const logger = createLogger(env.LOG_LEVEL, { service: 'api', env: env.APP_ENV });
  const handle = createDb(env.DATABASE_URL_APP, { applicationName: 'lp-api' });
  const config = tenantAuthConfig({
    allowedOrigin: env.APP_ORIGIN,
    csrfSecret: b64(env.CSRF_SECRET),
    mfaKey: b64(env.MFA_ENCRYPTION_KEY_V1).subarray(0, 32),
    publicAppUrl: env.PUBLIC_APP_URL,
  });
  const email = env.EMAIL_MODE === 'capture' ? new CaptureEmailSender() : new LogEmailSender(logger);
  const boss = createBoss(env.DATABASE_URL_APP, { migrate: false, supervise: false, schedule: false });
  boss.on('error', (err) => logger.error({ err }, 'pg-boss error'));
  const customers = {
    tokens: tokenKeysFromEnv(env),
    cardAppUrl: env.CARD_APP_URL,
    store: new LocalObjectStore(env.OBJECT_STORE_DIR),
    jobs: pgBossQueue(boss, boss.start()),
    captcha: turnstileVerifier(env.TURNSTILE_SECRET_KEY ?? TURNSTILE_TEST_SECRET),
  };
  const billing = {
    allowUnconfirmedTax: env.APP_ENV !== 'production',
    provider: providerFromEnv(env, customers.store, env.PUBLIC_API_URL),
    store: customers.store,
    jobs: customers.jobs,
    appUrl: env.PUBLIC_APP_URL,
    apiUrl: env.PUBLIC_API_URL,
    logger,
  };
  const { db: _db, ...wallet } = walletFromEnv(env, { db: handle.db, tokens: customers.tokens, jobs: customers.jobs, logger });
  // §18.1: loyalty, customer and tenant writes signal wallet changes inside their transactions.
  setWalletSignalQueue(customers.jobs);
  return { env, logger, handle, auth: { db: handle.db, config, email }, customers, billing, wallet };
}

const booted = boot();
const { env, logger, handle, auth } = booted;
const app = buildApp({
  surface,
  logger,
  auth,
  ...('customers' in booted ? { customers: booted.customers } : {}),
  ...('wallet' in booted ? { wallet: booted.wallet } : {}),
  billing: booted.billing,
  ...('platform' in booted ? { platform: booted.platform } : {}),
  ping: async () => {
    await sql`select 1`.execute(handle.db);
  },
});

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT, surface }, 'listening'));

const shutdown = (signal: string) => {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    void handle.close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
