import { sql, type Selectable } from 'kysely';
import { ok, pickLocalized, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { randomToken, sha256 } from '../../core/crypto/crypto.js';
import type { InvitationsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { tokenLink } from '../../core/email/email.js';
import { uuidv7 } from '../../core/ids.js';
import { checkLimit, effectiveEntitlements, isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { createInvitedUser, type AuthDeps } from '../auth/auth.service.js';
import { branchesProblem, countSeats, replaceBranches } from './members.service.js';
import type { AcceptInvitationBody, CreateInvitationBody } from './team.schemas.js';

/** Invitations (plan §19.3 accept, §19.4 manage). Tokens: 256-bit, stored as SHA-256, 7-day validity. */
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const TTL_MS = 7 * 86_400_000;
const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

const view = (i: Selectable<InvitationsTable>, now: Date) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  branchIds: i.branch_ids,
  createStaffProfile: i.create_staff_profile,
  status: i.status === 'pending' && i.expires_at <= now ? ('expired' as const) : i.status,
  expiresAt: i.expires_at,
  createdAt: i.created_at,
});

async function sendInvitation(deps: AuthDeps, to: string, token: string, tenantName: string, locale: AppLocale): Promise<void> {
  await deps.email.send({
    to,
    template: 'invitation',
    locale,
    link: tokenLink(deps.config.publicAppUrl ?? '', '/accept-invitation', token),
    params: { tenantName },
  });
}

export function listInvitations(deps: AuthDeps, t: TenantContext, userId: string) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const rows = await tx.selectFrom('invitations').selectAll().where('tenant_id', '=', t.tenantId).where('status', '=', 'pending').orderBy('created_at', 'desc').execute();
    return ok({ items: rows.map((r) => view(r, now)), nextCursor: null });
  });
}

/**
 * POST /t/{slug}/invitations (staff:manage · operate). Managers invite `staff` only; inviting an owner
 * needs re-authentication. seats_limit is checked here and again at acceptance (§15.8).
 */
export async function createInvitation(deps: AuthDeps, t: TenantContext, userId: string, body: CreateInvitationBody, recentReauth: boolean, meta: RequestMeta) {
  if (t.role !== 'owner' && body.role !== 'staff') return rejected(403, 'FORBIDDEN', { reason: 'manager_scope' });
  if (body.role === 'owner' && !recentReauth) return rejected(401, 'REAUTH_REQUIRED');
  const token = randomToken();
  const result = await withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'operate');
    if (isOutcome(locked)) return locked;
    const limited = await checkLimit(tx, t.tenantId, 'seats_limit', await effectiveEntitlements(tx, t.tenantId, now), countSeats(tx, t.tenantId));
    if (limited) return limited;
    const member = await tx
      .selectFrom('v_member_profiles')
      .select('membership_id')
      .where('tenant_id', '=', t.tenantId)
      .where('email', '=', body.email)
      .where('status', '!=', 'removed')
      .executeTakeFirst();
    if (member) return rejected(409, 'ALREADY_MEMBER');
    const branches = await branchesProblem(tx, t.tenantId, body.branchIds);
    if (branches) return branches;
    // A pending invitation for the same address is replaced (the old link stops working).
    await tx
      .updateTable('invitations')
      .set({ status: 'revoked', revoked_at: now })
      .where('tenant_id', '=', t.tenantId)
      .where('email', '=', body.email)
      .where('status', '=', 'pending')
      .execute();
    const row = await tx
      .insertInto('invitations')
      .values({
        id: uuidv7(),
        tenant_id: t.tenantId,
        email: body.email,
        role: body.role,
        branch_ids: [...new Set(body.branchIds)],
        create_staff_profile: body.createStaffProfile,
        token_hash: sha256(token),
        invited_by_membership_id: t.membershipId,
        expires_at: new Date(now.getTime() + TTL_MS),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const tenant = await tx.selectFrom('tenants').select(['name', 'locale']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'invitation.created',
      targetType: 'invitation',
      targetId: row.id,
      metadata: { role: body.role },
      ...meta,
    });
    return { row, tenant, now };
  });
  if (isOutcome(result)) return result;
  await sendInvitation(deps, body.email, token, result.tenant.name, result.tenant.locale);
  return ok({ invitation: view(result.row, result.now) }, 201);
}

async function pendingInvitation(deps: AuthDeps, t: TenantContext, userId: string, id: string, action: 'revoke' | 'resend', meta: RequestMeta) {
  const token = randomToken();
  const result = await withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'operate');
    if (isOutcome(locked)) return locked;
    const inv = await tx.selectFrom('invitations').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).forUpdate().executeTakeFirst();
    if (!inv || inv.status !== 'pending') return rejected(404, 'INVITATION_NOT_FOUND');
    if (t.role !== 'owner' && inv.role !== 'staff') return rejected(403, 'FORBIDDEN', { reason: 'manager_scope' });
    const row = await tx
      .updateTable('invitations')
      .set(action === 'revoke' ? { status: 'revoked', revoked_at: now } : { token_hash: sha256(token), expires_at: new Date(now.getTime() + TTL_MS) })
      .where('tenant_id', '=', t.tenantId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    const tenant = await tx.selectFrom('tenants').select(['name', 'locale']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: action === 'revoke' ? 'invitation.revoked' : 'invitation.resent',
      targetType: 'invitation',
      targetId: id,
      ...meta,
    });
    return { row, tenant, now };
  });
  if (isOutcome(result)) return result;
  if (action === 'resend') await sendInvitation(deps, result.row.email, token, result.tenant.name, result.tenant.locale);
  return ok({ invitation: view(result.row, result.now) });
}

export const revokeInvitation = (deps: AuthDeps, t: TenantContext, userId: string, id: string, meta: RequestMeta) => pendingInvitation(deps, t, userId, id, 'revoke', meta);
export const resendInvitation = (deps: AuthDeps, t: TenantContext, userId: string, id: string, meta: RequestMeta) => pendingInvitation(deps, t, userId, id, 'resend', meta);

// ───────────────────────────── public: inspect and accept ─────────────────────────────

interface Resolved {
  tenant_id: string;
  invitation_id: string;
  email: string;
  role: 'owner' | 'manager' | 'staff';
  status: string;
  expires_at: Date;
}

/** The token is the only credential: resolve it through the SECURITY DEFINER resolver (§5.6). */
async function resolve(deps: AuthDeps, token: string): Promise<Resolved | null> {
  const { rows } = await sql<Resolved>`select * from resolve_invitation(${sha256(token)})`.execute(deps.db);
  const r = rows[0];
  return r && r.status === 'pending' && r.expires_at > new Date() ? r : null;
}

/** POST /invitations/inspect: what the accept screen shows (B-01 "Accept invitation"). */
export async function inspectInvitation(deps: AuthDeps, token: string, locale: AppLocale) {
  const inv = await resolve(deps, token);
  if (!inv) return rejected(400, 'INVITATION_INVALID');
  const accountExists = !!(await deps.db.selectFrom('users').select('id').where('email', '=', inv.email).executeTakeFirst());
  return withTenantTx(deps.db, { tenantId: inv.tenant_id, userId: null, actorType: 'system' }, async (tx) => {
    const t = await tx
      .selectFrom('tenants as t')
      .innerJoin('business_categories as c', 'c.id', 't.category_id')
      .select(['t.name', 'c.icon_key', 'c.name as category_name'])
      .where('t.id', '=', inv.tenant_id)
      .executeTakeFirstOrThrow();
    return ok({
      tenantName: t.name,
      category: { iconKey: t.icon_key, name: pickLocalized(t.category_name, locale) },
      role: inv.role,
      email: inv.email,
      accountExists,
    });
  });
}

/**
 * POST /invitations/accept (plan §19.3). Signed in → the session email must match (EMAIL_MISMATCH).
 * Not signed in → an existing account must sign in first; otherwise fullName + password create one.
 * Platform staff cannot accept (account separation, §4.5). seats_limit is re-checked under L1c.
 */
export async function acceptInvitation(
  deps: AuthDeps,
  session: { userId: string } | undefined,
  body: AcceptInvitationBody,
  meta: RequestMeta,
): Promise<Outcome<{ tenantSlug: string }>> {
  const inv = await resolve(deps, body.token);
  if (!inv) return rejected(400, 'INVITATION_INVALID');

  let userId: string;
  if (session) {
    const user = await deps.db.selectFrom('users').select('email').where('id', '=', session.userId).executeTakeFirstOrThrow();
    if (user.email.toLowerCase() !== inv.email.toLowerCase()) return rejected(409, 'EMAIL_MISMATCH');
    userId = session.userId;
  } else {
    const existing = await deps.db.selectFrom('users').select('id').where('email', '=', inv.email).executeTakeFirst();
    if (existing) return rejected(401, 'UNAUTHENTICATED', { reason: 'sign_in_required' });
    if (!body.fullName || !body.password) {
      return rejected(400, 'VALIDATION_FAILED', {
        errors: [{ path: body.fullName ? 'password' : 'fullName', code: 'required', message: 'required to create the account' }],
      });
    }
    const created = await createInvitedUser(deps, { email: inv.email, fullName: body.fullName, password: body.password, locale: body.locale });
    if (!created) return rejected(401, 'UNAUTHENTICATED', { reason: 'sign_in_required' });
    userId = created;
  }

  const platformRole = await deps.db.selectFrom('platform_role_assignments').select('id').where('user_id', '=', userId).where('revoked_at', 'is', null).executeTakeFirst();
  if (platformRole) return rejected(403, 'FORBIDDEN', { reason: 'account_separation' });

  return withTenantTx(deps.db, { tenantId: inv.tenant_id, userId, actorType: 'user' }, async (tx, now) => {
    await tx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().executeTakeFirstOrThrow();
    const platformRoleTx = await tx.selectFrom('platform_role_assignments').select('id').where('user_id', '=', userId).where('revoked_at', 'is', null).executeTakeFirst();
    if (platformRoleTx) return rejected(403, 'FORBIDDEN', { reason: 'account_separation' });

    const locked = await lockTenant(tx, inv.tenant_id, 'operate');
    if (isOutcome(locked)) return locked;
    const invitation = await tx.selectFrom('invitations').selectAll().where('tenant_id', '=', inv.tenant_id).where('id', '=', inv.invitation_id).forUpdate().executeTakeFirstOrThrow();
    if (invitation.status !== 'pending' || invitation.expires_at <= now) return rejected(400, 'INVITATION_INVALID');

    const existing = await tx.selectFrom('tenant_memberships').selectAll().where('tenant_id', '=', inv.tenant_id).where('user_id', '=', userId).executeTakeFirst();
    if (existing && existing.status !== 'removed') return rejected(409, 'ALREADY_MEMBER');
    const limited = await checkLimit(tx, inv.tenant_id, 'seats_limit', await effectiveEntitlements(tx, inv.tenant_id, now), countSeats(tx, inv.tenant_id));
    if (limited) return limited;

    let membershipId: string;
    if (existing) {
      // A removed member comes back on the same row (unique per tenant and user); history stays in audit.
      membershipId = existing.id;
      await tx
        .updateTable('tenant_memberships')
        .set({ role: invitation.role, status: 'active', removed_at: null, extra_permissions: [], invited_by: invitation.invited_by_membership_id })
        .where('tenant_id', '=', inv.tenant_id)
        .where('id', '=', membershipId)
        .execute();
    } else {
      membershipId = uuidv7();
      await tx
        .insertInto('tenant_memberships')
        .values({ id: membershipId, tenant_id: inv.tenant_id, user_id: userId, role: invitation.role, invited_by: invitation.invited_by_membership_id })
        .execute();
    }
    const openBranches = invitation.branch_ids.length
      ? await tx.selectFrom('branches').select('id').where('tenant_id', '=', inv.tenant_id).where('id', 'in', invitation.branch_ids).where('status', '=', 'active').execute()
      : [];
    if (invitation.branch_ids.length > 0 && openBranches.length === 0) {
      return rejected(409, 'INVITATION_INVALID', { reason: 'invited_branches_closed' });
    }
    await replaceBranches(tx, inv.tenant_id, membershipId, openBranches.map((b) => b.id));

    if (invitation.create_staff_profile) {
      const linked = await tx.selectFrom('staff_members').select('id').where('tenant_id', '=', inv.tenant_id).where('membership_id', '=', membershipId).executeTakeFirst();
      if (!linked) {
        const user = await tx.selectFrom('users').select('full_name').where('id', '=', userId).executeTakeFirstOrThrow();
        await tx
          .insertInto('staff_members')
          .values({ id: uuidv7(), tenant_id: inv.tenant_id, display_name: user.full_name.slice(0, 80), membership_id: membershipId })
          .execute();
      } else {
        await tx.updateTable('staff_members').set({ status: 'active' }).where('tenant_id', '=', inv.tenant_id).where('id', '=', linked.id).execute();
      }
    }
    await tx
      .updateTable('invitations')
      .set({ status: 'accepted', accepted_at: now, accepted_user_id: userId })
      .where('tenant_id', '=', inv.tenant_id)
      .where('id', '=', invitation.id)
      .execute();
    await recordAudit(tx, {
      tenantId: inv.tenant_id,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: membershipId,
      action: 'invitation.accepted',
      targetType: 'membership',
      targetId: membershipId,
      metadata: { invitationId: invitation.id, role: invitation.role },
      ...meta,
    });
    const tenant = await tx.selectFrom('tenants').select('slug').where('id', '=', inv.tenant_id).executeTakeFirstOrThrow();
    return ok({ tenantSlug: tenant.slug });
  });
}
