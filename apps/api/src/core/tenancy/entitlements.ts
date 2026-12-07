import type { Transaction } from 'kysely';
import { ENTITLEMENT_KEYS, rejected, type EntitlementKey, type LimitKey, type Outcome } from '@lp/contracts';
import type { Database } from '../db/schema.js';
import { lockLimit } from './locks.js';

export type EntitlementValues = Partial<Record<EntitlementKey, unknown>>;

export interface EffectiveEntitlements {
  planCode: string | null;
  subscriptionStatus: string | null;
  values: EntitlementValues;
}

const KNOWN = new Set<string>(ENTITLEMENT_KEYS);
const LIVE = ['trialing', 'active', 'past_due', 'suspended'] as const;

/**
 * Effective entitlements (plan §15.8): the live subscription's plan entitlements, overlaid with
 * `subscriptions.entitlement_overrides` while `overrides_expire_at` is NULL or in the future.
 * A tenant without a live subscription (pending) has no entitlements: every limit is 0.
 */
export async function effectiveEntitlements(tx: Transaction<Database>, tenantId: string, now: Date): Promise<EffectiveEntitlements> {
  const sub = await tx
    .selectFrom('subscriptions as s')
    .innerJoin('plans as p', 'p.id', 's.plan_id')
    .select(['s.plan_id', 's.status', 's.entitlement_overrides', 's.overrides_expire_at', 'p.code'])
    .where('s.tenant_id', '=', tenantId)
    .where('s.status', 'in', LIVE)
    .forShare('s')
    .executeTakeFirst();
  if (!sub) return { planCode: null, subscriptionStatus: null, values: {} };

  const rows = await tx.selectFrom('plan_entitlements').select(['key', 'value']).where('plan_id', '=', sub.plan_id).execute();
  const values: EntitlementValues = {};
  for (const r of rows) if (KNOWN.has(r.key)) values[r.key as EntitlementKey] = r.value;
  if (sub.overrides_expire_at === null || sub.overrides_expire_at > now) {
    for (const [k, v] of Object.entries(sub.entitlement_overrides)) if (KNOWN.has(k)) values[k as EntitlementKey] = v;
  }
  return { planCode: sub.code, subscriptionStatus: sub.status, values };
}

/** null = unlimited; a missing or malformed value counts as 0 (fail closed). */
export function limitOf(e: EffectiveEntitlements, key: LimitKey): number | null {
  if (!(key in e.values)) return 0;
  const v = e.values[key];
  if (v === null) return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0;
}

export const hasFeature = (e: EffectiveEntitlements, key: EntitlementKey): boolean => e.values[key] === true;

/**
 * Limit check INSIDE the creating transaction, after the L1c lock for that metric (§15.8), so two
 * concurrent creations at limit − 1 cannot both pass. `count` must count under the same transaction.
 */
export async function checkLimit(
  tx: Transaction<Database>,
  tenantId: string,
  key: LimitKey,
  entitlements: EffectiveEntitlements | (() => Promise<EffectiveEntitlements>),
  count: () => Promise<number>,
): Promise<Outcome<never> | null> {
  await lockLimit(tx, tenantId, key);
  const resolved = typeof entitlements === 'function' ? await entitlements() : entitlements;
  const limit = limitOf(resolved, key);
  if (limit === null) return null;
  const current = await count();
  return current >= limit ? rejected(402, 'PLAN_LIMIT_REACHED', { key, limit, current }) : null;
}
