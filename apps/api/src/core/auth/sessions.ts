import { sql, type Kysely, type Transaction } from 'kysely';
import { hmacSha256, randomToken, safeEqual, sha256 } from '../crypto/crypto.js';
import type { Database, SessionScope } from '../db/schema.js';
import { uuidv7 } from '../ids.js';
import type { AuthConfig } from './config.js';

export interface SessionContext {
  sessionId: string;
  userId: string;
  scope: SessionScope;
  csrfTokenHash: Buffer;
  mfaVerifiedAt: Date | null;
  reauthenticatedAt: Date | null;
  expiresAt: Date;
}

/** CSRF token derived from the session id, so it can be re-issued by /auth/me without storing it. */
export const csrfTokenFor = (config: AuthConfig, sessionId: string): string =>
  hmacSha256(config.csrfSecret, `csrf:${sessionId}`).toString('base64url');

export function csrfMatches(session: SessionContext, presented: string | undefined): boolean {
  if (!presented || presented.length > 128) return false;
  return safeEqual(sha256(presented), session.csrfTokenHash);
}

export interface NewSession {
  token: string;
  csrfToken: string;
  sessionId: string;
  maxAgeSeconds: number;
}

export async function createSession(
  tx: Transaction<Database>,
  config: AuthConfig,
  args: { userId: string; now: Date; mfaVerified: boolean; ip: string | null; userAgent: string | null },
): Promise<NewSession> {
  const token = randomToken();
  const sessionId = uuidv7();
  const csrfToken = csrfTokenFor(config, sessionId);
  const expiresAt = new Date(args.now.getTime() + config.absoluteSeconds * 1000);
  const idleExpiresAt = new Date(Math.min(expiresAt.getTime(), args.now.getTime() + config.idleSeconds * 1000));
  await tx
    .insertInto('sessions')
    .values({
      id: sessionId,
      token_hash: sha256(token),
      csrf_token_hash: sha256(csrfToken),
      user_id: args.userId,
      scope: config.scope,
      mfa_verified_at: args.mfaVerified ? args.now : null,
      reauthenticated_at: args.now, // a fresh login counts as recent authentication
      ip: args.ip,
      user_agent: args.userAgent?.slice(0, 512) ?? null,
      last_seen_at: args.now,
      idle_expires_at: idleExpiresAt,
      expires_at: expiresAt,
    })
    .execute();
  return { token, csrfToken, sessionId, maxAgeSeconds: config.absoluteSeconds };
}

/**
 * Loads a live session of THIS surface's scope (a staff session can never authenticate on
 * admin-api and vice versa) and slides the idle expiry at most once a minute.
 */
export async function loadSession(
  db: Kysely<Database>,
  config: AuthConfig,
  token: string,
): Promise<SessionContext | null> {
  const row = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select([
      'sessions.id',
      'sessions.user_id',
      'sessions.scope',
      'sessions.csrf_token_hash',
      'sessions.mfa_verified_at',
      'sessions.reauthenticated_at',
      'sessions.expires_at',
      'sessions.last_seen_at',
    ])
    .where('sessions.token_hash', '=', sha256(token))
    .where('sessions.scope', '=', config.scope)
    .where('sessions.revoked_at', 'is', null)
    .where('sessions.expires_at', '>', sql<Date>`now()`)
    .where('sessions.idle_expires_at', '>', sql<Date>`now()`)
    .where('users.status', '=', 'active')
    .executeTakeFirst();
  if (!row) return null;
  if (Date.now() - new Date(row.last_seen_at).getTime() > 60_000) {
    await db
      .updateTable('sessions')
      .set({
        last_seen_at: sql<Date>`now()`,
        idle_expires_at: sql<Date>`least(expires_at, now() + make_interval(secs => ${config.idleSeconds}::double precision))`,
      })
      .where('id', '=', row.id)
      .execute();
  }
  return {
    sessionId: row.id,
    userId: row.user_id,
    scope: row.scope,
    csrfTokenHash: row.csrf_token_hash,
    mfaVerifiedAt: row.mfa_verified_at,
    reauthenticatedAt: row.reauthenticated_at,
    expiresAt: row.expires_at,
  };
}

export type RevokeReason = 'logout' | 'password_reset' | 'mfa_reset' | 'admin' | 'user_disabled' | 'rotation';

export async function revokeSession(tx: Kysely<Database> | Transaction<Database>, sessionId: string, reason: RevokeReason) {
  await tx
    .updateTable('sessions')
    .set({ revoked_at: sql<Date>`now()`, revoked_reason: reason })
    .where('id', '=', sessionId)
    .where('revoked_at', 'is', null)
    .execute();
}

export async function revokeAllSessions(
  tx: Transaction<Database>,
  userId: string,
  reason: RevokeReason,
  exceptSessionId?: string,
): Promise<number> {
  let q = tx
    .updateTable('sessions')
    .set({ revoked_at: sql<Date>`now()`, revoked_reason: reason })
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null);
  if (exceptSessionId) q = q.where('id', '<>', exceptSessionId);
  const r = await q.executeTakeFirst();
  return Number(r.numUpdatedRows);
}
