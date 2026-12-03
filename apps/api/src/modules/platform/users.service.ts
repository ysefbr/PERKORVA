import { sql } from 'kysely';
import { ok, PLATFORM_ROLES, rejected, type Outcome, type PlatformRoleName } from '@lp/contracts';
import { revokeAllSessions } from '../../core/auth/sessions.js';
import { tokenLink } from '../../core/email/email.js';
import { randomToken, sha256 } from '../../core/crypto/crypto.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { likePattern, pctx, platformAudit, type Actor, type PlatformDeps, type Tx } from './common.js';

/**
 * Platform users (A-09) and support actions (A-10), plan §4.5, §19.11.
 * Account separation (§4.5): a person with a platform role holds no business memberships, and the
 * reverse. Platform roles are granted to an existing account that already has MFA enrolled, because
 * admin-api login always requires TOTP (ADR 0013).
 */

async function activeRoles(tx: Tx | PlatformDeps['db'], userId: string): Promise<PlatformRoleName[]> {
  const rows = await tx.selectFrom('platform_role_assignments').select('role').where('user_id', '=', userId).where('revoked_at', 'is', null).execute();
  return rows.map((r) => r.role as PlatformRoleName).sort();
}

export async function listUsers(deps: PlatformDeps) {
  const rows = await deps.db
    .selectFrom('users as u')
    .innerJoin('platform_role_assignments as r', 'r.user_id', 'u.id')
    .select(['u.id', 'u.email', 'u.full_name', 'u.status', 'u.mfa_enabled_at', 'u.created_at', sql<string[]>`array_agg(r.role order by r.role) filter (where r.revoked_at is null)`.as('roles')])
    .groupBy(['u.id', 'u.email', 'u.full_name', 'u.status', 'u.mfa_enabled_at', 'u.created_at'])
    .orderBy('u.email')
    .execute();
  return ok({ items: rows.map((u) => ({ id: u.id, email: u.email, fullName: u.full_name, status: u.status, mfaEnabled: u.mfa_enabled_at !== null, roles: (u.roles ?? []).filter(Boolean), createdAt: u.created_at })) });
}

/** POST /platform/users (TOTP): grant roles to an existing account (MFA enrolled, no memberships). */
export async function grantRoles(deps: PlatformDeps, actor: Actor, body: { email: string; roles: PlatformRoleName[]; reason: string }): Promise<Outcome<unknown>> {
  return deps.db.transaction().execute(async (tx) => {
    const u = await tx.selectFrom('users').select(['id', 'email', 'mfa_enabled_at', 'status']).where('email', '=', body.email.trim().toLowerCase()).forUpdate().executeTakeFirst();
    if (!u) return rejected(404, 'USER_NOT_FOUND');
    const memberships = await tx.selectFrom('tenant_memberships').select(sql<number>`count(*)::int`.as('n')).where('user_id', '=', u.id).where('status', '!=', 'removed').executeTakeFirstOrThrow();
    if (memberships.n > 0) return rejected(409, 'ACCOUNT_SEPARATION', { memberships: memberships.n });
    if (!u.mfa_enabled_at) return rejected(409, 'INVALID_TRANSITION', { reason: 'mfa_not_enabled' });
    const current = await activeRoles(tx, u.id);
    const added = body.roles.filter((r) => !current.includes(r));
    for (const role of added) await tx.insertInto('platform_role_assignments').values({ id: uuidv7(), user_id: u.id, role, granted_by: actor.userId }).execute();
    await platformAudit(tx, actor, { tenantId: null, action: 'platform.user_roles_changed', targetType: 'user', targetId: u.id, reason: body.reason, metadata: { added, removed: [], email: u.email } });
    return ok({ id: u.id, roles: await activeRoles(tx, u.id) }, 201);
  });
}

/** PATCH /platform/users/{id} (TOTP): replace the role set; the last super admin cannot be removed. */
export async function setRoles(deps: PlatformDeps, actor: Actor, id: string, body: { roles: PlatformRoleName[]; reason: string }): Promise<Outcome<unknown>> {
  return deps.db.transaction().execute(async (tx) => {
    // Serialize role changes so two admins cannot each remove the other's super_admin role.
    await sql`select pg_advisory_xact_lock(hashtextextended('platform:roles', 0))`.execute(tx);
    const u = await tx.selectFrom('users').select(['id', 'email']).where('id', '=', id).executeTakeFirst();
    if (!u) return rejected(404, 'USER_NOT_FOUND');
    const current = await activeRoles(tx, id);
    if (!current.length) return rejected(404, 'USER_NOT_FOUND');
    const wanted = [...new Set(body.roles)].filter((r) => (PLATFORM_ROLES as readonly string[]).includes(r));
    const added = wanted.filter((r) => !current.includes(r));
    const removed = current.filter((r) => !wanted.includes(r));
    if (removed.includes('super_admin')) {
      const supers = await tx.selectFrom('platform_role_assignments').select(sql<number>`count(distinct user_id)::int`.as('n')).where('role', '=', 'super_admin').where('revoked_at', 'is', null).executeTakeFirstOrThrow();
      if (supers.n <= 1) return rejected(409, 'LAST_SUPER_ADMIN');
    }
    for (const role of removed) {
      await tx.updateTable('platform_role_assignments').set({ revoked_at: sql<Date>`now()`, revoked_by: actor.userId }).where('user_id', '=', id).where('role', '=', role).where('revoked_at', 'is', null).execute();
    }
    for (const role of added) await tx.insertInto('platform_role_assignments').values({ id: uuidv7(), user_id: id, role, granted_by: actor.userId }).execute();
    if (!wanted.length) await revokeAllSessions(tx, id, 'admin');
    await platformAudit(tx, actor, { tenantId: null, action: 'platform.user_roles_changed', targetType: 'user', targetId: id, reason: body.reason, metadata: { added, removed, email: u.email } });
    return ok({ id, roles: await activeRoles(tx, id) });
  });
}

/** Clears TOTP and recovery codes and signs the person out everywhere. */
async function clearMfa(tx: Tx, userId: string): Promise<void> {
  await tx.updateTable('users').set({ mfa_totp_secret_enc: null, mfa_key_version: null, mfa_enabled_at: null, mfa_recovery_code_hashes: [] }).where('id', '=', userId).execute();
  await revokeAllSessions(tx, userId, 'mfa_reset');
}

/** POST /platform/users/{id}/reset-mfa (A-09, TOTP): the person re-enrolls from the business app. */
export async function resetPlatformUserMfa(deps: PlatformDeps, actor: Actor, id: string, reason: string): Promise<Outcome<unknown>> {
  if (id === actor.userId) return rejected(409, 'INVALID_TRANSITION', { reason: 'self' });
  return deps.db.transaction().execute(async (tx) => {
    if (!(await activeRoles(tx, id)).length) return rejected(404, 'USER_NOT_FOUND');
    await clearMfa(tx, id);
    await platformAudit(tx, actor, { tenantId: null, action: 'platform.user_mfa_reset', targetType: 'user', targetId: id, reason });
    return ok({ id, mfaEnabled: false });
  });
}

// ───────────────────────────── support actions (A-10) ─────────────────────────────

export interface Checklist {
  identityVerified: boolean;
  requestFromAccountHolder: boolean;
}
const checklistOk = (c: Checklist) => c.identityVerified === true && c.requestFromAccountHolder === true;

/** GET /platform/support/users?email= — identity lookup for a support case (audited). */
export async function supportLookup(deps: PlatformDeps, actor: Actor, email: string): Promise<Outcome<unknown>> {
  const like = likePattern(email.trim().toLowerCase());
  const users = await deps.db.selectFrom('users').select(['id', 'email', 'full_name', 'status', 'mfa_enabled_at', 'locked_until', 'failed_login_count', 'email_verified_at']).where('email', 'ilike', like).orderBy('email').limit(10).execute();
  const ids = users.map((u) => u.id);
  const memberships = ids.length
    ? await deps.db.selectFrom('tenant_memberships as m').innerJoin('tenants as t', 't.id', 'm.tenant_id').select(['m.user_id', 'm.role', 'm.status', 't.id as tenant_id', 't.name', 't.slug']).where('m.user_id', 'in', ids).execute()
    : [];
  const invitations = await deps.db
    .selectFrom('invitations as i')
    .innerJoin('tenants as t', 't.id', 'i.tenant_id')
    .select(['i.id', 'i.email', 'i.role', 'i.status', 'i.expires_at', 't.id as tenant_id', 't.name', 't.slug'])
    .where('i.email', 'ilike', like)
    .where('i.status', '=', 'pending')
    .orderBy('i.created_at', 'desc')
    .limit(20)
    .execute();
  await deps.db.transaction().execute((tx) => platformAudit(tx, actor, { tenantId: null, action: 'platform.support_lookup', metadata: { query: email.slice(0, 100), users: ids.length } }));
  return ok({
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      status: u.status,
      emailVerified: u.email_verified_at !== null,
      mfaEnabled: u.mfa_enabled_at !== null,
      lockedUntil: u.locked_until,
      failedLogins: u.failed_login_count,
      memberships: memberships.filter((m) => m.user_id === u.id).map((m) => ({ tenantId: m.tenant_id, name: m.name, slug: m.slug, role: m.role, status: m.status })),
    })),
    invitations: invitations.map((i) => ({ id: i.id, email: i.email, role: i.role, status: i.status, expiresAt: i.expires_at, tenant: { id: i.tenant_id, name: i.name, slug: i.slug } })),
  });
}

export async function resendInvitation(deps: PlatformDeps, actor: Actor, body: { invitationId: string; reason: string; checklist: Checklist }): Promise<Outcome<unknown>> {
  if (!checklistOk(body.checklist)) return rejected(422, 'CHECKLIST_INCOMPLETE');
  const inv = await deps.db.selectFrom('invitations as i').innerJoin('tenants as t', 't.id', 'i.tenant_id').select(['i.id', 'i.tenant_id', 'i.email', 'i.status', 't.name', 't.locale']).where('i.id', '=', body.invitationId).executeTakeFirst();
  if (!inv) return rejected(404, 'INVITATION_NOT_FOUND');
  if (inv.status !== 'pending') return rejected(409, 'INVALID_TRANSITION', { status: inv.status });
  const token = randomToken();
  await withTenantTx(deps.db, pctx(inv.tenant_id, actor.userId), async (tx, now) => {
    await tx.updateTable('invitations').set({ token_hash: sha256(token), expires_at: new Date(now.getTime() + 7 * 86_400_000) }).where('id', '=', inv.id).execute();
    await platformAudit(tx, actor, { tenantId: inv.tenant_id, action: 'platform.invitation_resent', targetType: 'invitation', targetId: inv.id, reason: body.reason, metadata: { checklist: body.checklist } });
  });
  await deps.email.send({ to: inv.email, template: 'invitation', locale: inv.locale, link: tokenLink(deps.appUrl, '/accept-invitation', token), params: { business: inv.name } });
  return ok({ id: inv.id, resent: true });
}

/** POST /platform/support/reset-owner-mfa: owners only (staff ask their owner). */
export async function resetOwnerMfa(deps: PlatformDeps, actor: Actor, body: { userId: string; reason: string; checklist: Checklist }): Promise<Outcome<unknown>> {
  if (!checklistOk(body.checklist)) return rejected(422, 'CHECKLIST_INCOMPLETE');
  return deps.db.transaction().execute(async (tx) => {
    const owned = await tx.selectFrom('tenant_memberships').select('tenant_id').where('user_id', '=', body.userId).where('role', '=', 'owner').where('status', '=', 'active').execute();
    if (!owned.length) return rejected(404, 'USER_NOT_FOUND', { reason: 'not_an_owner' });
    await clearMfa(tx, body.userId);
    await platformAudit(tx, actor, { tenantId: null, action: 'platform.owner_mfa_reset', targetType: 'user', targetId: body.userId, reason: body.reason, metadata: { tenants: owned.map((o) => o.tenant_id), checklist: body.checklist } });
    return ok({ userId: body.userId, mfaEnabled: false });
  });
}

export async function unlockUser(deps: PlatformDeps, actor: Actor, body: { userId: string; reason: string; checklist: Checklist }): Promise<Outcome<unknown>> {
  if (!checklistOk(body.checklist)) return rejected(422, 'CHECKLIST_INCOMPLETE');
  return deps.db.transaction().execute(async (tx) => {
    const u = await tx.selectFrom('users').select(['id', 'status', 'locked_until']).where('id', '=', body.userId).forUpdate().executeTakeFirst();
    if (!u) return rejected(404, 'USER_NOT_FOUND');
    if (u.status === 'disabled') return rejected(409, 'INVALID_TRANSITION', { status: u.status });
    await tx.updateTable('users').set({ status: 'active', locked_until: null, failed_login_count: 0 }).where('id', '=', u.id).execute();
    await platformAudit(tx, actor, { tenantId: null, action: 'platform.user_unlocked', targetType: 'user', targetId: u.id, reason: body.reason, metadata: { wasLockedUntil: u.locked_until, checklist: body.checklist } });
    return ok({ userId: u.id, unlocked: true });
  });
}
