import { sql } from 'kysely';
import { buildApp, type Surface } from './app.js';
import { loadEnv } from './config/env.js';
import { platformAuthConfig, tenantAuthConfig } from './core/auth/config.js';
import { tokenKeysFromEnv } from './core/crypto/tokens.js';
import { TURNSTILE_TEST_SECRET, turnstileVerifier } from './core/captcha/turnstile.js';
import { createDb } from './core/db/pool.js';
import { createBoss, pgBossQueue } from './core/jobs/boss.js';
import { LocalObjectStore } from './core/storage/object-store.js';
import { CaptureEmailSender, FileEmailSender, LogEmailSender } from './core/email/email.js';
import { setLegalSiteUrl } from './core/email/templates.js';
import { createLogger } from './core/logging/logger.js';
import { providerFromEnv } from './modules/billing/index.js';
import { setWalletSignalQueue } from './core/events/wallet-signals.js';
import { walletFromEnv } from './modules/wallet/index.js';
import { createAlerts } from './core/observability/alerts.js';
import { initErrorReporting } from './core/observability/error-reporting.js';
import { HttpMetrics } from './core/observability/http-metrics.js';

const surface: Surface = process.env.SURFACE === 'platform' ? 'platform' : 'tenant';
const b64 = (s: string) => Buffer.from(s, 'base64');

function boot() {
  if (surface === 'platform') {
    const env = loadEnv('api-platform');
    const logger = createLogger(env.LOG_LEVEL, { service: 'admin-api', env: env.APP_ENV });
    const handle = createDb(env.DATABASE_URL_PLATFORM, { applicationName: 'lp-admin-api', max: env.DB_POOL_MAX, onIdleError: (err) => logger.warn({ err }, 'idle database connection lost') });
    const config = platformAuthConfig({
      allowedOrigin: env.ADMIN_ORIGIN,
      csrfSecret: b64(env.CSRF_SECRET),
      mfaRing: env.keyRings.MFA_ENCRYPTION_KEY!,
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
  const handle = createDb(env.DATABASE_URL_APP, { applicationName: 'lp-api', max: env.DB_POOL_MAX, onIdleError: (err) => logger.warn({ err }, 'idle database connection lost') });
  const config = tenantAuthConfig({
    allowedOrigin: env.APP_ORIGIN,
    csrfSecret: b64(env.CSRF_SECRET),
    mfaRing: env.keyRings.MFA_ENCRYPTION_KEY!,
    publicAppUrl: env.PUBLIC_APP_URL,
  });
  const email = env.EMAIL_MODE === 'capture' ? new CaptureEmailSender() : env.EMAIL_MODE === 'file' ? new FileEmailSender(env.EMAIL_OUTBOX_DIR) : new LogEmailSender(logger);
  const boss = createBoss(env.DATABASE_URL_APP, { migrate: false, supervise: false, schedule: false });
  boss.on('error', (err) => logger.error({ err }, 'pg-boss error'));
  const customers = {
    tokens: tokenKeysFromEnv(env.keyRings),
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
  // P15: the website's contact form and the privacy link in email footers.
  setLegalSiteUrl(env.SITE_ORIGIN ?? null);
  const contact = { captcha: customers.captcha, inbox: env.CONTACT_INBOX ?? null, siteOrigin: env.SITE_ORIGIN ?? null, logger };
  return { env, logger, handle, auth: { db: handle.db, config, email }, customers, billing, wallet, contact };
}

const booted = boot();
const { env, logger, handle, auth } = booted;
// §27.4: error tracking, and the 5xx-rate / p95 alerts evaluated every minute on this replica.
const reporter = await initErrorReporting(env, surface === 'platform' ? 'admin-api' : 'api', logger);
const alerts = createAlerts(logger, { report: reporter?.alert ?? null });
const metrics = new HttpMetrics();
setInterval(() => metrics.evaluate(alerts, surface), 60_000).unref();
const app = buildApp({
  surface,
  logger,
  metrics,
  auth,
  ...('customers' in booted ? { customers: booted.customers } : {}),
  ...('wallet' in booted ? { wallet: booted.wallet } : {}),
  ...('contact' in booted ? { contact: booted.contact } : {}),
  billing: booted.billing,
  ...('platform' in booted ? { platform: booted.platform } : {}),
  ping: async () => {
    await sql`select 1`.execute(handle.db);
  },
});

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT, surface }, 'listening'));
// Behind the platform's proxy (§27.2) connections are reused: Node's 5-second keep-alive default closes
// sockets the proxy still considers open, and the next request on them fails with a reset (P13 load
// test). Keep idle connections longer than common proxy idle timeouts (60 s).
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

const shutdown = (signal: string) => {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    void handle.close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
