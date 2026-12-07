import { sql, type Kysely } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAuthEvent } from '../../core/audit/audit.js';
import type { AuthConfig } from '../../core/auth/config.js';
import { burnPasswordCheck, checkPasswordPolicy, hashPassword, verifyPassword } from '../../core/auth/password.js';
import { createSession, csrfTokenFor, revokeAllSessions, revokeSession, type NewSession, type SessionContext } from '../../core/auth/sessions.js';
import {
  consumeRecoveryCode,
  hashRecoveryCodes,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  RECOVERY_CODE,
  totpStep,
} from '../../core/auth/totp.js';
import { decryptSecret, encryptSecret } from '../../core/crypto/crypto.js';
import { withIdentityTx } from '../../core/db/identity-tx.js';
import type { Database, PlatformRole } from '../../core/db/schema.js';
import { tokenLink, type EmailSender } from '../../core/email/email.js';
import { ProblemError } from '../../core/http/problem.js';
import * as repo from './auth.repository.js';

export interface AuthDeps {
  db: Kysely<Database>;
  config: AuthConfig;
  email: EmailSender;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const EMAIL_VERIFY_TTL = 24 * 3600;
const PASSWORD_RESET_TTL = 3600;
const LOCK_AFTER = 5;
const LOCK_BASE_SECONDS = 15 * 60;
const LOCK_MAX_SECONDS = 24 * 3600;

function assertPasswordPolicy(password: string, email?: string): void {
  const problem = checkPasswordPolicy(password, email === undefined ? {} : { email });
  if (problem) {
    throw new ProblemError('VALIDATION_FAILED', undefined, {}, [
      { path: 'password', code: problem, message: `password rejected: ${problem}` },
    ]);
  }
}

/** Lock duration after every 5th consecutive failure: 15 min, doubling, capped at 24 h (§4.5). */
export function lockSecondsFor(failedCount: number): number | null {
  if (failedCount < LOCK_AFTER || failedCount % LOCK_AFTER !== 0) return null;
  const steps = failedCount / LOCK_AFTER - 1;
  return Math.min(LOCK_MAX_SECONDS, LOCK_BASE_SECONDS * 2 ** steps);
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  locale: 'fr' | 'ar' | 'en';
  emailVerified: boolean;
  mfaEnabled: boolean;
}

const toPublicUser = (u: repo.UserRow): PublicUser => ({
  id: u.id,
  email: u.email,
  fullName: u.full_name,
  locale: u.locale,
  emailVerified: u.email_verified_at !== null,
  mfaEnabled: u.mfa_enabled_at !== null,
});

// ───────────────────────────── registration and verification ─────────────────────────────

export async function register(
  deps: AuthDeps,
  input: { email: string; password: string; fullName: string; locale: 'fr' | 'ar' | 'en' },
): Promise<Outcome<{ status: 'accepted' }>> {
  assertPasswordPolicy(input.password, input.email);
  const passwordHash = await hashPassword(input.password);
  const created = await withIdentityTx(deps.db, async (tx) => {
    if (await repo.emailExists(tx, input.email)) return null; // same response: no enumeration (§4.5)
    const userId = await repo.insertUser(tx, { ...input, passwordHash });
    return repo.issueAuthToken(tx, userId, 'email_verify', EMAIL_VERIFY_TTL);
  });
  if (created) {
    await deps.email.send({
      to: input.email,
      template: 'email_verify',
      locale: input.locale,
      link: tokenLink(deps.config.publicAppUrl ?? '', '/verify-email', created),
    });
  }
  return ok({ status: 'accepted' }, 202);
}

export async function verifyEmail(deps: AuthDeps, token: string): Promise<Outcome<null>> {
  return withIdentityTx(deps.db, async (tx) => {
    const userId = await repo.consumeAuthToken(tx, token, 'email_verify');
    if (!userId) return rejected(400, 'TOKEN_INVALID_OR_EXPIRED');
    await tx
      .updateTable('users')
      .set({ email_verified_at: sql<Date>`coalesce(email_verified_at, now())` })
      .where('id', '=', userId)
      .execute();
    return ok(null, 204);
  });
}

export async function resendVerification(deps: AuthDeps, email: string): Promise<Outcome<{ status: 'accepted' }>> {
  const issued = await withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserByEmailForUpdate(tx, email);
    if (!user || user.email_verified_at !== null) return null;
    return { token: await repo.issueAuthToken(tx, user.id, 'email_verify', EMAIL_VERIFY_TTL), locale: user.locale };
  });
  if (issued) {
    await deps.email.send({
      to: email,
      template: 'email_verify',
      locale: issued.locale,
      link: tokenLink(deps.config.publicAppUrl ?? '', '/verify-email', issued.token),
    });
  }
  return ok({ status: 'accepted' }, 202);
}

// ───────────────────────────── login ─────────────────────────────

export interface LoginSuccess {
  user: PublicUser;
  platformRoles: PlatformRole[];
  memberships: repo.MembershipSummary[];
  session: NewSession;
}

/**
 * Login for either surface (plan §4.5). Failed attempts are COUNTED AND COMMITTED before the 401
 * (commit-then-reject, §3.4). Platform logins additionally require an active platform role and a
 * valid TOTP; any such failure is the uniform INVALID_CREDENTIALS.
 */
export async function login(
  deps: AuthDeps,
  input: { email: string; password: string; totp?: string | undefined },
  meta: RequestMeta,
  previousSessionId?: string,
): Promise<Outcome<LoginSuccess>> {
  const platform = deps.config.scope === 'platform';
  const surface = deps.config.scope;
  return withIdentityTx(deps.db, async (tx, now) => {
    const user = await repo.findUserByEmailForUpdate(tx, input.email);
    const fail = async (userId: string | null, code: 'INVALID_CREDENTIALS' | 'INVALID_MFA_CODE', countIt: boolean) => {
      if (userId && countIt) {
        const updated = await tx
          .updateTable('users')
          .set({ failed_login_count: sql<number>`failed_login_count + 1` })
          .where('id', '=', userId)
          .returning('failed_login_count')
          .executeTakeFirstOrThrow();
        const lockSeconds = lockSecondsFor(updated.failed_login_count);
        if (lockSeconds !== null) {
          await tx
            .updateTable('users')
            .set({ locked_until: sql<Date>`now() + make_interval(secs => ${lockSeconds}::double precision)` })
            .where('id', '=', userId)
            .execute();
          await recordAuthEvent(tx, { event: 'lockout', surface, userId, ...meta });
        }
      }
      await recordAuthEvent(tx, {
        event: code === 'INVALID_MFA_CODE' ? 'mfa_failure' : 'login_failure',
        surface,
        userId,
        email: input.email,
        ...meta,
      });
      return rejected<LoginSuccess>(401, code);
    };

    if (!user || user.status !== 'active') {
      await burnPasswordCheck(input.password);
      return fail(user?.id ?? null, 'INVALID_CREDENTIALS', false);
    }
    if (user.locked_until && user.locked_until > now) {
      await recordAuthEvent(tx, { event: 'login_failure', surface, userId: user.id, ...meta });
      return rejected<LoginSuccess>(423, 'ACCOUNT_LOCKED', { lockedUntil: user.locked_until.toISOString() });
    }
    if (!(await verifyPassword(user.password_hash, input.password))) return fail(user.id, 'INVALID_CREDENTIALS', true);

    const roles = platform ? await repo.activePlatformRoles(tx, user.id) : [];
    if (platform && (roles.length === 0 || user.mfa_enabled_at === null)) return fail(user.id, 'INVALID_CREDENTIALS', true);
    if (!platform && user.email_verified_at === null) return rejected<LoginSuccess>(403, 'EMAIL_NOT_VERIFIED');

    let mfaVerified = false;
    if (user.mfa_enabled_at !== null) {
      if (!input.totp) return rejected<LoginSuccess>(401, 'MFA_REQUIRED');
      const result = await checkSecondFactor(tx, deps.config, user, input.totp);
      if (!result.ok) return fail(user.id, platform ? 'INVALID_CREDENTIALS' : 'INVALID_MFA_CODE', true);
      if (result.remainingRecoveryHashes) {
        await tx
          .updateTable('users')
          .set({ mfa_recovery_code_hashes: result.remainingRecoveryHashes })
          .where('id', '=', user.id)
          .execute();
      }
      mfaVerified = true;
    }

    await tx.updateTable('users').set({ failed_login_count: 0, locked_until: null }).where('id', '=', user.id).execute();
    if (previousSessionId) await revokeSession(tx, previousSessionId, 'rotation');
    const session = await createSession(tx, deps.config, { userId: user.id, now, mfaVerified, ...meta });
    await recordAuthEvent(tx, { event: 'login_success', surface, userId: user.id, ...meta });
    const memberships = deps.config.scope === 'tenant_app' ? await repo.membershipsFor(tx, user.id) : [];
    return ok({ user: toPublicUser(user), platformRoles: roles, memberships, session });
  });
}

async function checkSecondFactor(
  tx: repo.Tx,
  config: AuthConfig,
  user: repo.UserRow,
  code: string,
): Promise<{ ok: boolean; remainingRecoveryHashes?: string[] }> {
  if (!user.mfa_totp_secret_enc || user.mfa_key_version === null) return { ok: false };
  if (RECOVERY_CODE.test(code.trim().toLowerCase())) {
    const remaining = await consumeRecoveryCode(user.mfa_recovery_code_hashes, code);
    return remaining ? { ok: true, remainingRecoveryHashes: remaining } : { ok: false };
  }
  const key = config.mfaKeys.get(user.mfa_key_version);
  if (!key) throw new Error(`MFA key version ${user.mfa_key_version} not configured`);
  const secret = decryptSecret(user.mfa_totp_secret_enc, key);
  const step = totpStep(secret, code);
  // Replay protection: a code is accepted once (callers hold the user row lock).
  if (step === null || (user.mfa_last_totp_step !== null && step <= Number(user.mfa_last_totp_step))) return { ok: false };
  // §12.4 key rotation: a secret still encrypted with an older MFA key is re-encrypted with the current one.
  const reencrypt = user.mfa_key_version !== config.mfaKeyVersion ? { mfa_totp_secret_enc: encryptSecret(secret, config.mfaKeys.get(config.mfaKeyVersion)!), mfa_key_version: config.mfaKeyVersion } : {};
  await tx.updateTable('users').set({ mfa_last_totp_step: String(step), ...reencrypt }).where('id', '=', user.id).execute();
  return { ok: true };
}

// ───────────────────────────── session-bound operations ─────────────────────────────

export async function logout(deps: AuthDeps, session: SessionContext, meta: RequestMeta): Promise<Outcome<null>> {
  return withIdentityTx(deps.db, async (tx) => {
    await revokeSession(tx, session.sessionId, 'logout');
    await recordAuthEvent(tx, { event: 'logout', surface: deps.config.scope, userId: session.userId, ...meta });
    return ok(null, 204);
  });
}

export interface MeBody {
  user: PublicUser;
  /** Tenant memberships (always empty on the platform surface: account separation, §4.5). */
  memberships: repo.MembershipSummary[];
  platformRoles?: PlatformRole[];
  csrfToken: string;
}

export async function me(deps: AuthDeps, session: SessionContext): Promise<Outcome<MeBody>> {
  return withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserById(tx, session.userId);
    if (!user) return rejected<MeBody>(401, 'UNAUTHENTICATED');
    const memberships = deps.config.scope === 'tenant_app' ? await repo.membershipsFor(tx, user.id) : [];
    const body: MeBody = { user: toPublicUser(user), memberships, csrfToken: csrfTokenFor(deps.config, session.sessionId) };
    if (deps.config.scope === 'platform') body.platformRoles = await repo.activePlatformRoles(tx, user.id);
    return ok(body);
  });
}

export async function reauthenticate(
  deps: AuthDeps,
  session: SessionContext,
  input: { password: string; totp?: string | undefined },
): Promise<Outcome<null>> {
  return withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserById(tx, session.userId, true);
    if (!user || !(await verifyPassword(user.password_hash, input.password))) return rejected<null>(401, 'INVALID_CREDENTIALS');
    const needsTotp = deps.config.scope === 'platform' || user.mfa_enabled_at !== null;
    if (needsTotp) {
      if (!input.totp) return rejected<null>(401, 'MFA_REQUIRED');
      if (!/^\d{6}$/.test(input.totp)) return rejected<null>(401, 'INVALID_MFA_CODE');
      const r = await checkSecondFactor(tx, deps.config, user, input.totp);
      if (!r.ok) return rejected<null>(401, 'INVALID_MFA_CODE');
    }
    await tx.updateTable('sessions').set({ reauthenticated_at: sql<Date>`now()` }).where('id', '=', session.sessionId).execute();
    return ok(null, 204);
  });
}

// ───────────────────────────── password reset and change ─────────────────────────────

export async function forgotPassword(deps: AuthDeps, email: string, meta: RequestMeta): Promise<Outcome<{ status: 'accepted' }>> {
  const issued = await withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserByEmailForUpdate(tx, email);
    if (!user || user.status !== 'active') return null;
    await recordAuthEvent(tx, { event: 'password_reset_requested', surface: deps.config.scope, userId: user.id, ...meta });
    return { token: await repo.issueAuthToken(tx, user.id, 'password_reset', PASSWORD_RESET_TTL), locale: user.locale };
  });
  if (issued) {
    await deps.email.send({
      to: email,
      template: 'password_reset',
      locale: issued.locale,
      link: tokenLink(deps.config.publicAppUrl ?? '', '/reset-password', issued.token),
    });
  }
  return ok({ status: 'accepted' }, 202);
}

export async function resetPassword(
  deps: AuthDeps,
  input: { token: string; password: string },
  meta: RequestMeta,
): Promise<Outcome<null>> {
  assertPasswordPolicy(input.password);
  return withIdentityTx(deps.db, async (tx) => {
    const userId = await repo.consumeAuthToken(tx, input.token, 'password_reset');
    if (!userId) return rejected<null>(400, 'TOKEN_INVALID_OR_EXPIRED');
    const user = await repo.findUserById(tx, userId, true);
    if (user) assertPasswordPolicy(input.password, user.email);
    const passwordHash = await hashPassword(input.password);
    await tx
      .updateTable('users')
      .set({ password_hash: passwordHash, password_changed_at: sql<Date>`now()`, failed_login_count: 0, locked_until: null })
      .where('id', '=', userId)
      .execute();
    await revokeAllSessions(tx, userId, 'password_reset'); // every surface (§4.5)
    await recordAuthEvent(tx, { event: 'password_reset', surface: deps.config.scope, userId, ...meta });
    return ok(null, 204);
  });
}

export async function changePassword(
  deps: AuthDeps,
  session: SessionContext,
  input: { currentPassword: string; newPassword: string },
): Promise<Outcome<null>> {
  const newHash = await hashPassword(input.newPassword);
  return withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserById(tx, session.userId, true);
    if (!user || !(await verifyPassword(user.password_hash, input.currentPassword))) {
      return rejected<null>(401, 'INVALID_CREDENTIALS');
    }
    if (user.mfa_enabled_at !== null && !session.mfaVerifiedAt) {
      return rejected<null>(401, 'REAUTH_REQUIRED');
    }
    assertPasswordPolicy(input.newPassword, user.email);
    await tx
      .updateTable('users')
      .set({ password_hash: newHash, password_changed_at: sql<Date>`now()` })
      .where('id', '=', user.id)
      .execute();
    await revokeAllSessions(tx, user.id, 'password_reset', session.sessionId);
    return ok(null, 204);
  });
}

export async function updateProfile(
  deps: AuthDeps,
  session: SessionContext,
  input: { fullName?: string | undefined; locale?: 'fr' | 'ar' | 'en' | undefined },
): Promise<Outcome<{ user: PublicUser }>> {
  return withIdentityTx(deps.db, async (tx) => {
    const patch: { full_name?: string; locale?: 'fr' | 'ar' | 'en' } = {};
    if (input.fullName !== undefined) patch.full_name = input.fullName;
    if (input.locale !== undefined) patch.locale = input.locale;
    await tx.updateTable('users').set(patch).where('id', '=', session.userId).execute();
    const user = await repo.findUserById(tx, session.userId);
    return ok({ user: toPublicUser(user!) });
  });
}

// ───────────────────────────── MFA ─────────────────────────────

export async function mfaSetup(deps: AuthDeps, session: SessionContext): Promise<Outcome<{ secret: string; otpauthUri: string }>> {
  return withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserById(tx, session.userId);
    if (!user) return rejected(401, 'UNAUTHENTICATED');
    if (user.mfa_enabled_at !== null) return rejected(409, 'INVALID_TRANSITION', { reason: 'mfa_already_enabled' });
    const secret = newTotpSecret();
    return ok({ secret, otpauthUri: otpauthUri(secret, user.email) });
  });
}

export async function mfaEnable(
  deps: AuthDeps,
  session: SessionContext,
  input: { secret: string; code: string },
  meta: RequestMeta,
): Promise<Outcome<{ recoveryCodes: string[] }>> {
  const enrolStep = totpStep(input.secret, input.code);
  if (enrolStep === null) return rejected(401, 'INVALID_MFA_CODE');
  const codes = newRecoveryCodes();
  const hashes = await hashRecoveryCodes(codes);
  const key = deps.config.mfaKeys.get(deps.config.mfaKeyVersion)!;
  return withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserById(tx, session.userId, true);
    if (!user) return rejected(401, 'UNAUTHENTICATED');
    if (user.mfa_enabled_at !== null) return rejected(409, 'INVALID_TRANSITION', { reason: 'mfa_already_enabled' });
    await tx
      .updateTable('users')
      .set({
        mfa_totp_secret_enc: encryptSecret(input.secret, key),
        mfa_key_version: deps.config.mfaKeyVersion,
        mfa_enabled_at: sql<Date>`now()`,
        mfa_recovery_code_hashes: hashes,
        mfa_last_totp_step: String(enrolStep),
      })
      .where('id', '=', user.id)
      .execute();
    // Rotate: other sessions were established without MFA.
    await revokeAllSessions(tx, user.id, 'rotation', session.sessionId);
    await tx.updateTable('sessions').set({ mfa_verified_at: sql<Date>`now()` }).where('id', '=', session.sessionId).execute();
    await recordAuthEvent(tx, { event: 'mfa_enabled', surface: deps.config.scope, userId: user.id, ...meta });
    return ok({ recoveryCodes: codes });
  });
}

export async function mfaDisable(
  deps: AuthDeps,
  session: SessionContext,
  input: { password: string; code: string },
  meta: RequestMeta,
): Promise<Outcome<null>> {
  if (deps.config.scope === 'platform') return rejected(403, 'FORBIDDEN', { reason: 'mfa_mandatory_for_platform' });
  return withIdentityTx(deps.db, async (tx) => {
    const user = await repo.findUserById(tx, session.userId, true);
    if (!user || !(await verifyPassword(user.password_hash, input.password))) return rejected<null>(401, 'INVALID_CREDENTIALS');
    if (user.mfa_enabled_at === null) return rejected<null>(409, 'INVALID_TRANSITION', { reason: 'mfa_not_enabled' });
    const r = await checkSecondFactor(tx, deps.config, user, input.code);
    if (!r.ok) return rejected<null>(401, 'INVALID_MFA_CODE');
    await tx
      .updateTable('users')
      .set({ mfa_totp_secret_enc: null, mfa_key_version: null, mfa_enabled_at: null, mfa_recovery_code_hashes: [] })
      .where('id', '=', user.id)
      .execute();
    await recordAuthEvent(tx, { event: 'mfa_disabled', surface: deps.config.scope, userId: user.id, ...meta });
    return ok(null, 204);
  });
}

// ───────────────────────────── session management ─────────────────────────────

export async function listSessions(deps: AuthDeps, session: SessionContext) {
  const rows = await deps.db
    .selectFrom('sessions')
    .select(['id', 'created_at', 'last_seen_at', 'user_agent', 'scope'])
    .where('user_id', '=', session.userId)
    .where('revoked_at', 'is', null)
    .where('expires_at', '>', sql<Date>`now()`)
    .orderBy('last_seen_at', 'desc')
    .execute();
  return ok({
    items: rows.map((r) => ({
      id: r.id,
      surface: r.scope,
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at,
      userAgent: r.user_agent,
      current: r.id === session.sessionId,
    })),
  });
}

export async function revokeOwnSession(deps: AuthDeps, session: SessionContext, id: string): Promise<Outcome<null>> {
  const r = await deps.db
    .updateTable('sessions')
    .set({ revoked_at: sql<Date>`now()`, revoked_reason: 'logout' })
    .where('id', '=', id)
    .where('user_id', '=', session.userId)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();
  return Number(r.numUpdatedRows) === 1 ? ok(null, 204) : rejected<null>(404, 'SESSION_NOT_FOUND');
}

/**
 * Account creation from an invitation (plan §19.3 `/invitations/accept`). The invitation token was
 * delivered to this address, so the email counts as verified. Returns null when the email already has
 * an account (the invitee must sign in instead).
 */
export async function createInvitedUser(
  deps: Pick<AuthDeps, 'db'>,
  input: { email: string; password: string; fullName: string; locale: 'fr' | 'ar' | 'en' },
): Promise<string | null> {
  assertPasswordPolicy(input.password, input.email);
  const passwordHash = await hashPassword(input.password);
  return withIdentityTx(deps.db, async (tx, now) => {
    if (await repo.emailExists(tx, input.email)) return null;
    const userId = await repo.insertUser(tx, { ...input, passwordHash });
    await tx.updateTable('users').set({ email_verified_at: now }).where('id', '=', userId).execute();
    return userId;
  });
}
