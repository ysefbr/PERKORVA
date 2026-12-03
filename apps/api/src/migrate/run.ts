import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kysely, Migrator, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import type { Logger } from 'pino';
import { createBoss, JOB_SCHEMA, QUEUE_OPTIONS, QUEUES } from '../core/jobs/boss.js';
import { SqlFileMigrationProvider } from './sql-file-provider.js';

/** Walks up from this file to the repository's db/migrations (works from src/ and dist/). */
export function findMigrationsDir(start: string = dirname(fileURLToPath(import.meta.url))): string {
  if (process.env.MIGRATIONS_DIR) return process.env.MIGRATIONS_DIR;
  let dir = start;
  for (;;) {
    const candidate = join(dir, 'db', 'migrations');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('db/migrations not found; set MIGRATIONS_DIR');
    dir = parent;
  }
}

export const MIGRATIONS_DIR = findMigrationsDir();

/**
 * Pre-deploy migration step (plan §27.2), run as lp_owner only:
 *  1. raw-SQL migrations from db/migrations (forward-only);
 *  2. pg-boss schema install/upgrade and queue creation (app processes run with migrate:false);
 *  3. grants so lp_app can use the job schema.
 */
export async function runMigrations(ownerUrl: string, logger: Logger, dir: string = MIGRATIONS_DIR): Promise<void> {
  const pool = new pg.Pool({ connectionString: ownerUrl, max: 2, application_name: 'lp-migrate' });
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(dir), allowUnorderedMigrations: false });
    const { error, results } = await migrator.migrateToLatest();
    for (const r of results ?? []) logger.info({ migration: r.migrationName, status: r.status }, 'migration');
    if (error) throw error;

    const boss = createBoss(ownerUrl, { migrate: true });
    await boss.start();
    // Dead-letter targets first: a queue's deadLetter must already exist.
    const ordered = [...QUEUES].sort((a, b) => Number(!!QUEUE_OPTIONS[a]?.deadLetter) - Number(!!QUEUE_OPTIONS[b]?.deadLetter));
    for (const name of ordered) {
      const options = { name, ...QUEUE_OPTIONS[name] };
      if (!(await boss.getQueue(name))) await boss.createQueue(name, options);
      else if (QUEUE_OPTIONS[name]) await boss.updateQueue(name, options);
    }
    await boss.stop({ graceful: false, wait: true });

    await sql
      .raw(
        `grant usage on schema ${JOB_SCHEMA} to lp_app;
         grant select, insert, update, delete on all tables in schema ${JOB_SCHEMA} to lp_app;
         grant usage, select on all sequences in schema ${JOB_SCHEMA} to lp_app;
         grant execute on all functions in schema ${JOB_SCHEMA} to lp_app;
         -- §5.5: admin-api may SEND jobs (manual payments, reprocessing); it never consumes them (ADR 0012).
         grant usage on schema ${JOB_SCHEMA} to lp_platform;
         grant select on all tables in schema ${JOB_SCHEMA} to lp_platform;
         grant insert on ${JOB_SCHEMA}.job to lp_platform;`,
      )
      .execute(db);
    logger.info('migrations complete');
  } finally {
    await db.destroy();
  }
}
