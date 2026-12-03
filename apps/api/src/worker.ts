import { sql } from 'kysely';
import { loadEnv } from './config/env.js';
import { createDb } from './core/db/pool.js';
import { createBoss } from './core/jobs/boss.js';
import { LocalObjectStore } from './core/storage/object-store.js';
import { runCustomerExport } from './modules/customers/index.js';
import { expireDueRewards, reconcileTenant, tenantsWithActivity } from './modules/loyalty/index.js';
import { createLogger } from './core/logging/logger.js';
import { CaptureEmailSender, LogEmailSender } from './core/email/email.js';
import { pgBossQueue } from './core/jobs/boss.js';
import {
  notifyOwners,
  processPaymentEvent,
  providerFromEnv,
  reconcilePayments,
  renderInvoiceJob,
  runLifecycle,
  tenantsWithBillingDue,
  type BillingDeps,
  type NotifyKind,
} from './modules/billing/index.js';

/**
 * Worker process (plan §3.1). Holds only lp_app credentials (enforced by loadEnv('worker')).
 * Phase 1 registers a heartbeat consumer to prove the job pipeline end to end; domain job handlers
 * are added per phase from the job registry (§18.6).
 */
const env = loadEnv('worker');
const logger = createLogger(env.LOG_LEVEL, { service: 'worker', env: env.APP_ENV });
const boss = createBoss(env.DATABASE_URL_APP, { migrate: false });

boss.on('error', (err) => logger.error({ err }, 'pg-boss error'));

await boss.start();
await boss.work('system.heartbeat', async (jobs) => {
  for (const job of jobs) logger.info({ jobId: job.id }, 'heartbeat processed');
});
const handle = createDb(env.DATABASE_URL_APP, { applicationName: 'lp-worker' });
const store = new LocalObjectStore(env.OBJECT_STORE_DIR);
await boss.work<{ tenantId: string; exportId: string }>('customers.export', async (jobs) => {
  for (const job of jobs) {
    await runCustomerExport(handle.db, store, job.data);
    logger.info({ jobId: job.id, exportId: job.data.exportId }, 'customer export ready');
  }
});
// §11.13 T7: hourly expiry and nightly reconciliation (UTC; reconciliation looks back 25 hours).
await boss.work('loyalty.expire_rewards', async () => {
  const r = await expireDueRewards(handle.db);
  logger.info(r, 'rewards expired');
});
await boss.work('loyalty.reconcile', async () => {
  const since = new Date(Date.now() - 25 * 3_600_000);
  for (const tenantId of await tenantsWithActivity(handle.db, since)) {
    const r = await reconcileTenant(handle.db, tenantId, since);
    if (r.violations.length) logger.error({ tenantId, violations: r.violations }, 'loyalty reconciliation violations');
  }
});
// §14.4, §15.4–§15.6: billing jobs.
const billing: BillingDeps = {
  db: handle.db,
  allowUnconfirmedTax: env.APP_ENV !== 'production',
  provider: providerFromEnv(env, store, env.PUBLIC_API_URL),
  store,
  jobs: pgBossQueue(boss, Promise.resolve()),
  appUrl: env.PUBLIC_APP_URL,
  apiUrl: env.PUBLIC_API_URL,
  logger,
};
const email = env.EMAIL_MODE === 'capture' ? new CaptureEmailSender() : new LogEmailSender(logger);
await boss.work<{ eventId: string; force?: boolean }>('billing.process_payment_event', async (jobs) => {
  for (const job of jobs) {
    const outcome = await processPaymentEvent(billing, job.data.eventId, { force: job.data.force === true });
    logger.info({ eventId: job.data.eventId, outcome }, 'payment event processed');
  }
});
await boss.work('billing.reconcile_payments', async () => {
  logger.info(await reconcilePayments(billing, new Date()), 'gateway payments reconciled');
});
await boss.work('billing.lifecycle', async () => {
  for (const tenantId of await tenantsWithBillingDue(billing, new Date())) {
    try {
      const done = await runLifecycle(billing, tenantId);
      if (done.length) logger.info({ tenantId, done }, 'billing lifecycle');
    } catch (err) {
      logger.error({ err, tenantId }, 'billing lifecycle failed');
    }
  }
});
await boss.work<{ tenantId: string; invoiceId: string }>('billing.render_invoice', async (jobs) => {
  for (const job of jobs) await renderInvoiceJob(billing, job.data);
});
await boss.work<{ tenantId: string; kind: NotifyKind; invoiceId?: string }>('billing.notify', async (jobs) => {
  for (const job of jobs) await notifyOwners(billing, email, job.data);
});
// §17: nightly platform metrics (aggregates only) through the definer function; yesterday and today.
await boss.work('platform.daily_metrics', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  for (const d of [yesterday, today]) await sql`select snapshot_platform_metrics(${d}::date)`.execute(handle.db);
  logger.info({ dates: [yesterday, today] }, 'platform metrics snapshot');
});
await boss.schedule('platform.daily_metrics', '45 0 * * *');
await boss.schedule('billing.reconcile_payments', '*/15 * * * *');
await boss.schedule('billing.lifecycle', '15 3 * * *');
await boss.schedule('loyalty.expire_rewards', '5 * * * *');
await boss.schedule('loyalty.reconcile', '30 2 * * *');
logger.info('worker started');

const shutdown = async (signal: string) => {
  logger.info({ signal }, 'worker stopping');
  await boss.stop({ graceful: true, timeout: 10_000 });
  await handle.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
