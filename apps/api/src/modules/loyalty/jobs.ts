import { sql, type Kysely } from 'kysely';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { checkInvariants, type Violation } from './engine.js';
import { toEntry, type Tx } from './store.js';
import { walletCustomerChanged } from '../../core/events/wallet-signals.js';

/**
 * Loyalty jobs (plan §11.13 T7). Expiry runs ONE customer per transaction (L2 → L5), so it never
 * holds two customers' locks. Reconciliation checks the invariants on recently changed customers,
 * audits violations and never fixes them.
 */
const system = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

/** loyalty.expire_rewards (hourly): every available reward past expires_at becomes expired. */
export async function expireDueRewards(db: Kysely<Database>, at: Date = new Date()): Promise<{ tenants: number; rewards: number }> {
  const { rows } = await sql<{ id: string }>`select t as id from tenants_with_due_rewards(${at}) t`.execute(db);
  let rewards = 0;
  for (const { id: tenantId } of rows) {
    const customers = await withTenantTx(db, system(tenantId), (tx, now) =>
      tx.selectFrom('rewards').select('customer_id').distinct().where('tenant_id', '=', tenantId).where('status', '=', 'available').where('expires_at', '<=', now).execute(),
    );
    for (const { customer_id: customerId } of customers) {
      rewards += await withTenantTx(
        db,
        system(tenantId),
        async (tx, now) => {
          await tx.selectFrom('customers').select('id').where('tenant_id', '=', tenantId).where('id', '=', customerId).forNoKeyUpdate().execute(); // L2
          const due = await tx
            .selectFrom('rewards')
            .select('id')
            .where('tenant_id', '=', tenantId)
            .where('customer_id', '=', customerId)
            .where('status', '=', 'available')
            .where('expires_at', '<=', now)
            .orderBy('id')
            .forNoKeyUpdate()
            .execute(); // L5
          for (const r of due) {
            await tx.updateTable('rewards').set({ status: 'expired', expired_at: now }).where('tenant_id', '=', tenantId).where('id', '=', r.id).where('status', '=', 'available').execute();
            await recordAudit(tx, { tenantId, actorType: 'system', action: 'reward.expired', targetType: 'reward', targetId: r.id, metadata: { trigger: 'job' } });
          }
          if (due.length) await walletCustomerChanged(tx, tenantId, customerId);
          return due.length;
        },
        { statementTimeout: '60s' },
      );
    }
  }
  return { tenants: rows.length, rewards };
}

/**
 * Checks I1–I6, I8, I10 (engine) and I11, I13 (here) for one customer over ALL rows, superseded
 * cycles included. Read-only.
 */
export async function reconcileCustomer(tx: Tx, tenantId: string, customerId: string): Promise<Violation[]> {
  const [cycles, entries, rewards, visits, versions] = await Promise.all([
    tx.selectFrom('loyalty_cycles').selectAll().where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).execute(),
    tx.selectFrom('loyalty_ledger_entries').selectAll().where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).execute(),
    tx.selectFrom('rewards').selectAll().where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).execute(),
    tx.selectFrom('visits').select(['id', 'points', 'status', 'void_effect', 'eligible_amount_minor']).where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).execute(),
    tx.selectFrom('loyalty_program_versions').select(['id', 'reward_type', 'reward_service_id', 'reward_discount_bp', 'reward_amount_minor']).where('tenant_id', '=', tenantId).execute(),
  ]);
  const state = {
    cycles: cycles.map((c) => ({
      id: c.id,
      sequenceNo: c.sequence_no,
      versionId: c.program_version_id,
      requiredPoints: c.required_points,
      earnedPoints: c.earned_points,
      status: c.status,
      startedAt: c.started_at,
      completedAt: c.completed_at,
      replacesCycleId: c.replaces_cycle_id,
    })),
    entries: entries.map(toEntry),
    rewards: rewards.map((r) => ({
      id: r.id,
      cycleId: r.cycle_id,
      versionId: r.program_version_id,
      definition: { type: 'custom' as const, name: r.name, description: r.description },
      status: r.status,
      issuedAt: r.issued_at,
      expiresAt: r.expires_at,
      cancelKind: r.cancel_kind,
      issuedByRecalculationId: r.issued_by_recalculation_id,
    })),
  };
  const v = checkInvariants(
    state,
    visits.map((x) => ({ id: x.id, points: x.points, status: x.status, voidEffect: x.void_effect, eligibleAmountMinor: x.eligible_amount_minor === null ? null : Number(x.eligible_amount_minor) })),
  );
  // I11: each reward's typed fields equal its version's reward definition.
  for (const r of rewards) {
    const ver = versions.find((x) => x.id === r.program_version_id);
    const same =
      ver &&
      ver.reward_type === r.reward_type &&
      (ver.reward_service_id ?? null) === (r.service_id ?? null) &&
      (ver.reward_discount_bp ?? null) === (r.discount_bp ?? null) &&
      (ver.reward_amount_minor === null ? null : Number(ver.reward_amount_minor)) === (r.amount_minor === null ? null : Number(r.amount_minor));
    if (!same) v.push({ invariant: 'I11', detail: `reward ${r.id} differs from its version` });
  }
  // I13: partial refunds of a visit never exceed its eligible amount.
  for (const visit of visits) {
    const refunded = entries.filter((e) => e.related_visit_id === visit.id && e.adjustment_kind === 'partial_refund').reduce((s, e) => s + Number(e.refund_amount_minor), 0);
    if (refunded > 0 && (visit.eligible_amount_minor === null || refunded > Number(visit.eligible_amount_minor))) v.push({ invariant: 'I13', detail: `visit ${visit.id} refunded ${refunded}` });
  }
  return v;
}

/** loyalty.reconcile_tenant (nightly): customers changed since `since`; violations are audited. */
export async function reconcileTenant(db: Kysely<Database>, tenantId: string, since: Date): Promise<{ customers: number; violations: Violation[] }> {
  return withTenantTx(
    db,
    system(tenantId),
    async (tx) => {
      const changed = await tx
        .selectFrom('loyalty_ledger_entries')
        .select('customer_id')
        .where('tenant_id', '=', tenantId)
        .where('created_at', '>=', since)
        .union(tx.selectFrom('visits').select('customer_id').where('tenant_id', '=', tenantId).where('updated_at', '>=', since))
        .union(tx.selectFrom('rewards').select('customer_id').where('tenant_id', '=', tenantId).where('updated_at', '>=', since))
        .execute();
      const all: Violation[] = [];
      for (const { customer_id } of changed) {
        const v = await reconcileCustomer(tx, tenantId, customer_id);
        if (v.length) {
          await recordAudit(tx, { tenantId, actorType: 'system', action: 'security.loyalty_reconciliation_violation', targetType: 'customer', targetId: customer_id, metadata: { violations: v } });
          all.push(...v);
        }
      }
      return { customers: changed.length, violations: all };
    },
    { statementTimeout: '60s' },
  );
}

/** Fan-out helper for the nightly job: tenants with loyalty activity since `since`. */
export async function tenantsWithActivity(db: Kysely<Database>, since: Date): Promise<string[]> {
  const { rows } = await sql<{ id: string }>`select t as id from tenants_with_loyalty_activity(${since}) t`.execute(db);
  return rows.map((r) => r.id);
}
