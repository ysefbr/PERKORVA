import type { Transaction } from 'kysely';
import { ENTITLEMENT_KEYS, rejected, type EntitlementKey, type LimitKey, type Outcome } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';
import type { EffectiveEntitlements, EntitlementValues } from '../../core/tenancy/entitlements.js';
import { limitOf } from '../../core/tenancy/entitlements.js';
import { lockLimit } from '../../core/tenancy/locks.js';
import { countActiveBranches } from '../branches/branches.service.js';
import { countActiveCustomers } from '../customers/customers.service.js';
import { countActiveServices } from '../services/services.service.js';
import { countSeats } from '../team/members.service.js';

/** Usage against plan limits (B-16 usage bars, §15.8 downgrade rules). Counts match the creation checks. */
type Tx = Transaction<Database>;

export const LIMIT_KEYS: readonly LimitKey[] = ['customers_limit', 'seats_limit', 'branches_limit', 'services_limit'];

export async function currentUsage(tx: Tx, tenantId: string): Promise<Record<LimitKey, number>> {
  const [customers, seats, branches, services] = await Promise.all([
    countActiveCustomers(tx, tenantId)(),
    countSeats(tx, tenantId)(),
    countActiveBranches(tx, tenantId)(),
    countActiveServices(tx, tenantId)(),
  ]);
  return { customers_limit: customers, seats_limit: seats, branches_limit: branches, services_limit: services };
}

/** Earning model of the program in use (active or paused, with a current version), else null. */
export async function earningModelInUse(tx: Tx, tenantId: string): Promise<string | null> {
  const row = await tx
    .selectFrom('loyalty_programs as p')
    .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.id', '=', 'p.current_version_id').onRef('v.tenant_id', '=', 'p.tenant_id'))
    .select('v.earning_model')
    .where('p.tenant_id', '=', tenantId)
    .where('p.status', 'in', ['active', 'paused'])
    .executeTakeFirst();
  return row?.earning_model ?? null;
}

const KNOWN = new Set<string>(ENTITLEMENT_KEYS);

/** A plan's entitlements overlaid with the subscription's live overrides (§15.8). */
export async function planEntitlements(
  tx: Tx,
  planId: string,
  overrides: Record<string, unknown>,
  overridesExpireAt: Date | null,
  now: Date,
): Promise<EffectiveEntitlements> {
  const rows = await tx.selectFrom('plan_entitlements').select(['key', 'value']).where('plan_id', '=', planId).execute();
  const values: EntitlementValues = {};
  for (const r of rows) if (KNOWN.has(r.key)) values[r.key as EntitlementKey] = r.value;
  if (overridesExpireAt === null || overridesExpireAt > now) {
    for (const [k, v] of Object.entries(overrides)) if (KNOWN.has(k)) values[k as EntitlementKey] = v;
  }
  return { planCode: null, subscriptionStatus: null, values };
}

/**
 * Refuses a plan whose limits are below current usage, or whose `earning_models` exclude the model the
 * program uses (`409 DOWNGRADE_EXCEEDS_USAGE`, §15.8). Takes the L1c locks so a concurrent creation
 * cannot slip in between the check and the change.
 */
export async function checkDowngrade(tx: Tx, tenantId: string, target: EffectiveEntitlements): Promise<Outcome<never> | null> {
  for (const key of [...LIMIT_KEYS].sort()) await lockLimit(tx, tenantId, key);
  const usage = await currentUsage(tx, tenantId);
  for (const key of LIMIT_KEYS) {
    const limit = limitOf(target, key);
    if (limit !== null && usage[key] > limit) return rejected(409, 'DOWNGRADE_EXCEEDS_USAGE', { key, limit, current: usage[key] });
  }
  const model = await earningModelInUse(tx, tenantId);
  const allowed = Array.isArray(target.values.earning_models) ? (target.values.earning_models as string[]) : [];
  if (model && !allowed.includes(model)) {
    return rejected(409, 'DOWNGRADE_EXCEEDS_USAGE', { key: 'earning_models', current: model, allowed });
  }
  return null;
}
