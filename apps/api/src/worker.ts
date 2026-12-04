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
import { tokenKeysFromEnv } from './core/crypto/tokens.js';
import { setWalletSignalQueue } from './core/events/wallet-signals.js';
import { notificationTenants, rewardExpiringReminders, rewardUnlocked, reviewDigest, sendNotification, type NotifyDeps } from './modules/notifications/index.js';
import { certCheck, classSync, customerChanged, reconcileTenant as reconcileWalletTenant, runPassJob, tenantChanged, tenantsWithPasses, walletFromEnv } from './modules/wallet/index.js';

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
// §18.6–§18.12: wallet pipeline. Without the token keys there is no pass content, so no handlers.
if (env.TOKEN_PEPPER_V1 && env.QR_DERIVATION_KEY_V1) {
  const wallet = walletFromEnv(env, { db: handle.db, tokens: tokenKeysFromEnv({ TOKEN_PEPPER_V1: env.TOKEN_PEPPER_V1, QR_DERIVATION_KEY_V1: env.QR_DERIVATION_KEY_V1 }), jobs: billing.jobs!, logger });
  // Reward expiry and billing status changes run here and must signal passes too.
  setWalletSignalQueue(billing.jobs!);
  type PassJob = { tenantId: string; passId: string };
  const final = (j: { retryCount: number; retryLimit: number }) => j.retryCount >= j.retryLimit;
  await boss.work<{ tenantId: string; customerId: string }>('wallet.customer_changed', async (jobs) => {
    for (const job of jobs) await customerChanged(wallet, job.data);
  });
  await boss.work<{ tenantId: string }>('wallet.tenant_changed', async (jobs) => {
    for (const job of jobs) logger.info({ tenantId: job.data.tenantId, ...(await tenantChanged(wallet, job.data)) }, 'wallet tenant change');
  });
  const passWorker = (queue: 'wallet.apple.sync' | 'wallet.google.sync' | 'wallet.invalidate') =>
    boss.work<PassJob>(queue, { includeMetadata: true }, async (jobs) => {
      for (const job of jobs) await runPassJob(wallet, job.data, { trigger: queue, final: final(job) });
    });
  await passWorker('wallet.apple.sync');
  await passWorker('wallet.invalidate');
  // §18.10 quotas: Google calls start at concurrency 5 (one pg-boss worker each).
  for (let i = 0; i < 5; i++) await passWorker('wallet.google.sync');
  await boss.work<{ tenantId: string }>('wallet.google.class_sync', { includeMetadata: true }, async (jobs) => {
    for (const job of jobs) await classSync(wallet, job.data, { final: final(job) });
  });
  // Nightly fan-out: the cron job has no tenant; each tenant gets its own job.
  await boss.work<{ tenantId?: string }>('wallet.reconcile', async (jobs) => {
    for (const job of jobs) {
      if (job.data?.tenantId) {
        logger.info({ tenantId: job.data.tenantId, ...(await reconcileWalletTenant(wallet, job.data.tenantId)) }, 'wallet reconciliation');
        continue;
      }
      const ids = await tenantsWithPasses(wallet);
      for (const tenantId of ids) await boss.send('wallet.reconcile', { tenantId }, { singletonKey: tenantId });
      const { rows } = await sql<{ purged: unknown }>`select purge_wallet_rows() as purged`.execute(handle.db);
      logger.info({ tenants: ids.length, purged: rows[0]?.purged }, 'wallet reconciliation fan-out');
    }
  });
  await boss.work('wallet.cert_check', async () => {
    logger.info(await certCheck(wallet), 'wallet provider health');
  });
  await boss.schedule('wallet.reconcile', '0 2 * * *');
  await boss.schedule('wallet.cert_check', '20 6 * * *');
  await certCheck(wallet); // health rows at boot, so the API knows immediately
}
// §16: customer and owner messages (email v1). They need the token pepper (destination hashes).
if (env.TOKEN_PEPPER_V1 && env.QR_DERIVATION_KEY_V1) {
  const notify: NotifyDeps = {
    db: handle.db,
    email,
    tokens: tokenKeysFromEnv({ TOKEN_PEPPER_V1: env.TOKEN_PEPPER_V1, QR_DERIVATION_KEY_V1: env.QR_DERIVATION_KEY_V1 }),
    cardAppUrl: env.CARD_APP_URL ?? env.PUBLIC_APP_URL,
    appUrl: env.PUBLIC_APP_URL,
    jobs: billing.jobs!,
    logger,
  };
  await boss.work<{ tenantId: string; rewardId: string }>('notify.reward_unlocked', async (jobs) => {
    for (const job of jobs) await rewardUnlocked(notify, job.data);
  });
  await boss.work<{ tenantId: string; notificationId: string }>('notify.send', { includeMetadata: true }, async (jobs) => {
    for (const job of jobs) await sendNotification(notify, job.data, { final: job.retryCount >= job.retryLimit });
  });
  // Daily fan-out (cron has no tenant; each tenant gets its own job).
  await boss.work<{ tenantId?: string }>('loyalty.reward_expiring_reminders', async (jobs) => {
    for (const job of jobs) {
      if (job.data?.tenantId) logger.info({ tenantId: job.data.tenantId, ...(await rewardExpiringReminders(notify, job.data.tenantId)) }, 'reward expiry reminders');
      else for (const tenantId of await notificationTenants(handle.db, 'reward_expiring')) await boss.send('loyalty.reward_expiring_reminders', { tenantId }, { singletonKey: tenantId });
    }
  });
  await boss.work<{ tenantId?: string }>('notify.review_digest', async (jobs) => {
    for (const job of jobs) {
      if (job.data?.tenantId) logger.info({ tenantId: job.data.tenantId, ...(await reviewDigest(notify, job.data.tenantId)) }, 'review digest');
      else for (const tenantId of await notificationTenants(handle.db, 'review_digest')) await boss.send('notify.review_digest', { tenantId }, { singletonKey: tenantId });
    }
  });
  await boss.work('maintenance.purge_notifications', async () => {
    const { rows } = await sql<{ purged: unknown }>`select purge_notification_rows() as purged`.execute(handle.db);
    logger.info({ purged: rows[0]?.purged }, 'notification retention');
  });
  await boss.schedule('loyalty.reward_expiring_reminders', '30 8 * * *'); // 09:30 Tunis
  await boss.schedule('notify.review_digest', '0 8 * * 1'); // Mondays 09:00 Tunis
  await boss.schedule('maintenance.purge_notifications', '40 1 * * *');
}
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
