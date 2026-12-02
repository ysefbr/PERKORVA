import { sql } from 'kysely';
import { loadEnv } from './config/env.js';
import { buildApp, type Surface } from './app.js';
import { createDb } from './core/db/pool.js';
import { createLogger } from './core/logging/logger.js';

const surface: Surface = process.env.SURFACE === 'platform' ? 'platform' : 'tenant';

const env = surface === 'platform' ? loadEnv('api-platform') : loadEnv('api-tenant');
const connectionString = 'DATABASE_URL_PLATFORM' in env ? env.DATABASE_URL_PLATFORM : env.DATABASE_URL_APP;

const logger = createLogger(env.LOG_LEVEL, { service: surface === 'platform' ? 'admin-api' : 'api', env: env.APP_ENV });
const handle = createDb(connectionString, { applicationName: surface === 'platform' ? 'lp-admin-api' : 'lp-api' });
const app = buildApp({
  surface,
  logger,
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
