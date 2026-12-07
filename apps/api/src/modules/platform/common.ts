import type { Request } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Database } from '../../core/db/schema.js';
import { ProblemError } from '../../core/http/problem.js';
import { clientIp, userAgent } from '../../core/auth/middleware.js';
import { recordAudit } from '../../core/audit/audit.js';
import type { EmailSender } from '../../core/email/email.js';
import type { JobQueue } from '../../core/jobs/boss.js';
import type { ObjectStore } from '../../core/storage/object-store.js';

/** Shared pieces of the platform administration API (admin-api, lp_platform, plan §19.11, §24). */
export type Tx = Transaction<Database>;

export interface PlatformDeps {
  db: Kysely<Database>;
  email: EmailSender;
  /** Staff app base URL for links in support emails (invitations). */
  appUrl: string;
  jobs?: JobQueue;
  store?: ObjectStore;
}

export interface Actor {
  userId: string;
  ip: string | null;
  userAgent: string | null;
}

export const actorOf = (req: Request): Actor => ({ userId: req.session!.userId, ip: clientIp(req), userAgent: userAgent(req) });

/** Transaction context for writes into a tenant's rows by a platform user. */
export const pctx = (tenantId: string, userId: string) => ({ tenantId, userId, actorType: 'platform' as const });

/**
 * §5.9: every read of a tenant's operational data needs `X-Access-Reason` (10–500 characters).
 * The reason is then written to audit_logs in the same transaction, before data is returned.
 */
export function accessReason(req: Request): string {
  const r = req.header('x-access-reason')?.trim() ?? '';
  if (r.length < 10 || r.length > 500) {
    throw new ProblemError('VALIDATION_FAILED', 'X-Access-Reason header required', {}, [{ path: 'X-Access-Reason', code: 'too_short', message: '10–500 characters' }]);
  }
  return r;
}

export async function platformAudit(
  tx: Tx,
  actor: Actor,
  e: { tenantId: string | null; action: string; targetType?: string; targetId?: string; reason?: string; metadata?: Record<string, unknown> },
): Promise<void> {
  await recordAudit(tx, {
    tenantId: e.tenantId,
    actorType: 'platform',
    actorUserId: actor.userId,
    action: e.action,
    ...(e.targetType ? { targetType: e.targetType } : {}),
    ...(e.targetId ? { targetId: e.targetId } : {}),
    ...(e.reason ? { reason: e.reason } : {}),
    metadata: e.metadata ?? {},
    ip: actor.ip,
    userAgent: actor.userAgent,
  });
}

export function cursorFilter(c: string | undefined): { at: Date; id: string } | null {
  if (!c) return null;
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|');
  const d = new Date(at ?? '');
  return Number.isNaN(d.getTime()) || !id ? null : { at: d, id };
}
export const cursorOf = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');

export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
