import { sql, type Kysely } from 'kysely';
import { recordAudit } from '../../core/audit/audit.js';
import { deriveQrToken, hashToken, type TokenKeys } from '../../core/crypto/tokens.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { walletCustomerChanged } from '../../core/events/wallet-signals.js';
import { issueCredentials, revokeCredentials } from './credentials.js';

/**
 * Key rotation for customer QR credentials (plan §12.4, runbook docs/runbooks/key-rotation.md).
 *  - QR derivation key rotated: per tenant, in batches of 200 customers, issue a new QR credential and
 *    revoke the old one (`key_rotation`), then signal wallet updates. Cards show the new QR at the next
 *    online load; cached old QRs stop resolving.
 *  - Token pepper rotated: QR tokens can be re-derived, so their hashes are recomputed with the current
 *    pepper (the QR value does not change). Card links migrate lazily when used (card.service).
 * Idempotent: each run picks up what is still on an old version.
 */
export interface RotationDeps {
  db: Kysely<Database>;
  tokens: TokenKeys;
}

const BATCH = 200;
const system = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

export async function tenantsWithStaleCredentials(deps: RotationDeps): Promise<string[]> {
  const { rows } = await sql<{ id: string }>`select t as id from tenants_with_stale_credentials(${deps.tokens.pepperVersion}, ${deps.tokens.qrVersion}) t`.execute(deps.db);
  return rows.map((r) => r.id);
}

export async function rotateTenantCredentials(deps: RotationDeps, tenantId: string, batch = BATCH): Promise<{ reissued: number; rehashed: number }> {
  const out = { reissued: 0, rehashed: 0 };
  const credDeps = { tokens: deps.tokens, cardAppUrl: '' };
  // 1. New QR derivation key: re-issue (new credential id → new QR value).
  for (;;) {
    const n = await withTenantTx(deps.db, system(tenantId), async (tx, now) => {
      const stale = await tx
        .selectFrom('customer_credentials')
        .select('customer_id')
        .distinct()
        .where('tenant_id', '=', tenantId)
        .where('kind', '=', 'qr')
        .where('status', '=', 'active')
        .where((w) => w.or([w('derivation_key_version', 'is', null), w('derivation_key_version', '!=', deps.tokens.qrVersion)]))
        .orderBy('customer_id')
        .limit(batch)
        .execute();
      for (const { customer_id } of stale) {
        // L2: the customer row, as every credential change (§12.3, lock hierarchy).
        await tx.selectFrom('customers').select('id').where('tenant_id', '=', tenantId).where('id', '=', customer_id).forNoKeyUpdate().executeTakeFirst();
        await revokeCredentials(tx, tenantId, customer_id, ['qr'], 'key_rotation', null, now);
        await issueCredentials(tx, credDeps, tenantId, customer_id, null, ['qr']);
        await walletCustomerChanged(tx, tenantId, customer_id);
      }
      if (stale.length) {
        await recordAudit(tx, { tenantId, actorType: 'system', action: 'security.qr_credentials_rotated', metadata: { customers: stale.length, qrKeyVersion: deps.tokens.qrVersion } });
      }
      return stale.length;
    });
    out.reissued += n;
    if (n < batch) break;
  }
  // 2. New pepper: re-hash QR credentials still hashed with an older pepper (value unchanged).
  for (;;) {
    const n = await withTenantTx(deps.db, system(tenantId), async (tx) => {
      const rows = await tx
        .selectFrom('customer_credentials')
        .select(['id', 'derivation_key_version'])
        .where('tenant_id', '=', tenantId)
        .where('kind', '=', 'qr')
        .where('status', '=', 'active')
        .where('hash_key_version', '!=', deps.tokens.pepperVersion)
        .orderBy('id')
        .limit(batch * 5)
        .forNoKeyUpdate()
        .execute();
      for (const r of rows) {
        const token = deriveQrToken(deps.tokens, r.id, r.derivation_key_version ?? deps.tokens.qrVersion);
        await tx
          .updateTable('customer_credentials')
          .set({ token_hash: hashToken(deps.tokens, 'qr', token), hash_key_version: deps.tokens.pepperVersion })
          .where('tenant_id', '=', tenantId)
          .where('id', '=', r.id)
          .execute();
      }
      return rows.length;
    });
    out.rehashed += n;
    if (n < batch * 5) break;
  }
  return out;
}
