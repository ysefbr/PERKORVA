import type { Kysely, Transaction } from 'kysely';
import { emailHash } from '../crypto/crypto.js';
import type { AuthEventType, Database, SessionScope } from '../db/schema.js';
import { currentRequestId } from '../http/request-context.js';
import { uuidv7 } from '../ids.js';

/**
 * Audit trail (plan §9.4). Written in the CALLER's transaction so an audit row exists if and only
 * if the audited change committed. Under lp_app, RLS only allows rows of the current tenant.
 */
export interface AuditEvent {
  tenantId: string | null;
  actorType: 'user' | 'platform' | 'system' | 'customer';
  actorUserId?: string | null;
  actorMembershipId?: string | null;
  action: string; // e.g. 'visit.voided'
  targetType?: string;
  targetId?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

export async function recordAudit(tx: Transaction<Database>, e: AuditEvent): Promise<void> {
  await tx
    .insertInto('audit_logs')
    .values({
      id: uuidv7(),
      tenant_id: e.tenantId,
      actor_type: e.actorType,
      actor_user_id: e.actorUserId ?? null,
      actor_membership_id: e.actorMembershipId ?? null,
      action: e.action,
      target_type: e.targetType ?? null,
      target_id: e.targetId ?? null,
      reason: e.reason ?? null,
      metadata: e.metadata ?? {},
      ip: e.ip ?? null,
      user_agent: e.userAgent ?? null,
      request_id: currentRequestId() ?? null,
    })
    .execute();
}

/** Global authentication events (no tenant): logins, lockouts, MFA, password resets (plan §9.2). */
export async function recordAuthEvent(
  db: Kysely<Database> | Transaction<Database>,
  e: { event: AuthEventType; surface: SessionScope; userId?: string | null; email?: string; ip: string | null; userAgent: string | null },
): Promise<void> {
  await db
    .insertInto('auth_events')
    .values({
      id: uuidv7(),
      user_id: e.userId ?? null,
      email_hash: e.userId ? null : e.email ? emailHash(e.email) : null,
      event: e.event,
      surface: e.surface,
      ip: e.ip,
      user_agent: e.userAgent,
    })
    .execute();
}
