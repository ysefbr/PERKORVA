import { sql, type Transaction } from 'kysely';
import { randomToken, sha256 } from '../../core/crypto/crypto.js';
import type { Database, PlatformRole } from '../../core/db/schema.js';
import { uuidv7 } from '../../core/ids.js';

/** Identity data access (global tables, no tenant context). Private to the auth module (§3.3). */
export type Tx = Transaction<Database>;

const USER_COLUMNS = [
  'id',
  'email',
  'email_verified_at',
  'password_hash',
  'full_name',
  'locale',
  'mfa_totp_secret_enc',
  'mfa_key_version',
  'mfa_enabled_at',
  'mfa_recovery_code_hashes',
  'mfa_last_totp_step',
  'status',
  'failed_login_count',
  'locked_until',
] as const;

export const findUserByEmailForUpdate = (tx: Tx, email: string) =>
  tx.selectFrom('users').select(USER_COLUMNS).where('email', '=', email).forNoKeyUpdate().executeTakeFirst();

export const findUserById = (tx: Tx, id: string, lock = false) => {
  const q = tx.selectFrom('users').select(USER_COLUMNS).where('id', '=', id);
  return (lock ? q.forNoKeyUpdate() : q).executeTakeFirst();
};

export type UserRow = NonNullable<Awaited<ReturnType<typeof findUserById>>>;

export async function emailExists(tx: Tx, email: string): Promise<boolean> {
  return !!(await tx.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst());
}

export async function insertUser(
  tx: Tx,
  u: { email: string; passwordHash: string; fullName: string; locale: 'fr' | 'ar' | 'en' },
): Promise<string> {
  const id = uuidv7();
  await tx
    .insertInto('users')
    .values({ id, email: u.email, password_hash: u.passwordHash, full_name: u.fullName, locale: u.locale })
    .execute();
  return id;
}

/** Issues a single-use token; only its SHA-256 is stored (plan §9.2). Returns the raw token. */
export async function issueAuthToken(
  tx: Tx,
  userId: string,
  purpose: 'email_verify' | 'password_reset',
  ttlSeconds: number,
): Promise<string> {
  const token = randomToken();
  await tx
    .insertInto('auth_tokens')
    .values({
      id: uuidv7(),
      user_id: userId,
      purpose,
      token_hash: sha256(token),
      expires_at: sql<Date>`now() + make_interval(secs => ${ttlSeconds}::double precision)`,
    })
    .execute();
  return token;
}

/** Atomically consumes a valid token of the given purpose; returns the user id or null. */
export async function consumeAuthToken(
  tx: Tx,
  token: string,
  purpose: 'email_verify' | 'password_reset',
): Promise<string | null> {
  const row = await tx
    .updateTable('auth_tokens')
    .set({ consumed_at: sql<Date>`now()` })
    .where('token_hash', '=', sha256(token))
    .where('purpose', '=', purpose)
    .where('consumed_at', 'is', null)
    .where('expires_at', '>', sql<Date>`now()`)
    .returning('user_id')
    .executeTakeFirst();
  return row?.user_id ?? null;
}

export async function activePlatformRoles(tx: Tx, userId: string): Promise<PlatformRole[]> {
  const rows = await tx
    .selectFrom('platform_role_assignments')
    .select('role')
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null)
    .orderBy('role')
    .execute();
  return rows.map((r) => r.role);
}

export interface MembershipSummary {
  tenantId: string;
  slug: string;
  tenantName: string;
  tenantStatus: string;
  categoryCode: string;
  membershipId: string;
  role: 'owner' | 'manager' | 'staff';
}

/** Active memberships of non-archived tenants, through the SECURITY DEFINER resolver (plan §5.6). */
export async function membershipsFor(tx: Tx, userId: string): Promise<MembershipSummary[]> {
  const { rows } = await sql<{
    tenant_id: string; slug: string; tenant_name: string; tenant_status: string; category_code: string; membership_id: string; role: MembershipSummary['role'];
  }>`select * from resolve_memberships_for_user(${userId}::uuid)`.execute(tx);
  return rows.map((r) => ({
    tenantId: r.tenant_id,
    slug: r.slug,
    tenantName: r.tenant_name,
    tenantStatus: r.tenant_status,
    categoryCode: r.category_code,
    membershipId: r.membership_id,
    role: r.role,
  }));
}
