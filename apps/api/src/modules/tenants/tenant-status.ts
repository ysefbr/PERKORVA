import type { Transaction } from 'kysely';
import { rejected, type Outcome, type TenantStatus } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import { walletTenantChanged } from '../../core/events/wallet-signals.js';

/** Allowed transitions (plan §14.2). Every change goes through transitionTenant. */
export const TENANT_TRANSITIONS: Readonly<Record<TenantStatus, readonly TenantStatus[]>> = {
  pending: ['trial', 'active', 'archived'],
  trial: ['active', 'past_due'],
  active: ['past_due', 'cancelled'],
  past_due: ['active', 'suspended'],
  suspended: ['active', 'cancelled'],
  cancelled: ['active', 'archived'],
  archived: [],
};

export interface TransitionInput {
  tenantId: string;
  to: TenantStatus;
  reason: string;
  now: Date;
  actor: { type: 'user' | 'platform' | 'system'; userId?: string | null; membershipId?: string | null };
  /** Required for → trial. */
  trialEndsAt?: Date;
  /** Required for → past_due. */
  graceEndsAt?: Date;
}

/**
 * Tenant status transition (plan §14.2): L1 `FOR UPDATE`, validation, timestamps and the audit row in
 * the caller's transaction. Wallet passes follow through `wallet.tenant_changed` (P11).
 */
export async function transitionTenant(tx: Transaction<Database>, input: TransitionInput): Promise<Outcome<{ from: TenantStatus; to: TenantStatus }>> {
  const row = await tx.selectFrom('tenants').select('status').where('id', '=', input.tenantId).forUpdate().executeTakeFirst();
  if (!row) return rejected(404, 'TENANT_NOT_FOUND');
  const from = row.status;
  if (!TENANT_TRANSITIONS[from].includes(input.to)) {
    return rejected(409, 'INVALID_TRANSITION', { from, to: input.to });
  }
  if (input.to === 'trial' && !input.trialEndsAt) throw new Error('transitionTenant: trialEndsAt required');
  if (input.to === 'past_due' && !input.graceEndsAt) throw new Error('transitionTenant: graceEndsAt required');

  await tx
    .updateTable('tenants')
    .set({
      status: input.to,
      status_changed_at: input.now,
      ...(input.to === 'trial' ? { trial_ends_at: input.trialEndsAt! } : {}),
      ...(input.to === 'past_due' ? { grace_ends_at: input.graceEndsAt! } : {}),
      ...(input.to === 'active' ? { grace_ends_at: null, cancelled_at: null } : {}),
      ...(input.to === 'cancelled' ? { cancelled_at: input.now } : {}),
      ...(input.to === 'archived' ? { archived_at: input.now } : {}),
    })
    .where('id', '=', input.tenantId)
    .execute();

  await recordAudit(tx, {
    tenantId: input.tenantId,
    actorType: input.actor.type,
    actorUserId: input.actor.userId ?? null,
    actorMembershipId: input.actor.membershipId ?? null,
    action: 'tenant.status_changed',
    targetType: 'tenant',
    targetId: input.tenantId,
    reason: input.reason,
    metadata: { from, to: input.to },
  });
  // §18.5: passes show the program state; archiving revokes them (handled by wallet.tenant_changed).
  await walletTenantChanged(tx, input.tenantId);
  return { kind: 'ok', status: 200, body: { from, to: input.to } };
}
