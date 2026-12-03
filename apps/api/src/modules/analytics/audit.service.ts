import { sql, type Kysely } from 'kysely';
import { ok } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import type { TenantContext } from '../../core/tenancy/index.js';

/**
 * GET /t/{slug}/audit (audit:read, B-18): the tenant's audit trail, newest first, under RLS. `action`
 * is an exact action or a group prefix ("visit" → visit.*). Actor names come from the member
 * profiles; customer targets carry the customer's display name for the timeline.
 */
export interface AuditQuery {
  action?: string | undefined;
  actorId?: string | undefined;
  targetId?: string | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  cursor?: string | undefined;
  limit: number;
}

export function auditTrail(db: Kysely<Database>, t: TenantContext, userId: string, q: AuditQuery) {
  return withTenantTx(db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx) => {
    let query = tx
      .selectFrom('audit_logs as a')
      .leftJoin('v_member_profiles as m', (j) => j.onRef('m.tenant_id', '=', 'a.tenant_id').onRef('m.membership_id', '=', 'a.actor_membership_id'))
      .select(['a.id', 'a.created_at', 'a.action', 'a.actor_type', 'a.actor_membership_id', 'a.target_type', 'a.target_id', 'a.reason', 'a.metadata', 'm.display_name as actor_name'])
      .where('a.tenant_id', '=', t.tenantId);
    if (q.action) query = q.action.includes('.') ? query.where('a.action', '=', q.action) : query.where('a.action', 'like', `${q.action}.%`);
    if (q.actorId) query = query.where('a.actor_membership_id', '=', q.actorId);
    if (q.targetId) query = query.where('a.target_id', '=', q.targetId);
    if (q.from) query = query.where('a.created_at', '>=', q.from);
    if (q.to) query = query.where('a.created_at', '<', q.to);
    if (q.cursor) {
      const [at, id] = Buffer.from(q.cursor, 'base64url').toString().split('|');
      if (at && id && /^[0-9a-f-]{36}$/i.test(id)) query = query.where(sql<boolean>`(a.created_at, a.id) < (${new Date(at)}, ${id}::uuid)`);
    }
    const rows = await query.orderBy('a.created_at', 'desc').orderBy('a.id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const customerIds = [...new Set(page.filter((r) => r.target_type === 'customer' && r.target_id).map((r) => r.target_id!))];
    const customers = customerIds.length
      ? await tx.selectFrom('customers').select(['id', 'first_name', 'last_name', 'status']).where('tenant_id', '=', t.tenantId).where('id', 'in', customerIds).execute()
      : [];
    const last = page.at(-1);
    return ok({
      items: page.map((r) => {
        const c = customers.find((x) => x.id === r.target_id);
        return {
          id: r.id,
          at: r.created_at,
          action: r.action,
          actorType: r.actor_type,
          actorMembershipId: r.actor_membership_id,
          actorName: r.actor_name,
          targetType: r.target_type,
          targetId: r.target_id,
          targetName: c ? (c.status === 'anonymized' ? null : [c.first_name, c.last_name].filter(Boolean).join(' ')) : null,
          reason: r.reason,
          metadata: r.metadata,
        };
      }),
      nextCursor: rows.length > q.limit && last ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url') : null,
    });
  });
}
