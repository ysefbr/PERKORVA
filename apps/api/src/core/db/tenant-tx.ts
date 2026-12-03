import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from './schema.js';
import { clock } from './clock.js';
import { retryTransient, type RetryOptions } from './retry.js';

export type ActorType = 'user' | 'system' | 'customer' | 'platform';

export interface TenantTxContext {
  tenantId: string;
  userId: string | null;
  actorType: ActorType;
}

export interface TxOptions extends RetryOptions {
  /** statement_timeout: 10s for the API (default), 60s for the worker (plan §10.1). */
  statementTimeout?: '10s' | '60s';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in one transaction with a TRANSACTION-LOCAL tenant context (plan §5.3). Every
 * set_config(..., true) disappears at COMMIT/ROLLBACK, so a pooled connection can never carry a
 * tenant into the next transaction. Transient failures re-run the whole transaction (§10.4).
 */
export async function withTenantTx<T>(
  db: Kysely<Database>,
  ctx: TenantTxContext,
  fn: (tx: Transaction<Database>, now: Date) => Promise<T>,
  options: TxOptions = {},
): Promise<T> {
  if (!UUID.test(ctx.tenantId)) throw new TypeError('withTenantTx: tenantId must be a UUID');
  if (ctx.userId !== null && !UUID.test(ctx.userId)) throw new TypeError('withTenantTx: userId must be a UUID or null');
  const statementTimeout = options.statementTimeout ?? '10s';
  return retryTransient(
    () =>
      db.transaction().execute(async (tx) => {
        const { rows } = await sql<{ now: Date }>`
          select set_config('app.tenant_id',  ${ctx.tenantId},      true),
                 set_config('app.user_id',    ${ctx.userId ?? ''},  true),
                 set_config('app.actor_type', ${ctx.actorType},     true),
                 set_config('lock_timeout',      '3s',              true),
                 set_config('statement_timeout', ${statementTimeout}, true),
                 now() as now`.execute(tx);
        const now = clock.override ?? rows[0]!.now;
        return fn(tx, now);
      }),
    options,
  );
}
