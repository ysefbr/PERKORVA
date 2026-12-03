import { sql, type Kysely, type Selectable, type Transaction, type Updateable } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { BranchesTable, Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { checkLimit, effectiveEntitlements, isOutcome, lockLimit, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import type { CreateBranchBody, UpdateBranchBody } from './branches.schemas.js';
import { walletTenantChanged } from '../../core/events/wallet-signals.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const toView = (b: Selectable<BranchesTable>) => ({
  id: b.id,
  name: b.name,
  address: b.address,
  phone: b.phone_e164,
  latitude: b.latitude === null ? null : Number(b.latitude),
  longitude: b.longitude === null ? null : Number(b.longitude),
  openingHours: b.opening_hours,
  status: b.status,
});
export type BranchView = ReturnType<typeof toView>;

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

export const countActiveBranches = (tx: Transaction<Database>, tenantId: string) => async () =>
  (await tx.selectFrom('branches').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', tenantId).where('status', '=', 'active').executeTakeFirstOrThrow()).n;

async function nameTaken(tx: Transaction<Database>, tenantId: string, name: string, exceptId?: string): Promise<boolean> {
  let q = tx.selectFrom('branches').select('id').where('tenant_id', '=', tenantId).where('name', '=', name);
  if (exceptId) q = q.where('id', '!=', exceptId);
  return (await q.executeTakeFirst()) !== undefined;
}

/** A concurrent insert can still win the unique race after the pre-check: map it to the same code. */
async function mapNameRace<T>(run: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await run();
  } catch (err) {
    if (uniqueViolation(err) === 'branches_tenant_id_name_key') return rejected(409, 'NAME_TAKEN', { field: 'name' });
    throw err;
  }
}

export async function listBranches(db: Kysely<Database>, t: TenantContext, userId: string) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const rows = await tx.selectFrom('branches').selectAll().where('tenant_id', '=', t.tenantId).orderBy('created_at').execute();
    return ok({ items: rows.map(toView), nextCursor: null });
  });
}

/** POST /t/{slug}/branches: branches_limit under the L1c lock (plan §15.8), NAME_TAKEN per tenant. */
export function createBranch(db: Kysely<Database>, t: TenantContext, userId: string, body: CreateBranchBody, meta: RequestMeta): Promise<Outcome<{ branch: BranchView }>> {
  return mapNameRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const limited = await checkLimit(tx, t.tenantId, 'branches_limit', await effectiveEntitlements(tx, t.tenantId, now), countActiveBranches(tx, t.tenantId));
      if (limited) return limited;
      if (await nameTaken(tx, t.tenantId, body.name)) return rejected(409, 'NAME_TAKEN', { field: 'name' });

      const branch = await tx
        .insertInto('branches')
        .values({
          id: uuidv7(),
          tenant_id: t.tenantId,
          name: body.name,
          address: body.address ?? null,
          phone_e164: body.phone ?? null,
          latitude: body.latitude?.toString() ?? null,
          longitude: body.longitude?.toString() ?? null,
          opening_hours: body.openingHours ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'branch.created',
        targetType: 'branch',
        targetId: branch.id,
        ...meta,
      });
      await walletTenantChanged(tx, t.tenantId); // pass locations
      return ok({ branch: toView(branch) }, 201);
    }),
  );
}

/**
 * PATCH /t/{slug}/branches/{id}. Re-opening a closed branch counts against branches_limit; closing
 * the last active branch is refused (a business always has somewhere to record visits).
 */
export function updateBranch(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  id: string,
  body: UpdateBranchBody,
  meta: RequestMeta,
): Promise<Outcome<{ branch: BranchView }>> {
  return mapNameRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
      const locked = await lockTenant(tx, t.tenantId, 'configure');
      if (isOutcome(locked)) return locked;
      const current = await tx.selectFrom('branches').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!current) return rejected(404, 'BRANCH_NOT_FOUND');

      if (body.status === 'active' && current.status === 'closed') {
        const limited = await checkLimit(tx, t.tenantId, 'branches_limit', await effectiveEntitlements(tx, t.tenantId, now), countActiveBranches(tx, t.tenantId));
        if (limited) return limited;
      }
      if (body.status === 'closed' && current.status === 'active') {
        await lockLimit(tx, t.tenantId, 'branches_limit');
        if ((await countActiveBranches(tx, t.tenantId)()) <= 1) return rejected(409, 'INVALID_TRANSITION', { reason: 'last_active_branch' });
      }
      if (body.name !== undefined && (await nameTaken(tx, t.tenantId, body.name, id))) return rejected(409, 'NAME_TAKEN', { field: 'name' });

      const set: Updateable<BranchesTable> = {};
      if (body.name !== undefined) set.name = body.name;
      if (body.address !== undefined) set.address = body.address;
      if (body.phone !== undefined) set.phone_e164 = body.phone;
      if (body.latitude !== undefined) set.latitude = body.latitude?.toString() ?? null;
      if (body.longitude !== undefined) set.longitude = body.longitude?.toString() ?? null;
      if (body.openingHours !== undefined) set.opening_hours = body.openingHours;
      if (body.status !== undefined) set.status = body.status;

      const branch = await tx.updateTable('branches').set(set).where('tenant_id', '=', t.tenantId).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'branch.updated',
        targetType: 'branch',
        targetId: id,
        metadata: { fields: Object.keys(body).sort() },
        ...meta,
      });
      await walletTenantChanged(tx, t.tenantId); // pass locations
      return ok({ branch: toView(branch) });
    }),
  );
}
