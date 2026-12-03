import { sql, type Kysely } from 'kysely';
import { ok, pickLocalized } from '@lp/contracts';
import type { Database, Localized } from '../../core/db/schema.js';

/**
 * Loyalty monitor (plan §17 "loyalty monitor", §24 A-16): programs by category, earning model and
 * reward type; businesses without an active program; median days to first reward per category; and
 * anomaly rates per business over the last 30 days. Aggregates only — no customer data.
 */

/** Anomaly thresholds (ADR 0013): rates need at least MIN_VISITS visits to be meaningful. */
export const ANOMALY = {
  windowDays: 30,
  minVisits: 20,
  overrideRate: 0.2,
  cooldownOverrideRate: 0.5,
  reviewRate: 0.3,
  largeAdjustments: 3,
  writeOffs: 5,
} as const;

export interface TenantRates {
  tenantId: string;
  visits: number;
  amountOverrides: number;
  cooldownOverrides: number;
  flagged: number;
  writeOffs: number;
  largeAdjustments: number;
  overrideRate: number;
  cooldownOverrideRate: number;
  reviewRate: number;
  flags: string[];
}

const rate = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 1000 : 0);

/** Per-business rates and flags; `tenantId` restricts to one business (A-04 Loyalty tab). */
export async function tenantRates(db: Kysely<Database>, now: Date, tenantId?: string): Promise<TenantRates[]> {
  const since = new Date(now.getTime() - ANOMALY.windowDays * 86_400_000);
  const only = tenantId ? sql`and v.tenant_id = ${tenantId}` : sql``;
  const onlyL = tenantId ? sql`and l.tenant_id = ${tenantId}` : sql``;
  const { rows } = await sql<{ tenant_id: string; visits: number; overrides: number; cooldown: number; flagged: number; write_offs: number; large_adj: number }>`
    with v as (
      select v.tenant_id,
             count(*)::int as visits,
             count(*) filter (where v.amount_source = 'override')::int as overrides,
             count(*) filter (where v.cooldown_overridden)::int as cooldown,
             count(*) filter (where v.review_status <> 'not_required')::int as flagged,
             count(*) filter (where v.void_effect = 'written_off_settled')::int as write_offs
        from visits v where v.occurred_at >= ${since} ${only}
       group by v.tenant_id
    ), a as (
      select l.tenant_id, count(*)::int as large_adj
        from loyalty_ledger_entries l join loyalty_cycles c on c.id = l.cycle_id
       where l.adjustment_kind in ('goodwill', 'correction') and l.created_at >= ${since}
         and abs(l.points) * 2 >= c.required_points ${onlyL}
       group by l.tenant_id
    )
    select coalesce(v.tenant_id, a.tenant_id) as tenant_id, coalesce(v.visits, 0) as visits, coalesce(v.overrides, 0) as overrides,
           coalesce(v.cooldown, 0) as cooldown, coalesce(v.flagged, 0) as flagged, coalesce(v.write_offs, 0) as write_offs,
           coalesce(a.large_adj, 0) as large_adj
      from v full join a on a.tenant_id = v.tenant_id`.execute(db);
  return rows.map((r) => {
    const t: TenantRates = {
      tenantId: r.tenant_id,
      visits: r.visits,
      amountOverrides: r.overrides,
      cooldownOverrides: r.cooldown,
      flagged: r.flagged,
      writeOffs: r.write_offs,
      largeAdjustments: r.large_adj,
      overrideRate: rate(r.overrides, r.visits),
      cooldownOverrideRate: rate(r.cooldown, r.visits),
      reviewRate: rate(r.flagged, r.visits),
      flags: [],
    };
    if (r.visits >= ANOMALY.minVisits) {
      if (t.overrideRate > ANOMALY.overrideRate) t.flags.push('high_override_rate');
      if (t.cooldownOverrideRate > ANOMALY.cooldownOverrideRate) t.flags.push('high_cooldown_override_rate');
      if (t.reviewRate > ANOMALY.reviewRate) t.flags.push('high_review_rate');
    }
    if (r.large_adj >= ANOMALY.largeAdjustments) t.flags.push('large_adjustments');
    if (r.write_offs >= ANOMALY.writeOffs) t.flags.push('many_write_offs');
    return t;
  });
}

/** GET /platform/loyalty-monitor?categoryCode&earningModel */
export async function loyaltyMonitor(db: Kysely<Database>, now: Date, q: { categoryCode?: string | undefined; earningModel?: string | undefined; locale: 'fr' | 'ar' | 'en' }) {
  const cat = q.categoryCode ? sql`and c.code = ${q.categoryCode}` : sql``;
  const model = q.earningModel ? sql`and v.earning_model = ${q.earningModel}` : sql``;
  const live = sql`t.status in ('trial','active','past_due')`;

  const distribution = await sql<{ code: string; name: Localized; earning_model: string; reward_type: string; status: string; n: number }>`
    select c.code, c.name, v.earning_model, v.reward_type, p.status, count(*)::int as n
      from loyalty_programs p
      join loyalty_program_versions v on v.id = p.current_version_id
      join tenants t on t.id = p.tenant_id
      join business_categories c on c.id = t.category_id
     where ${live} ${cat} ${model}
     group by c.code, c.name, v.earning_model, v.reward_type, p.status
     order by c.code, v.earning_model, v.reward_type`.execute(db);

  const withoutActive = await sql<{ id: string; name: string; slug: string; status: string; code: string; program_status: string | null }>`
    select t.id, t.name, t.slug, t.status, c.code, p.status as program_status
      from tenants t
      join business_categories c on c.id = t.category_id
      left join loyalty_programs p on p.tenant_id = t.id
     where ${live} and (p.id is null or p.status <> 'active') ${cat}
     order by t.created_at desc limit 200`.execute(db);

  // Days from program activation to the business's first reward, median per category.
  const firstReward = await sql<{ code: string; name: Localized; median_days: number | null; programs: number }>`
    with firsts as (
      select p.tenant_id, extract(epoch from (min(r.issued_at) - p.activated_at)) / 86400 as days
        from loyalty_programs p join rewards r on r.program_id = p.id
       where p.activated_at is not null
       group by p.tenant_id, p.activated_at
    )
    select c.code, c.name, round(percentile_cont(0.5) within group (order by f.days)::numeric, 1)::float as median_days, count(*)::int as programs
      from firsts f join tenants t on t.id = f.tenant_id join business_categories c on c.id = t.category_id
     where true ${cat}
     group by c.code, c.name order by c.code`.execute(db);

  const rates = (await tenantRates(db, now)).filter((r) => r.flags.length);
  const names = rates.length
    ? await db
        .selectFrom('tenants as t')
        .innerJoin('business_categories as c', 'c.id', 't.category_id')
        .select(['t.id', 't.name', 't.slug', 'c.code'])
        .where('t.id', 'in', rates.map((r) => r.tenantId))
        .execute()
    : [];
  const byId = new Map(names.map((n) => [n.id, n]));
  const anomalies = rates
    .map((r) => ({ ...r, tenant: byId.get(r.tenantId) }))
    .filter((r) => r.tenant && (!q.categoryCode || r.tenant.code === q.categoryCode))
    .map((r) => ({ ...r, tenant: { id: r.tenantId, name: r.tenant!.name, slug: r.tenant!.slug, categoryCode: r.tenant!.code } }));

  return ok({
    windowDays: ANOMALY.windowDays,
    thresholds: ANOMALY,
    distribution: distribution.rows.map((d) => ({ categoryCode: d.code, categoryName: pickLocalized(d.name, q.locale), earningModel: d.earning_model, rewardType: d.reward_type, programStatus: d.status, count: d.n })),
    withoutActiveProgram: withoutActive.rows.map((t) => ({ id: t.id, name: t.name, slug: t.slug, status: t.status, categoryCode: t.code, programStatus: t.program_status ?? 'none' })),
    firstRewardDays: firstReward.rows.map((f) => ({ categoryCode: f.code, categoryName: pickLocalized(f.name, q.locale), medianDays: f.median_days, programs: f.programs })),
    anomalies,
  });
}
