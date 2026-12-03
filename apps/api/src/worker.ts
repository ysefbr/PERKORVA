import { loadEnv } from './config/env.js';
import { createDb } from './core/db/pool.js';
import { createBoss } from './core/jobs/boss.js';
import { LocalObjectStore } from './core/storage/object-store.js';
import { runCustomerExport } from './modules/customers/index.js';
import { expireDueRewards, reconcileTenant, tenantsWithActivity } from './modules/loyalty/index.js';
import { createLogger } from './core/logging/logger.js';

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
