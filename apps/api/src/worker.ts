import { sql } from 'kysely';
import { loadEnv } from './config/env.js';
import { createDb } from './core/db/pool.js';
import { createBoss } from './core/jobs/boss.js';
import { objectStoreFromEnv } from './core/storage/object-store.js';
import { rotateTenantCredentials, runCustomerExport, tenantsWithStaleCredentials } from './modules/customers/index.js';
import { expireDueRewards, reconcileTenant, tenantsWithActivity } from './modules/loyalty/index.js';
import { createLogger } from './core/logging/logger.js';
import { emailSenderFromEnv } from './core/email/email.js';
import { setLegalSiteUrl } from './core/email/templates.js';
import { pgBossQueue, workEach } from './core/jobs/boss.js';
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
import { tokenKeysFromEnv } from './core/crypto/tokens.js';
import { setWalletSignalQueue } from './core/events/wallet-signals.js';
import { notificationTenants, rewardExpiringReminders, rewardUnlocked, reviewDigest, sendNotification, type NotifyDeps } from './modules/notifications/index.js';
import { createAlerts } from './core/observability/alerts.js';
import { initErrorReporting, reportError } from './core/observability/error-reporting.js';
import { collectOpsSignals, evaluateOpsSignals } from './core/observability/ops-monitor.js';
import { certCheck, classSync, customerChanged, rotateAppleAuth, tenantsWithStaleAppleAuth, reconcileTenant as reconcileWalletTenant, runPassJob, tenantChanged, tenantsWithPasses, walletFromEnv } from './modules/wallet/index.js';

/**
 * Worker process (plan §3.1). Holds only lp_app credentials (enforced by loadEnv('worker')).
 * Phase 1 registers a heartbeat consumer to prove the job pipeline end to end; domain job handlers
 * are added per phase from the job registry (§18.6).
 */
const env = loadEnv('worker');
const logger = createLogger(env.LOG_LEVEL, { service: 'worker', env: env.APP_ENV });
const boss = createBoss(env.DATABASE_URL_APP, { migrate: false });

const reporter = await initErrorReporting(env, 'worker', logger);
const alerts = createAlerts(logger, { report: reporter?.alert ?? null });
boss.on('error', (err) => {
  logger.error({ err }, 'pg-boss error');
  reportError(err, { source: 'pg-boss' });
});

await boss.start();
const onJobError = (err: unknown, job: { name: string; id: string }) => logger.error({ err, queue: job.name, jobId: job.id }, 'job failed');
await boss.work('system.heartbeat', async (jobs) => {
  for (const job of jobs) logger.info({ jobId: job.id }, 'heartbeat processed');
});
const handle = createDb(env.DATABASE_URL_APP, { applicationName: 'lp-worker', max: env.DB_POOL_MAX, onIdleError: (err) => logger.warn({ err }, 'idle database connection lost') });
const store = objectStoreFromEnv(env);
await workEach<{ tenantId: string; exportId: string }>(boss, 'customers.export', async (job) => {
  await runCustomerExport(handle.db, store, job.data);
  logger.info({ jobId: job.id, exportId: job.data.exportId }, 'customer export ready');
}, onJobError);
// §11.13 T7: hourly expiry and nightly reconciliation (UTC; reconciliation looks back 25 hours).
await boss.work('loyalty.expire_rewards', async () => {
  const r = await expireDueRewards(handle.db);
  logger.info(r, 'rewards expired');
});
await boss.work('loyalty.reconcile', async () => {
  const since = new Date(Date.now() - 25 * 3_600_000);
  for (const tenantId of await tenantsWithActivity(handle.db, since)) {
    const r = await reconcileTenant(handle.db, tenantId, since);
    if (r.violations.length) alerts.raise('loyalty_reconciliation', { tenantId, violations: r.violations }, { key: tenantId, throttleMs: 0 });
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
setLegalSiteUrl(env.SITE_ORIGIN ?? null); // P15: privacy link in email footers
const email = emailSenderFromEnv(env, logger);
await workEach<{ eventId: string; force?: boolean }>(boss, 'billing.process_payment_event', async (job) => {
  const outcome = await processPaymentEvent(billing, job.data.eventId, { force: job.data.force === true });
  logger.info({ eventId: job.data.eventId, outcome }, 'payment event processed');
}, onJobError);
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
await workEach<{ tenantId: string; invoiceId: string }>(boss, 'billing.render_invoice', (job) => renderInvoiceJob(billing, job.data), onJobError);
await workEach<{ tenantId: string; kind: NotifyKind; invoiceId?: string }>(boss, 'billing.notify', (job) => notifyOwners(billing, email, job.data), onJobError);
// §17: nightly platform metrics (aggregates only) through the definer function; yesterday and today.
await boss.work('platform.daily_metrics', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  for (const d of [yesterday, today]) await sql`select snapshot_platform_metrics(${d}::date)`.execute(handle.db);
  logger.info({ dates: [yesterday, today] }, 'platform metrics snapshot');
});
// §18.6–§18.12: wallet pipeline. Without the token keys there is no pass content, so no handlers.
const hasTokenKeys = !!(env.keyRings.TOKEN_PEPPER && env.keyRings.QR_DERIVATION_KEY);
if (hasTokenKeys) {
  const wallet = walletFromEnv(env, { db: handle.db, tokens: tokenKeysFromEnv(env.keyRings), jobs: billing.jobs!, logger });
  // Reward expiry and billing status changes run here and must signal passes too.
  setWalletSignalQueue(billing.jobs!);
  type PassJob = { tenantId: string; passId: string };
  const final = (j: { retryCount: number; retryLimit: number }) => j.retryCount >= j.retryLimit;
  await workEach<{ tenantId: string; customerId: string }>(boss, 'wallet.customer_changed', (job) => customerChanged(wallet, job.data), onJobError);
  await workEach<{ tenantId: string }>(boss, 'wallet.tenant_changed', async (job) => {
    logger.info({ tenantId: job.data.tenantId, ...(await tenantChanged(wallet, job.data)) }, 'wallet tenant change');
  }, onJobError);
  const passWorker = (queue: 'wallet.apple.sync' | 'wallet.google.sync' | 'wallet.invalidate') =>
    workEach<PassJob>(boss, queue, (job) => runPassJob(wallet, job.data, { trigger: queue, final: final(job) }), onJobError);
  await passWorker('wallet.apple.sync');
  await passWorker('wallet.invalidate');
  // §18.10 quotas: Google calls start at concurrency 5 (one pg-boss worker each).
  for (let i = 0; i < 5; i++) await passWorker('wallet.google.sync');
  await workEach<{ tenantId: string }>(boss, 'wallet.google.class_sync', (job) => classSync(wallet, job.data, { final: final(job) }), onJobError);
  // Nightly fan-out: the cron job has no tenant; each tenant gets its own job.
  await workEach<{ tenantId?: string }>(boss, 'wallet.reconcile', async (job) => {
    if (job.data?.tenantId) {
      logger.info({ tenantId: job.data.tenantId, ...(await reconcileWalletTenant(wallet, job.data.tenantId)) }, 'wallet reconciliation');
      return;
    }
    const ids = await tenantsWithPasses(wallet);
    for (const tenantId of ids) await boss.send('wallet.reconcile', { tenantId }, { singletonKey: tenantId });
    const { rows } = await sql<{ purged: unknown }>`select purge_wallet_rows() as purged`.execute(handle.db);
    logger.info({ tenants: ids.length, purged: rows[0]?.purged }, 'wallet reconciliation fan-out');
  }, onJobError);
  await boss.work('wallet.cert_check', async () => {
    logger.info(await certCheck(wallet), 'wallet provider health');
  });
  await boss.schedule('wallet.reconcile', '0 2 * * *');
  await boss.schedule('wallet.cert_check', '20 6 * * *');
  await certCheck(wallet); // health rows at boot, so the API knows immediately
}
// §16: customer and owner messages (email v1). They need the token pepper (destination hashes).
if (hasTokenKeys) {
  const notify: NotifyDeps = {
    db: handle.db,
    email,
    tokens: tokenKeysFromEnv(env.keyRings),
    cardAppUrl: env.CARD_APP_URL ?? env.PUBLIC_APP_URL,
    appUrl: env.PUBLIC_APP_URL,
    jobs: billing.jobs!,
    logger,
  };
  await workEach<{ tenantId: string; rewardId: string }>(boss, 'notify.reward_unlocked', (job) => rewardUnlocked(notify, job.data), onJobError);
  await workEach<{ tenantId: string; notificationId: string }>(boss, 'notify.send', (job) => sendNotification(notify, job.data, { final: job.retryCount >= job.retryLimit }), onJobError);
  // Daily fan-out (cron has no tenant; each tenant gets its own job).
  await workEach<{ tenantId?: string }>(boss, 'loyalty.reward_expiring_reminders', async (job) => {
    if (job.data?.tenantId) logger.info({ tenantId: job.data.tenantId, ...(await rewardExpiringReminders(notify, job.data.tenantId)) }, 'reward expiry reminders');
    else for (const tenantId of await notificationTenants(handle.db, 'reward_expiring')) await boss.send('loyalty.reward_expiring_reminders', { tenantId }, { singletonKey: tenantId });
  }, onJobError);
  await workEach<{ tenantId?: string }>(boss, 'notify.review_digest', async (job) => {
    if (job.data?.tenantId) logger.info({ tenantId: job.data.tenantId, ...(await reviewDigest(notify, job.data.tenantId)) }, 'review digest');
    else for (const tenantId of await notificationTenants(handle.db, 'review_digest')) await boss.send('notify.review_digest', { tenantId }, { singletonKey: tenantId });
  }, onJobError);
  await boss.work('maintenance.purge_notifications', async () => {
    const { rows } = await sql<{ purged: unknown }>`select purge_notification_rows() as purged`.execute(handle.db);
    logger.info({ purged: rows[0]?.purged }, 'notification retention');
  });
  await boss.schedule('loyalty.reward_expiring_reminders', '30 8 * * *'); // 09:30 Tunis
  await boss.schedule('notify.review_digest', '0 8 * * 1'); // Mondays 09:00 Tunis
  await boss.schedule('maintenance.purge_notifications', '40 1 * * *');
}
await boss.work('maintenance.purge_ops', async () => {
  const { rows } = await sql<{ export_object_key: string }>`select export_object_key from purge_expired_ops_rows()`.execute(handle.db);
  await Promise.allSettled(rows.map((r) => store.delete(r.export_object_key)));
  logger.info({ expiredExportsDeleted: rows.length }, 'ops retention');
});
await boss.schedule('maintenance.purge_ops', '15 2 * * *');
// §12.4 key rotation: QR credentials on an older pepper or QR key are re-hashed or re-issued, per tenant.
// Runs nightly and once at boot, so deploying a new key version starts the migration.
if (hasTokenKeys) {
  const rotation = { db: handle.db, tokens: tokenKeysFromEnv(env.keyRings) };
  // Apple pass auth tokens rotate in the same job when wallets are configured (§12.4).
  const walletForRotation = walletFromEnv(env, { db: handle.db, tokens: rotation.tokens, jobs: billing.jobs!, logger });
  await workEach<{ tenantId?: string }>(boss, 'security.rotate_credentials', async (job) => {
    if (job.data?.tenantId) {
      const credentials = await rotateTenantCredentials(rotation, job.data.tenantId);
      const apple = await rotateAppleAuth(walletForRotation, job.data.tenantId);
      logger.info({ tenantId: job.data.tenantId, ...credentials, ...apple }, 'credentials rotated');
    } else {
      const ids = [...new Set([...(await tenantsWithStaleCredentials(rotation)), ...(await tenantsWithStaleAppleAuth(walletForRotation))])];
      for (const tenantId of ids) await boss.send('security.rotate_credentials', { tenantId }, { singletonKey: tenantId });
      if (ids.length) logger.info({ tenants: ids.length, pepperVersion: rotation.tokens.pepperVersion, qrVersion: rotation.tokens.qrVersion }, 'credential rotation fan-out');
    }
  }, onJobError);
  await boss.schedule('security.rotate_credentials', '50 1 * * *');
  await boss.send('security.rotate_credentials', {}, { singletonKey: 'boot' });
}
// §27.4: operational alerts every five minutes. The "ops monitor ok" line doubles as the worker's
// liveness signal for the log drain (alert when it is absent for 15 minutes).
let previousDeadlocks: number | null = null;
await boss.work('ops.monitor', async () => {
  const signals = await collectOpsSignals(handle.db);
  const raised = evaluateOpsSignals(alerts, signals, previousDeadlocks);
  previousDeadlocks = signals.deadlocksTotal;
  logger.info({ raised, queues: signals.queueLag.length, deadLetters: signals.lastHour.deadLetters }, 'ops monitor ok');
});
await boss.schedule('ops.monitor', '*/5 * * * *');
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
