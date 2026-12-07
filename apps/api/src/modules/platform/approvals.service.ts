import { sql } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { pctx, platformAudit, type Actor, type PlatformDeps } from './common.js';

/**
 * Two-person approvals and the tenant purge (plan §8, §19.11, A-14). The requester can never approve
 * (also a CHECK constraint); approvals expire after 24 hours; the purge itself runs in the
 * `purge_tenant_operational_data` definer function, which re-checks everything.
 */
const TTL_MS = 24 * 3_600_000;

async function purgeAfterDays(deps: PlatformDeps): Promise<number> {
  const row = await deps.db.selectFrom('platform_settings').select('value').where('key', '=', 'lifecycle.archive_to_purge_days').executeTakeFirst();
  return typeof row?.value === 'number' ? row.value : 90;
}

/** Marks pending approvals past their expiry as expired (lazy, idempotent). */
async function expireOld(deps: PlatformDeps): Promise<void> {
  await deps.db.updateTable('platform_approvals').set({ status: 'expired' }).where('status', '=', 'pending').where('expires_at', '<=', sql<Date>`now()`).execute();
}

export async function requestApproval(deps: PlatformDeps, actor: Actor, body: { action: 'tenant_purge'; targetTenantId: string; reason: string }): Promise<Outcome<unknown>> {
  await expireOld(deps);
  const t = await deps.db.selectFrom('tenants').select(['id', 'status', 'archived_at', 'purged_at']).where('id', '=', body.targetTenantId).executeTakeFirst();
  if (!t) return rejected(404, 'TENANT_NOT_FOUND');
  if (t.status !== 'archived' || t.purged_at) return rejected(409, 'PURGE_NOT_ALLOWED', { status: t.status, purged: t.purged_at !== null });
  try {
    return await deps.db.transaction().execute(async (tx) => {
      const id = uuidv7();
      const expiresAt = new Date(Date.now() + TTL_MS);
      await tx.insertInto('platform_approvals').values({ id, action: body.action, target_tenant_id: t.id, reason: body.reason, requested_by: actor.userId, expires_at: expiresAt }).execute();
      await platformAudit(tx, actor, { tenantId: t.id, action: 'platform.approval_requested', targetType: 'approval', targetId: id, reason: body.reason, metadata: { action: body.action } });
      return ok({ id, expiresAt }, 201);
    });
  } catch (err) {
    if (uniqueViolation(err) === 'platform_approvals_one_open') return rejected(409, 'APPROVAL_NOT_USABLE', { reason: 'already_open' });
    throw err;
  }
}

export async function listApprovals(deps: PlatformDeps, q: { status?: string | undefined }) {
  await expireOld(deps);
  let query = deps.db
    .selectFrom('platform_approvals as a')
    .innerJoin('tenants as t', 't.id', 'a.target_tenant_id')
    .innerJoin('users as r', 'r.id', 'a.requested_by')
    .leftJoin('users as ap', 'ap.id', 'a.approved_by')
    .leftJoin('users as rj', 'rj.id', 'a.rejected_by')
    .select(['a.id', 'a.action', 'a.reason', 'a.status', 'a.expires_at', 'a.decided_at', 'a.executed_at', 'a.created_at', 'a.requested_by', 't.id as tenant_id', 't.name as tenant_name', 't.slug', 't.archived_at', 'r.email as requester', 'ap.email as approver', 'rj.email as rejecter']);
  if (q.status) query = query.where('a.status', '=', q.status as never);
  const rows = await query.orderBy('a.created_at', 'desc').limit(200).execute();
  const days = await purgeAfterDays(deps);
  return ok({
    purgeAfterDays: days,
    items: rows.map((a) => ({
      id: a.id,
      action: a.action,
      reason: a.reason,
      status: a.status,
      expiresAt: a.expires_at,
      decidedAt: a.decided_at,
      executedAt: a.executed_at,
      createdAt: a.created_at,
      requestedBy: { id: a.requested_by, email: a.requester },
      approvedBy: a.approver,
      rejectedBy: a.rejecter,
      tenant: { id: a.tenant_id, name: a.tenant_name, slug: a.slug, archivedAt: a.archived_at, purgeAllowedFrom: a.archived_at ? new Date(a.archived_at.getTime() + days * 86_400_000) : null },
    })),
  });
}

export async function decide(deps: PlatformDeps, actor: Actor, id: string, decision: 'approve' | 'reject'): Promise<Outcome<unknown>> {
  await expireOld(deps);
  return deps.db.transaction().execute(async (tx) => {
    const a = await tx.selectFrom('platform_approvals').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
    if (!a) return rejected(404, 'APPROVAL_NOT_FOUND');
    if (a.status !== 'pending') return rejected(409, 'APPROVAL_NOT_USABLE', { status: a.status });
    if (a.requested_by === actor.userId) return rejected(403, 'SELF_APPROVAL_FORBIDDEN');
    await tx
      .updateTable('platform_approvals')
      .set(decision === 'approve' ? { status: 'approved', approved_by: actor.userId, decided_at: sql<Date>`now()` } : { status: 'rejected', rejected_by: actor.userId, decided_at: sql<Date>`now()` })
      .where('id', '=', id)
      .execute();
    await platformAudit(tx, actor, { tenantId: a.target_tenant_id, action: decision === 'approve' ? 'platform.approval_approved' : 'platform.approval_rejected', targetType: 'approval', targetId: id, metadata: { action: a.action } });
    return ok({ id, status: decision === 'approve' ? 'approved' : 'rejected' });
  });
}

/** POST /platform/tenants/{id}/purge (TOTP): 202 once the operational data is deleted. */
export async function purgeTenant(deps: PlatformDeps, actor: Actor, tenantId: string, approvalId: string): Promise<Outcome<unknown>> {
  await expireOld(deps);
  const [t, a, days] = await Promise.all([
    deps.db.selectFrom('tenants').select(['id', 'status', 'archived_at', 'purged_at']).where('id', '=', tenantId).executeTakeFirst(),
    deps.db.selectFrom('platform_approvals').selectAll().where('id', '=', approvalId).executeTakeFirst(),
    purgeAfterDays(deps),
  ]);
  if (!t) return rejected(404, 'TENANT_NOT_FOUND');
  if (!a || a.target_tenant_id !== tenantId || a.action !== 'tenant_purge') return rejected(404, 'APPROVAL_NOT_FOUND');
  if (a.status !== 'approved') return rejected(409, 'APPROVAL_NOT_USABLE', { status: a.status });
  const allowedFrom = t.archived_at ? new Date(t.archived_at.getTime() + days * 86_400_000) : null;
  if (t.status !== 'archived' || t.purged_at || !allowedFrom || allowedFrom > new Date()) {
    return rejected(409, 'PURGE_NOT_ALLOWED', { status: t.status, purged: t.purged_at !== null, purgeAllowedFrom: allowedFrom });
  }
  const exportKeys = (
    await deps.db
      .selectFrom('customer_exports')
      .select('object_key')
      .where('tenant_id', '=', tenantId)
      .where('object_key', 'is not', null)
      .execute()
  )
    .map((r) => r.object_key)
    .filter((k): k is string => !!k);

  const outcome = await withTenantTx(deps.db, pctx(tenantId, actor.userId), async (tx) => {
    const { rows } = await sql<{ counts: Record<string, number> }>`select purge_tenant_operational_data(${tenantId}::uuid, ${approvalId}::uuid, ${actor.userId}::uuid) as counts`.execute(tx);
    await platformAudit(tx, actor, { tenantId, action: 'platform.tenant_purged', targetType: 'tenant', targetId: tenantId, reason: a.reason, metadata: { approvalId, requestedBy: a.requested_by, approvedBy: a.approved_by, deleted: rows[0]?.counts ?? {} } });
    return ok({ tenantId, purged: true, deleted: rows[0]?.counts ?? {} }, 202);
  });
  if (deps.store) {
    await Promise.allSettled([deps.store.delete(`logos/${tenantId}/logo`), ...exportKeys.map((k) => deps.store!.delete(k))]);
  }
  return outcome;
}
