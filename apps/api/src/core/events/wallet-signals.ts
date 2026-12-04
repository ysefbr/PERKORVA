import { sql, type Transaction } from 'kysely';
import type { Database } from '../db/schema.js';
import type { JobQueue } from '../jobs/boss.js';

/**
 * Wallet change signals (plan §18.1, §18.7, D-13). Domain modules (loyalty, customers, tenants…) call
 * these INSIDE their own transaction; they never import the wallet module. A signal is a job written
 * through the caller's connection, so a rolled-back write never emits one. Nothing is enqueued when
 * the customer or tenant has no active pass, so businesses without wallets pay one indexed lookup.
 *
 * The queue is set once per process at boot (API, worker); without one (e.g. admin-api, scripts) the
 * signals are no-ops and the nightly reconciliation catches up (§18.12).
 */
type Tx = Transaction<Database>;
let queue: JobQueue | null = null;

/** The process's signal queue (also used by notification signals). */
export const signalQueue = (): JobQueue | null => queue;

/** Returns a function restoring the previous queue (tests). */
export function setWalletSignalQueue(q: JobQueue | null): () => void {
  const previous = queue;
  queue = q;
  return () => {
    if (queue === q) queue = previous;
  };
}

export type RevokeReason = 'customer_deactivated' | 'customer_anonymized' | 'tenant_archived' | 'reissued';

/** Progress, rewards, QR or first name of one customer may have changed. */
export async function walletCustomerChanged(tx: Tx, tenantId: string, customerId: string): Promise<void> {
  if (!queue) return;
  const has = await tx
    .selectFrom('wallet_passes')
    .select('id')
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('status', '=', 'active')
    .limit(1)
    .executeTakeFirst();
  if (has) await queue.enqueue(tx, 'wallet.customer_changed', { queue: 'wallet.customer_changed', tenantId, customerId }, { singletonKey: `${tenantId}:${customerId}` });
}

/** Business name, branding, locations, labels, program or tenant status may have changed. */
export async function walletTenantChanged(tx: Tx, tenantId: string): Promise<void> {
  if (!queue) return;
  const has = await tx.selectFrom('wallet_passes').select('id').where('tenant_id', '=', tenantId).where('status', '=', 'active').limit(1).executeTakeFirst();
  if (has) await queue.enqueue(tx, 'wallet.tenant_changed', { queue: 'wallet.tenant_changed', tenantId }, { singletonKey: tenantId });
}

/**
 * §18.5: deactivation or anonymization revokes the customer's active passes in the caller's
 * transaction (lock order L6: after the credentials) and queues their invalidation (Apple voided
 * pass + push, Google INACTIVE). Runs even without a queue; reconciliation then sends invalidations.
 */
export async function revokeCustomerPasses(tx: Tx, tenantId: string, customerId: string, reason: RevokeReason, now: Date): Promise<number> {
  const rows = await tx
    .updateTable('wallet_passes')
    .set({
      status: 'revoked',
      revoked_at: now,
      revoked_reason: reason,
      content_version: sql`content_version + 1`,
      last_updated_at: sql`clock_timestamp()`,
    })
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('status', '=', 'active')
    .returning(['id'])
    .execute();
  for (const r of rows) await queue?.enqueue(tx, 'wallet.invalidate', { queue: 'wallet.invalidate', tenantId, passId: r.id }, { singletonKey: r.id });
  return rows.length;
}
