import { formatReward, type AppLocale } from '@lp/contracts';
import type { Tx } from './store.js';

/**
 * Customer progress for screens (threshold wording, §11.17): "3 of 8 washes" and the available
 * rewards. Read-only; the ledger stays the source of truth and is never shown as a balance.
 */
export interface Progress {
  cycleId: string;
  sequenceNo: number;
  earnedPoints: number;
  requiredPoints: number;
  unitLabelSingular: string;
  unitLabelPlural: string;
  rewardText: string;
}

export interface AvailableReward {
  id: string;
  type: string;
  name: string;
  text: string;
  issuedAt: Date;
  expiresAt: Date | null;
}

export interface CustomerLoyalty {
  progress: Progress | null;
  availableRewards: AvailableReward[];
}

const rewardText = (r: { reward_type: string; reward_name?: string; name?: string; reward_discount_bp?: number | null; discount_bp?: number | null; reward_amount_minor?: string | number | null; amount_minor?: string | number | null }, locale: AppLocale, currency: string) =>
  formatReward(
    {
      type: r.reward_type as 'custom',
      name: (r.reward_name ?? r.name)!,
      discountBp: r.reward_discount_bp ?? r.discount_bp ?? null,
      amountMinor: (r.reward_amount_minor ?? r.amount_minor) === null || (r.reward_amount_minor ?? r.amount_minor) === undefined ? null : Number(r.reward_amount_minor ?? r.amount_minor),
    },
    locale,
    currency,
  );

/** Progress and available rewards for several customers of one tenant (one program, MVP). */
export async function loyaltyFor(tx: Tx, tenantId: string, customerIds: string[], locale: AppLocale): Promise<Map<string, CustomerLoyalty>> {
  const out = new Map<string, CustomerLoyalty>(customerIds.map((id) => [id, { progress: null, availableRewards: [] }]));
  if (!customerIds.length) return out;
  const tenant = await tx.selectFrom('tenants').select('currency').where('id', '=', tenantId).executeTakeFirstOrThrow();
  const [cycles, rewards] = await Promise.all([
    tx
      .selectFrom('loyalty_cycles as c')
      .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'c.tenant_id').onRef('v.id', '=', 'c.program_version_id'))
      .select(['c.id', 'c.customer_id', 'c.sequence_no', 'c.earned_points', 'c.required_points', 'v.unit_label_singular', 'v.unit_label_plural', 'v.reward_type', 'v.reward_name', 'v.reward_discount_bp', 'v.reward_amount_minor'])
      .where('c.tenant_id', '=', tenantId)
      .where('c.customer_id', 'in', customerIds)
      .where('c.status', '=', 'active')
      .execute(),
    tx
      .selectFrom('rewards')
      .select(['id', 'customer_id', 'reward_type', 'name', 'discount_bp', 'amount_minor', 'currency', 'issued_at', 'expires_at'])
      .where('tenant_id', '=', tenantId)
      .where('customer_id', 'in', customerIds)
      .where('status', '=', 'available')
      .orderBy('issued_at')
      .execute(),
  ]);
  for (const c of cycles) {
    out.get(c.customer_id)!.progress = {
      cycleId: c.id,
      sequenceNo: c.sequence_no,
      earnedPoints: c.earned_points,
      requiredPoints: c.required_points,
      unitLabelSingular: c.unit_label_singular,
      unitLabelPlural: c.unit_label_plural,
      rewardText: rewardText(c, locale, tenant.currency),
    };
  }
  for (const r of rewards) {
    out.get(r.customer_id)!.availableRewards.push({
      id: r.id,
      type: r.reward_type,
      name: r.name,
      text: rewardText(r, locale, r.currency ?? tenant.currency),
      issuedAt: r.issued_at,
      expiresAt: r.expires_at,
    });
  }
  // A customer without a cycle yet starts at 0 of the CURRENT version's threshold.
  const missing = customerIds.filter((id) => !out.get(id)!.progress);
  if (missing.length) {
    const current = await tx
      .selectFrom('loyalty_programs as p')
      .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
      .select(['v.required_points', 'v.unit_label_singular', 'v.unit_label_plural', 'v.reward_type', 'v.reward_name', 'v.reward_discount_bp', 'v.reward_amount_minor'])
      .where('p.tenant_id', '=', tenantId)
      .executeTakeFirst();
    if (current) {
      for (const id of missing) {
        out.get(id)!.progress = {
          cycleId: '',
          sequenceNo: 0,
          earnedPoints: 0,
          requiredPoints: current.required_points,
          unitLabelSingular: current.unit_label_singular,
          unitLabelPlural: current.unit_label_plural,
          rewardText: rewardText(current, locale, tenant.currency),
        };
      }
    }
  }
  return out;
}

export const rewardTextOf = rewardText;

/** Scanner context (§12.3 resolve): the earning model that applies and any active cooldown. */
export async function scanContext(tx: Tx, tenantId: string, customerId: string, now: Date): Promise<{ earningModel: string | null; cooldownUntil: Date | null }> {
  const p = await tx
    .selectFrom('loyalty_programs as p')
    .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
    .select(['p.status', 'v.earning_model', 'v.min_minutes_between_visits'])
    .where('p.tenant_id', '=', tenantId)
    .executeTakeFirst();
  if (!p) return { earningModel: null, cooldownUntil: null };
  const active = await tx
    .selectFrom('loyalty_cycles as c')
    .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'c.tenant_id').onRef('v.id', '=', 'c.program_version_id'))
    .select('v.earning_model')
    .where('c.tenant_id', '=', tenantId)
    .where('c.customer_id', '=', customerId)
    .where('c.status', '=', 'active')
    .executeTakeFirst();
  let until: Date | null = null;
  if (p.min_minutes_between_visits > 0) {
    const last = await tx
      .selectFrom('visits')
      .select((eb) => eb.fn.max('occurred_at').as('at'))
      .where('tenant_id', '=', tenantId)
      .where('customer_id', '=', customerId)
      .where('status', '=', 'confirmed')
      .where('points', '>', 0)
      .executeTakeFirst();
    const at = last?.at ? new Date(last.at as Date) : null;
    if (at) {
      const u = new Date(at.getTime() + p.min_minutes_between_visits * 60_000);
      if (u > now) until = u;
    }
  }
  return { earningModel: active?.earning_model ?? p.earning_model, cooldownUntil: until };
}

/** Services of the customer's last confirmed visit: the visit form's default selection (B-08). */
export async function lastServiceIds(tx: Tx, tenantId: string, customerId: string): Promise<string[]> {
  const v = await tx
    .selectFrom('visits')
    .select('id')
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('status', '=', 'confirmed')
    .orderBy('occurred_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!v) return [];
  const lines = await tx.selectFrom('visit_services').select('service_id').where('tenant_id', '=', tenantId).where('visit_id', '=', v.id).execute();
  return lines.map((l) => l.service_id);
}
