import type { Kysely } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import type { ObjectStore } from '../../core/storage/object-store.js';
import { effectiveEntitlements, hasFeature, isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import type { CustomerDeps, RequestMeta } from './customers.service.js';

/**
 * Customer CSV export (plan §13.7): an async job writes the file to private storage; the download is
 * available for 24 hours. Requires `customers:export` and the `export` entitlement; audited.
 */
const TTL_MS = 24 * 3_600_000;
const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

export async function requestExport(deps: CustomerDeps, t: TenantContext, userId: string, filters: { status?: string | undefined }, meta: RequestMeta) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ exportId: string }>> => {
    const locked = await lockTenant(tx, t.tenantId, 'read');
    if (isOutcome(locked)) return locked;
    if (!hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'export')) return rejected(402, 'FEATURE_NOT_IN_PLAN', { feature: 'export' });
    const pending = await tx
      .selectFrom('customer_exports')
      .select('id')
      .where('tenant_id', '=', t.tenantId)
      .where('status', 'in', ['queued', 'running'])
      .execute();
    if (pending.length >= 2) return rejected(429, 'RATE_LIMITED', { reason: 'exports_in_progress' });
    const id = uuidv7();
    await tx
      .insertInto('customer_exports')
      .values({ id, tenant_id: t.tenantId, requested_by_membership_id: t.membershipId, filters: JSON.stringify(filters) as never })
      .execute();
    await deps.jobs.enqueue(tx, 'customers.export', { tenantId: t.tenantId, exportId: id });
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'customers.export_requested', targetType: 'export', targetId: id, metadata: { filters }, ...meta });
    return ok({ exportId: id }, 202);
  });
}

export async function exportStatus(deps: CustomerDeps, t: TenantContext, userId: string, id: string) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const e = await tx.selectFrom('customer_exports').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!e) return rejected(404, 'EXPORT_NOT_FOUND');
    const expired = e.expires_at !== null && e.expires_at <= now;
    const status = e.status === 'ready' && expired ? 'expired' : e.status;
    return ok({
      id: e.id,
      status,
      rowCount: e.row_count,
      createdAt: e.created_at,
      completedAt: e.completed_at,
      expiresAt: e.expires_at,
      downloadUrl: status === 'ready' ? `/api/v1/t/${t.slug}/exports/${e.id}/download` : null,
    });
  });
}

/** Streams the ready file; audited. In production this becomes a 10-minute signed bucket URL (ADR 0007). */
export async function downloadExport(deps: CustomerDeps, t: TenantContext, userId: string, id: string, meta: RequestMeta): Promise<Outcome<Buffer>> {
  const key = await withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const e = await tx.selectFrom('customer_exports').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!e || e.status !== 'ready' || !e.object_key || (e.expires_at && e.expires_at <= now)) return null;
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'customers.export_downloaded', targetType: 'export', targetId: id, ...meta });
    return e.object_key;
  });
  if (!key) return rejected(404, 'EXPORT_NOT_FOUND');
  const body = await deps.store.get(key);
  return body ? ok(body) : rejected(404, 'EXPORT_NOT_FOUND');
}

/** CSV cell: always quoted; formula-looking values neutralized (CSV injection). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** UTF-8 byte-order mark so spreadsheet apps read Arabic and accented names correctly. */
const BOM = String.fromCharCode(0xfeff);
const HEADER = ['member_code', 'first_name', 'last_name', 'phone', 'email', 'status', 'created_at', 'last_visit_at', 'progress', 'unit_label', 'available_rewards', 'consent_channels'];

/** Worker job `customers.export` (plan §18.6). Runs as lp_app under the tenant's RLS context. */
export async function runCustomerExport(db: Kysely<Database>, store: ObjectStore, job: { tenantId: string; exportId: string }): Promise<void> {
  const ctx = { tenantId: job.tenantId, userId: null, actorType: 'system' as const };
  const claim = await withTenantTx(db, ctx, async (tx) => {
    const e = await tx.selectFrom('customer_exports').selectAll().where('tenant_id', '=', job.tenantId).where('id', '=', job.exportId).forUpdate().executeTakeFirst();
    if (!e || e.status !== 'queued') return null;
    await tx.updateTable('customer_exports').set({ status: 'running' }).where('tenant_id', '=', job.tenantId).where('id', '=', job.exportId).execute();
    return e;
  });
  if (!claim) return;
  try {
    const { csv, rows } = await withTenantTx(
      db,
      ctx,
      async (tx) => {
        let q = tx.selectFrom('customers').selectAll().where('tenant_id', '=', job.tenantId);
        const status = (claim.filters as { status?: 'active' | 'deactivated' | 'anonymized' }).status;
        if (status) q = q.where('status', '=', status);
        const customers = await q.orderBy('created_at').execute();
        const lines = [HEADER.map(csvCell).join(',')];
        for (const c of customers) {
          lines.push(
            [c.member_code, c.first_name, c.last_name, c.phone_e164, c.email, c.status, c.created_at, c.last_visit_at, '', '', 0, c.marketing_channels.join(' ')]
              .map(csvCell)
              .join(','),
          );
        }
        return { csv: `${BOM}${lines.join('\r\n')}\r\n`, rows: customers.length };
      },
      { statementTimeout: '60s' },
    );
    const key = `exports/${job.tenantId}/${job.exportId}.csv`;
    await store.put(key, Buffer.from(csv, 'utf8'), 'text/csv');
    await withTenantTx(db, ctx, async (tx, now) => {
      await tx
        .updateTable('customer_exports')
        .set({ status: 'ready', object_key: key, row_count: rows, completed_at: now, expires_at: new Date(now.getTime() + TTL_MS) })
        .where('tenant_id', '=', job.tenantId)
        .where('id', '=', job.exportId)
        .execute();
    });
  } catch (err) {
    await withTenantTx(db, ctx, (tx) =>
      tx.updateTable('customer_exports').set({ status: 'failed', error: String(err).slice(0, 500) }).where('tenant_id', '=', job.tenantId).where('id', '=', job.exportId).execute(),
    );
    throw err;
  }
}
