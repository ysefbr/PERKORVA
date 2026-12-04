import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema.js';

export interface DbHandle {
  db: Kysely<Database>;
  pool: pg.Pool;
  close(): Promise<void>;
}

/** One pool per database role (plan §3.1: lp_app for api/worker, lp_platform for admin-api only). */
export function createDb(
  connectionString: string,
  options: { max?: number; applicationName?: string; onIdleError?: (err: Error) => void } = {},
): DbHandle {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    application_name: options.applicationName ?? 'lp',
  });
  // An idle client whose server connection ends (restart, failover, admin termination) emits 'error' on
  // the pool. Without a listener that is an uncaught exception and every replica would exit at once
  // (found in the P13 drill). The pool drops the broken client; the next query opens a new connection.
  pool.on('error', options.onIdleError ?? (() => undefined));
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
  return {
    db,
    pool,
    close: async () => {
      await db.destroy(); // also ends the pool
    },
  };
}
