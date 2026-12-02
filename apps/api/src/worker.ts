import { loadEnv } from './config/env.js';
import { createBoss } from './core/jobs/boss.js';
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
logger.info('worker started');

const shutdown = async (signal: string) => {
  logger.info({ signal }, 'worker stopping');
  await boss.stop({ graceful: true, timeout: 10_000 });
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
