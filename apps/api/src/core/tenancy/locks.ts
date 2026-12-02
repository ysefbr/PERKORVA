import { sql, type Transaction } from 'kysely';
import { rejected, type Outcome, type StatusPolicy, type TenantStatus } from '@lp/contracts';
import type { Database } from '../db/schema.js';
import { statusAllows } from './context.js';

/**
 * L1 (plan §10.2): the tenant row. KEY SHARE for writes that depend on the status; UPDATE for status
 * transitions and owner changes. Returns a rejection when the locked status violates `policy`.
 */
export async function lockTenant(
  tx: Transaction<Database>,
  tenantId: string,
  policy: StatusPolicy,
  mode: 'key share' | 'update' = 'key share',
): Promise<{ status: TenantStatus } | Outcome<never>> {
  const q = tx.selectFrom('tenants').select('status').where('id', '=', tenantId);
  const row = await (mode === 'update' ? q.forUpdate() : q.forKeyShare()).executeTakeFirst();
  if (!row) return rejected(404, 'TENANT_NOT_FOUND');
  if (!statusAllows(policy, row.status)) return rejected(403, 'TENANT_STATUS_BLOCKED', { tenantStatus: row.status, policy });
  return { status: row.status };
}

export const isOutcome = (v: unknown): v is Outcome<never> =>
  typeof v === 'object' && v !== null && 'kind' in v && (v as { kind: unknown }).kind === 'rejected';

/** L1c: per-tenant, per-metric exclusive advisory lock, taken in alphabetical metric order (§10.2). */
export async function lockLimit(tx: Transaction<Database>, tenantId: string, metric: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`limit:${metric}:${tenantId}`}, 0))`.execute(tx);
}
