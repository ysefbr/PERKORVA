import type { Kysely, Selectable, Transaction } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { Database, StaffMembersTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import type { CreateStaffMemberBody, UpdateStaffMemberBody } from './team.schemas.js';

/**
 * Staff roster (plan §13.10, DEC-31): people who perform services, login optional. No business needs
 * a roster; roster entries never count as seats.
 */
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}
type Tx = Transaction<Database>;

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

async function views(tx: Tx, tenantId: string, rows: Selectable<StaffMembersTable>[]) {
  if (!rows.length) return [];
  const links = await tx
    .selectFrom('service_staff')
    .select(['staff_member_id', 'service_id'])
    .where('tenant_id', '=', tenantId)
    .where('staff_member_id', 'in', rows.map((r) => r.id))
    .execute();
  return rows.map((r) => ({
    id: r.id,
    displayName: r.display_name,
    title: r.title,
    membershipId: r.membership_id,
    status: r.status,
    displayOrder: r.display_order,
    serviceIds: links.filter((l) => l.staff_member_id === r.id).map((l) => l.service_id),
  }));
}
export type StaffMemberView = Awaited<ReturnType<typeof views>>[number];

export function listRoster(db: Kysely<Database>, t: TenantContext, userId: string, status?: 'active' | 'inactive') {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    let q = tx.selectFrom('staff_members').selectAll().where('tenant_id', '=', t.tenantId);
    if (status) q = q.where('status', '=', status);
    const rows = await q.orderBy('display_order').orderBy('display_name').execute();
    return ok({ items: await views(tx, t.tenantId, rows), nextCursor: null });
  });
}

async function membershipProblem(tx: Tx, tenantId: string, membershipId: string | null | undefined, exceptStaffId?: string): Promise<Outcome<never> | null> {
  if (!membershipId) return null;
  const m = await tx.selectFrom('tenant_memberships').select('status').where('tenant_id', '=', tenantId).where('id', '=', membershipId).executeTakeFirst();
  if (!m || m.status === 'removed') return rejected(404, 'MEMBER_NOT_FOUND');
  let q = tx.selectFrom('staff_members').select('id').where('tenant_id', '=', tenantId).where('membership_id', '=', membershipId);
  if (exceptStaffId) q = q.where('id', '!=', exceptStaffId);
  if (await q.executeTakeFirst()) return rejected(409, 'MEMBERSHIP_ALREADY_LINKED');
  return null;
}

async function servicesProblem(tx: Tx, tenantId: string, ids: string[] | undefined): Promise<Outcome<never> | null> {
  if (!ids?.length) return null;
  const unique = [...new Set(ids)];
  const found = await tx.selectFrom('services').select('id').where('tenant_id', '=', tenantId).where('id', 'in', unique).execute();
  return found.length === unique.length ? null : rejected(422, 'SERVICE_INVALID', { field: 'serviceIds' });
}

async function replaceServices(tx: Tx, tenantId: string, staffId: string, ids: string[]): Promise<void> {
  await tx.deleteFrom('service_staff').where('tenant_id', '=', tenantId).where('staff_member_id', '=', staffId).execute();
  const unique = [...new Set(ids)];
  if (unique.length) {
    await tx.insertInto('service_staff').values(unique.map((service_id) => ({ tenant_id: tenantId, service_id, staff_member_id: staffId }))).execute();
  }
}

async function mapLinkRace<T>(run: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await run();
  } catch (err) {
    if (uniqueViolation(err) === 'staff_members_membership') return rejected(409, 'MEMBERSHIP_ALREADY_LINKED');
    throw err;
  }
}

export function createStaffMember(db: Kysely<Database>, t: TenantContext, userId: string, body: CreateStaffMemberBody, meta: RequestMeta) {
  return mapLinkRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx): Promise<Outcome<{ staffMember: StaffMemberView }>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const problem = (await membershipProblem(tx, t.tenantId, body.membershipId)) ?? (await servicesProblem(tx, t.tenantId, body.serviceIds));
      if (problem) return problem;
      const row = await tx
        .insertInto('staff_members')
        .values({
          id: uuidv7(),
          tenant_id: t.tenantId,
          display_name: body.displayName,
          title: body.title ?? null,
          membership_id: body.membershipId ?? null,
          status: body.status ?? 'active',
          display_order: body.displayOrder ?? 0,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      if (body.serviceIds) await replaceServices(tx, t.tenantId, row.id, body.serviceIds);
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'staff_member.created', targetType: 'staff_member', targetId: row.id, ...meta });
      const [view] = await views(tx, t.tenantId, [row]);
      return ok({ staffMember: view! }, 201);
    }),
  );
}

export function updateStaffMember(db: Kysely<Database>, t: TenantContext, userId: string, id: string, body: UpdateStaffMemberBody, meta: RequestMeta) {
  return mapLinkRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx): Promise<Outcome<{ staffMember: StaffMemberView }>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const current = await tx.selectFrom('staff_members').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!current) return rejected(404, 'STAFF_MEMBER_NOT_FOUND');
      const problem = (await membershipProblem(tx, t.tenantId, body.membershipId, id)) ?? (await servicesProblem(tx, t.tenantId, body.serviceIds));
      if (problem) return problem;
      const row = await tx
        .updateTable('staff_members')
        .set({
          ...(body.displayName !== undefined ? { display_name: body.displayName } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.membershipId !== undefined ? { membership_id: body.membershipId } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.displayOrder !== undefined ? { display_order: body.displayOrder } : {}),
        })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
      if (body.serviceIds) await replaceServices(tx, t.tenantId, id, body.serviceIds);
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'staff_member.updated',
        targetType: 'staff_member',
        targetId: id,
        metadata: { fields: Object.keys(body).sort() },
        ...meta,
      });
      const [view] = await views(tx, t.tenantId, [row]);
      return ok({ staffMember: view! });
    }),
  );
}
