import { sql, type Kysely, type Transaction } from 'kysely';
import { ok, rejected, type Outcome, type TenantRole } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { checkLimit, effectiveEntitlements, isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import type { UpdateMemberBody } from './team.schemas.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}
type Tx = Transaction<Database>;

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

/** seats_limit counts active app memberships; roster entries without login do not count (§15.8). */
export const countSeats = (tx: Tx, tenantId: string) => async () =>
  (await tx.selectFrom('tenant_memberships').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', tenantId).where('status', '=', 'active').executeTakeFirstOrThrow()).n;

export async function branchesProblem(tx: Tx, tenantId: string, ids: string[]): Promise<Outcome<never> | null> {
  const unique = [...new Set(ids)];
  if (!unique.length) return null;
  const found = await tx.selectFrom('branches').select('id').where('tenant_id', '=', tenantId).where('status', '=', 'active').where('id', 'in', unique).execute();
  return found.length === unique.length ? null : rejected(404, 'BRANCH_NOT_FOUND', { field: 'branchIds' });
}

export async function replaceBranches(tx: Tx, tenantId: string, membershipId: string, ids: string[]): Promise<void> {
  await tx.deleteFrom('membership_branches').where('tenant_id', '=', tenantId).where('membership_id', '=', membershipId).execute();
  const unique = [...new Set(ids)];
  if (unique.length) {
    await tx.insertInto('membership_branches').values(unique.map((branch_id) => ({ tenant_id: tenantId, membership_id: membershipId, branch_id }))).execute();
  }
}

/** GET /t/{slug}/members (staff:read). Removed members are not listed. */
export function listMembers(db: Kysely<Database>, t: TenantContext, userId: string) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const rows = await tx
      .selectFrom('v_member_profiles')
      .selectAll()
      .where('tenant_id', '=', t.tenantId)
      .where('status', '!=', 'removed')
      .orderBy('display_name')
      .execute();
    const ids = rows.map((r) => r.membership_id);
    const [branches, roster] = ids.length
      ? await Promise.all([
          tx.selectFrom('membership_branches').select(['membership_id', 'branch_id']).where('tenant_id', '=', t.tenantId).where('membership_id', 'in', ids).execute(),
          tx.selectFrom('staff_members').select(['id', 'membership_id']).where('tenant_id', '=', t.tenantId).where('membership_id', 'in', ids).execute(),
        ])
      : [[], []];
    return ok({
      items: rows.map((r) => ({
        id: r.membership_id,
        userId: r.user_id,
        displayName: r.display_name,
        email: r.email,
        role: r.role,
        status: r.status,
        extraPermissions: r.extra_permissions,
        branchIds: branches.filter((b) => b.membership_id === r.membership_id).map((b) => b.branch_id),
        staffMemberId: roster.find((s) => s.membership_id === r.membership_id)?.id ?? null,
        isYou: r.user_id === userId,
      })),
      nextCursor: null,
    });
  });
}

/** Managers manage `staff`-role members only (§6.4 rule 1). */
const mayManage = (actor: TenantContext, targetRole: TenantRole) => actor.role === 'owner' || targetRole === 'staff';

async function otherActiveOwners(tx: Tx, tenantId: string, exceptId: string): Promise<number> {
  const r = await tx
    .selectFrom('tenant_memberships')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('tenant_id', '=', tenantId)
    .where('role', '=', 'owner')
    .where('status', '=', 'active')
    .where('id', '!=', exceptId)
    .executeTakeFirstOrThrow();
  return r.n;
}

/**
 * PATCH /t/{slug}/members/{id} (§19.4). Role and extra permissions need `staff:roles`; changes to or
 * from owner and granting extra permissions need re-authentication (§6.4 rule 2). The tenant row is
 * locked FOR UPDATE so two owners cannot demote each other at once (LAST_OWNER, §6.4 rule 3).
 */
export async function updateMember(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  id: string,
  body: UpdateMemberBody,
  recentReauth: boolean,
  meta: RequestMeta,
) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ id: string }>> => {
    const locked = await lockTenant(tx, t.tenantId, 'operate', 'update');
    if (isOutcome(locked)) return locked;
    const target = await tx.selectFrom('tenant_memberships').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!target || target.status === 'removed') return rejected(404, 'MEMBER_NOT_FOUND');
    if (!mayManage(t, target.role)) return rejected(403, 'FORBIDDEN', { reason: 'manager_scope' });

    const changesRole = body.role !== undefined && body.role !== target.role;
    const changesExtras = body.extraPermissions !== undefined;
    if ((changesRole || changesExtras) && !t.permissions.has('staff:roles')) return rejected(403, 'FORBIDDEN', { missing: ['staff:roles'] });

    const role = body.role ?? target.role;
    const extras = role === 'manager' ? (body.extraPermissions ?? target.extra_permissions) : [];
    if (role !== 'manager' && body.extraPermissions?.length) {
      return rejected(400, 'VALIDATION_FAILED', {
        errors: [{ path: 'extraPermissions', code: 'managers_only', message: 'extra permissions are for managers only' }],
      });
    }
    const grantsExtras = extras.some((p) => !target.extra_permissions.includes(p));
    const touchesOwner = changesRole && (role === 'owner' || target.role === 'owner');
    if ((touchesOwner || grantsExtras) && !recentReauth) return rejected(401, 'REAUTH_REQUIRED');

    const status = body.status ?? target.status;
    if (target.role === 'owner' && target.status === 'active' && (role !== 'owner' || status !== 'active')) {
      if ((await otherActiveOwners(tx, t.tenantId, id)) === 0) return rejected(409, 'LAST_OWNER');
    }
    if (status === 'active' && target.status === 'suspended') {
      const limited = await checkLimit(tx, t.tenantId, 'seats_limit', await effectiveEntitlements(tx, t.tenantId, now), countSeats(tx, t.tenantId));
      if (limited) return limited;
    }
    if (body.branchIds) {
      const problem = await branchesProblem(tx, t.tenantId, body.branchIds);
      if (problem) return problem;
    }

    await tx.updateTable('tenant_memberships').set({ role, status, extra_permissions: extras }).where('tenant_id', '=', t.tenantId).where('id', '=', id).execute();
    if (body.branchIds) await replaceBranches(tx, t.tenantId, id, body.branchIds);
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: changesRole || changesExtras ? 'member.role_changed' : 'member.updated',
      targetType: 'membership',
      targetId: id,
      metadata: {
        before: { role: target.role, status: target.status, extraPermissions: target.extra_permissions },
        after: { role, status, extraPermissions: extras },
        ...(body.branchIds ? { branchIds: body.branchIds } : {}),
      },
      ...meta,
    });
    return ok({ id });
  });
}

/** POST /t/{slug}/members/{id}/remove (staff:manage). History stays; the roster entry is kept. */
export async function removeMember(db: Kysely<Database>, t: TenantContext, userId: string, id: string, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now): Promise<Outcome<null>> => {
    const locked = await lockTenant(tx, t.tenantId, 'operate', 'update');
    if (isOutcome(locked)) return locked;
    const target = await tx.selectFrom('tenant_memberships').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!target || target.status === 'removed') return rejected(404, 'MEMBER_NOT_FOUND');
    if (!mayManage(t, target.role)) return rejected(403, 'FORBIDDEN', { reason: 'manager_scope' });
    if (target.role === 'owner' && target.status === 'active' && (await otherActiveOwners(tx, t.tenantId, id)) === 0) return rejected(409, 'LAST_OWNER');

    await tx
      .updateTable('tenant_memberships')
      .set({ status: 'removed', removed_at: now, extra_permissions: [] })
      .where('tenant_id', '=', t.tenantId)
      .where('id', '=', id)
      .execute();
    await tx.deleteFrom('membership_branches').where('tenant_id', '=', t.tenantId).where('membership_id', '=', id).execute();
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'member.removed',
      targetType: 'membership',
      targetId: id,
      metadata: { role: target.role },
      ...meta,
    });
    return ok(null, 204);
  });
}
