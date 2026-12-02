import { sql, type Kysely, type Transaction } from 'kysely';
import { clock } from './clock.js';
import type { Database } from './schema.js';
import { retryTransient } from './retry.js';

/**
 * Transaction for the global identity tables (users, sessions, auth tokens, …) — no tenant context
 * (plan §5.3). Only core/auth and modules/auth (and the platform auth routes) may use it.
 */
export function withIdentityTx<T>(
  db: Kysely<Database>,
  fn: (tx: Transaction<Database>, now: Date) => Promise<T>,
): Promise<T> {
  return retryTransient(() =>
    db.transaction().execute(async (tx) => {
      const { rows } = await sql<{ now: Date }>`
        select set_config('lock_timeout', '3s', true),
               set_config('statement_timeout', '10s', true),
               now() as now`.execute(tx);
      return fn(tx, clock.override ?? rows[0]!.now);
    }),
  );
}
