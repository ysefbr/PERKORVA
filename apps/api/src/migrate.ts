import { loadEnv } from './config/env.js';
import { createLogger } from './core/logging/logger.js';
import { runMigrations } from './migrate/run.js';

const env = loadEnv('migrate');
const logger = createLogger(env.LOG_LEVEL, { service: 'migrate', env: env.APP_ENV });

try {
  await runMigrations(env.DATABASE_URL_OWNER, logger);
  process.exit(0);
} catch (err) {
  logger.fatal({ err }, 'migration failed');
  process.exit(1);
}
