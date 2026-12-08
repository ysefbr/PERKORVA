import { sql, type Kysely } from 'kysely';
import { ok, rejected } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { effectiveEntitlements, hasFeature, type TenantContext } from '../../core/tenancy/index.js';
import { readSettings } from '../tenants/index.js';

/**
 * Analytics (plan §17, §19.7): SQL over operational tables, always filtered by tenant, with day and
 * month boundaries in the BUSINESS's time zone. Definitions are identical for every category; only
 * labels (the unit label) change. Advanced metrics need the `analytics_advanced` entitlement.
 */
type Tx = Parameters<Parameters<typeof withTenantTx>[2]>[0];
const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });
const n = (v: unknown) => Number(v ?? 0);
const visitBranchScope = (t: TenantContext, alias: '' | 'v' = '') =>
  t.branchIds.length > 0
    ? alias === 'v'
      ? sql`and v.branch_id = any(${t.branchIds}::uuid[])`
      : sql`and branch_id = any(${t.branchIds}::uuid[])`
    : sql``;
const branchTableScope = (t: TenantContext) =>
  t.branchIds.length > 0 ? sql`and b.id = any(${t.branchIds}::uuid[])` : sql``;

async function tenantFacts(tx: Tx, tenantId: string) {
  const t = await tx.selectFrom('tenants').select(['timezone', 'settings', 'currency']).where('id', '=', tenantId).executeTakeFirstOrThrow();
  const unit = await tx
    .selectFrom('loyalty_programs as p')
    .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
    .select(['v.unit_label_plural', 'v.unit_label_singular', 'v.earning_model', 'v.points_per_visit'])
    .where('p.tenant_id', '=', tenantId)
    .executeTakeFirst();
  return {
    tz: t.timezone,
    settings: readSettings(t.settings),
    currency: t.currency,
    unitLabelPlural: unit?.unit_label_plural ?? null,
    unitLabelSingular: unit?.unit_label_singular ?? null,
    /** One point per visit: the points total is the visit count again, so the home page leaves it out. */
    pointsAreVisits: unit?.earning_model === 'per_visit' && unit.points_per_visit === 1,
  };
}

/** Start of the business's current day / month / a day offset, as timestamptz. */
const startOfDay = (tz: string, offsetDays = 0) => sql<Date>`(date_trunc('day', now() at time zone ${tz}) - make_interval(days => ${offsetDays})) at time zone ${tz}`;
const startOfMonth = (tz: string) => sql<Date>`date_trunc('month', now() at time zone ${tz}) at time zone ${tz}`;

/** GET /t/{slug}/analytics/overview (B-03 tiles and "Needs attention"). */
export function overview(db: Kysely<Database>, t: TenantContext, userId: string) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const f = await tenantFacts(tx, t.tenantId);
    const advanced = hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'analytics_advanced');
    const tid = t.tenantId;
    const { rows } = await sql<Record<string, unknown>>`
      select
        (select count(*) from customers where tenant_id = ${tid} and status <> 'anonymized') as customers,
        (select count(*) from customers where tenant_id = ${tid} and status <> 'anonymized' and created_at >= now() - interval '30 days') as new_customers_30d,
        (select count(distinct customer_id) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= now() - interval '60 days' ${visitBranchScope(t)}) as active_customers,
        (select count(*) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= ${startOfDay(f.tz)} ${visitBranchScope(t)}) as visits_today,
        (select count(*) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= ${startOfDay(f.tz, 7)} and occurred_at < ${startOfDay(f.tz, 6)} ${visitBranchScope(t)}) as visits_same_day_last_week,
        (select count(*) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= ${startOfMonth(f.tz)} ${visitBranchScope(t)}) as visits_month,
        (select coalesce(sum(points), 0) from loyalty_ledger_entries where tenant_id = ${tid} and entry_type = 'visit_earn' and effective_at >= ${startOfMonth(f.tz)}) as points_month,
        (select count(*) from rewards where tenant_id = ${tid} and status = 'available') as rewards_available,
        (select count(*) from rewards where tenant_id = ${tid} and status = 'redeemed' and redeemed_at >= now() - interval '30 days') as rewards_redeemed_30d,
        (select count(*) from rewards where tenant_id = ${tid} and status = 'available' and expires_at is not null and expires_at <= now() + interval '7 days') as rewards_expiring_7d,
        (select count(*) from visits where tenant_id = ${tid} and review_status = 'pending' ${visitBranchScope(t)}) as pending_reviews,
        (select count(*) from customers where tenant_id = ${tid} and status = 'active'
           and coalesce(last_visit_at, created_at) < now() - make_interval(days => ${f.settings.inactiveCustomerDays})) as inactive_customers,
        (select count(*) from visits where tenant_id = ${tid} and void_effect = 'written_off_settled' and voided_at >= ${startOfMonth(f.tz)} ${visitBranchScope(t)}) as write_offs_month`.execute(tx);
    const r = rows[0]!;
    let retention90d: number | null = null;
    if (advanced) {
      const ret = await sql<{ base: string; kept: string }>`
        with base as (
          select distinct customer_id from visits where tenant_id = ${tid} and status = 'confirmed'
            and occurred_at >= now() - interval '180 days' and occurred_at < now() - interval '90 days')
        select (select count(*) from base) as base,
               (select count(*) from base b where exists (select 1 from visits v where v.tenant_id = ${tid} and v.customer_id = b.customer_id
                  and v.status = 'confirmed' and v.occurred_at >= now() - interval '90 days')) as kept`.execute(tx);
      const b = n(ret.rows[0]!.base);
      retention90d = b === 0 ? null : n(ret.rows[0]!.kept) / b;
    }
    return ok({
      unitLabelPlural: f.unitLabelPlural,
      unitLabelSingular: f.unitLabelSingular,
      pointsAreVisits: f.pointsAreVisits,
      inactiveDays: f.settings.inactiveCustomerDays,
      customers: n(r.customers),
      newCustomers30d: n(r.new_customers_30d),
      activeCustomers60d: n(r.active_customers),
      visitsToday: n(r.visits_today),
      visitsSameDayLastWeek: n(r.visits_same_day_last_week),
      visitsMonth: n(r.visits_month),
      pointsMonth: n(r.points_month),
      rewardsAvailable: n(r.rewards_available),
      rewardsRedeemed30d: n(r.rewards_redeemed_30d),
      rewardsExpiring7d: n(r.rewards_expiring_7d),
      pendingReviews: n(r.pending_reviews),
      inactiveCustomers: n(r.inactive_customers),
      writeOffsMonth: n(r.write_offs_month),
      retention90d,
      advanced,
    });
  });
}

/** Fixed SQL literals for the validated granularity (no string-built SQL, §3.3 rule 4). */
const GRANULARITY = { day: sql`'day'`, week: sql`'week'`, month: sql`'month'` } as const;

/** GET /t/{slug}/analytics/visits: confirmed visits and points per day/week/month (business time). */
export function visitSeries(db: Kysely<Database>, t: TenantContext, userId: string, q: { from: Date; to: Date; granularity: 'day' | 'week' | 'month'; branchId?: string | undefined }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    if (q.branchId && t.branchIds.length > 0 && !t.branchIds.includes(q.branchId)) {
      return rejected(403, 'BRANCH_NOT_ALLOWED', { branchId: q.branchId });
    }
    const f = await tenantFacts(tx, t.tenantId);
    if (q.to.getTime() - q.from.getTime() > 400 * 86_400_000) return rejected(400, 'VALIDATION_FAILED', { errors: [{ path: 'to', code: 'range', message: 'at most 400 days' }] });
    const g = GRANULARITY[q.granularity];
    // Aggregate once (index range scan), then attach to the bucket calendar so empty buckets show as 0.
    const { rows } = await sql<{ bucket: string; visits: string; points: string }>`
      with agg as (
        select date_trunc(${g}, v.occurred_at at time zone ${f.tz}) as bucket, count(*) as visits, sum(v.points) as points
        from visits v
        where v.tenant_id = ${t.tenantId} and v.status = 'confirmed' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}
          ${visitBranchScope(t, 'v')}
          ${q.branchId ? sql`and v.branch_id = ${q.branchId}` : sql``}
        group by 1),
      buckets as (
        select generate_series(date_trunc(${g}, ${q.from}::timestamptz at time zone ${f.tz}),
                               date_trunc(${g}, ${q.to}::timestamptz at time zone ${f.tz}), ('1 ' || ${g})::interval) as bucket)
      select to_char(b.bucket, 'YYYY-MM-DD') as bucket, coalesce(a.visits, 0) as visits, coalesce(a.points, 0) as points
      from buckets b left join agg a on a.bucket = b.bucket
      order by b.bucket`.execute(tx);
    const tid = t.tenantId;
    const branchFilter = sql`${visitBranchScope(t, 'v')} ${q.branchId ? sql`and v.branch_id = ${q.branchId}` : sql``}`;
    const [adj, byBranch, byService] = await Promise.all([
      sql<{ given: string; removed: string }>`
        select coalesce(sum(points) filter (where points > 0), 0) as given, coalesce(-sum(points) filter (where points < 0), 0) as removed
        from loyalty_ledger_entries where tenant_id = ${tid} and entry_type = 'manual_adjustment' and effective_at >= ${q.from} and effective_at < ${q.to}`.execute(tx),
      sql<{ id: string; name: string; visits: string }>`
        select b.id, b.name, count(v.id) as visits from branches b
        left join visits v on v.tenant_id = b.tenant_id and v.branch_id = b.id and v.status = 'confirmed' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}
        where b.tenant_id = ${tid} ${branchTableScope(t)} group by b.id, b.name order by count(v.id) desc, b.name`.execute(tx),
      sql<{ id: string; name: string; visits: string; quantity: string }>`
        -- (visit_id, service_id) is the key of visit_services: one row = one visit with that service.
        select s.id, s.name, x.visits, x.quantity from (
          select vs.service_id, count(*) as visits, sum(vs.quantity) as quantity
          from visits v join visit_services vs on vs.visit_id = v.id and vs.tenant_id = v.tenant_id
          where v.tenant_id = ${tid} and v.status = 'confirmed' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to} ${branchFilter}
          group by vs.service_id order by count(*) desc limit 20) x
        join services s on s.tenant_id = ${tid} and s.id = x.service_id
        order by x.visits desc, s.name`.execute(tx),
    ]);
    const series = rows.map((r) => ({ bucket: r.bucket, visits: n(r.visits), points: n(r.points) }));
    return ok({
      unitLabelPlural: f.unitLabelPlural,
      series,
      totals: { visits: series.reduce((a, r) => a + r.visits, 0), points: series.reduce((a, r) => a + r.points, 0), adjustmentsGiven: n(adj.rows[0]!.given), adjustmentsRemoved: n(adj.rows[0]!.removed) },
      byBranch: byBranch.rows.map((b) => ({ id: b.id, name: b.name, visits: n(b.visits) })),
      byService: byService.rows.map((x) => ({ id: x.id, name: x.name, visits: n(x.visits), quantity: n(x.quantity) })),
    });
  });
}

/** GET /t/{slug}/analytics/customers: totals, new, active, inactive; returning and frequency (advanced). */
export function customerStats(db: Kysely<Database>, t: TenantContext, userId: string, q: { from: Date; to: Date }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const f = await tenantFacts(tx, t.tenantId);
    const advanced = hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'analytics_advanced');
    const tid = t.tenantId;
    const { rows } = await sql<Record<string, unknown>>`
      select
        (select count(*) from customers where tenant_id = ${tid} and status <> 'anonymized') as total,
        (select count(*) from customers where tenant_id = ${tid} and status <> 'anonymized' and created_at >= ${q.from} and created_at < ${q.to}) as new,
        (select count(distinct customer_id) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= now() - interval '60 days') as active,
        (select count(*) from customers where tenant_id = ${tid} and status = 'active'
           and coalesce(last_visit_at, created_at) < now() - make_interval(days => ${f.settings.inactiveCustomerDays})) as inactive`.execute(tx);
    const r = rows[0]!;
    let returning: number | null = null;
    let medianDaysBetweenVisits: number | null = null;
    if (advanced) {
      const adv = await sql<{ returning: string; median: string | null }>`
        select
          (select count(*) from (select customer_id from visits where tenant_id = ${tid} and status = 'confirmed'
             and occurred_at >= ${q.from} and occurred_at < ${q.to} group by customer_id having count(*) >= 2) x) as returning,
          (select percentile_cont(0.5) within group (order by gap) from (
             select extract(epoch from occurred_at - lag(occurred_at) over (partition by customer_id order by occurred_at)) / 86400 as gap
             from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= now() - interval '180 days') g
           where gap is not null) as median`.execute(tx);
      returning = n(adv.rows[0]!.returning);
      medianDaysBetweenVisits = adv.rows[0]!.median === null ? null : Math.round(Number(adv.rows[0]!.median) * 10) / 10;
    }
    return ok({ total: n(r.total), new: n(r.new), active60d: n(r.active), inactive: n(r.inactive), inactiveDays: f.settings.inactiveCustomerDays, returning, medianDaysBetweenVisits, advanced });
  });
}

/** GET /t/{slug}/analytics/rewards: status counts, by type, redemption rate; value given (advanced). */
export function rewardStats(db: Kysely<Database>, t: TenantContext, userId: string, q: { from: Date; to: Date }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const advanced = hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'analytics_advanced');
    const { rows } = await sql<{ reward_type: string; status: string; count: string; value: string | null }>`
      select reward_type, status, count(*) as count, sum(redeemed_value_minor) as value
      from rewards where tenant_id = ${t.tenantId} and issued_at >= ${q.from} and issued_at < ${q.to}
        and (cancel_kind is null or cancel_kind <> 'recalculation')
      group by reward_type, status`.execute(tx);
    const by = (s: string) => rows.filter((r) => r.status === s).reduce((a, r) => a + n(r.count), 0);
    const redeemed = by('redeemed');
    const expired = by('expired');
    return ok({
      issued: rows.reduce((a, r) => a + n(r.count), 0),
      available: by('available'),
      redeemed,
      expired,
      cancelled: by('cancelled'),
      redemptionRate: redeemed + expired === 0 ? null : redeemed / (redeemed + expired),
      byType: Object.fromEntries([...new Set(rows.map((r) => r.reward_type))].map((type) => [type, rows.filter((r) => r.reward_type === type).reduce((a, r) => a + n(r.count), 0)])),
      valueGivenMinor: advanced ? rows.reduce((a, r) => a + n(r.value), 0) : null,
      cycleCompletion: advanced ? await cycleCompletion(tx, t.tenantId) : null,
      advanced,
    });
  });
}

/** GET /t/{slug}/analytics/staff (analytics:staff + analytics_advanced): activity per app member and roster person. */
export function staffStats(db: Kysely<Database>, t: TenantContext, userId: string, q: { from: Date; to: Date }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    if (!hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'analytics_advanced')) return rejected(402, 'FEATURE_NOT_IN_PLAN', { feature: 'analytics_advanced' });
    const tid = t.tenantId;
    const { rows: members } = await sql<{ id: string; name: string; visits: string; voids: string; redemptions: string; overrides: string }>`
      select m.membership_id as id, m.display_name as name,
        (select count(*) from visits v where v.tenant_id = ${tid} and v.recorded_by_membership_id = m.membership_id ${visitBranchScope(t, 'v')} and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}) as visits,
        (select count(*) from visits v where v.tenant_id = ${tid} and v.voided_by_membership_id = m.membership_id ${visitBranchScope(t, 'v')} and v.voided_at >= ${q.from} and v.voided_at < ${q.to}) as voids,
        (select count(*) from rewards r where r.tenant_id = ${tid} and r.redeemed_by_membership_id = m.membership_id and r.redeemed_at >= ${q.from} and r.redeemed_at < ${q.to}) as redemptions,
        (select count(*) from visits v where v.tenant_id = ${tid} and v.recorded_by_membership_id = m.membership_id ${visitBranchScope(t, 'v')} and v.amount_source = 'override' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}) as overrides
      from v_member_profiles m where m.tenant_id = ${tid} and m.status <> 'removed' order by m.display_name`.execute(tx);
    const { rows: roster } = await sql<{ id: string; name: string; visits: string }>`
      select s.id, s.display_name as name,
        (select count(*) from visits v where v.tenant_id = ${tid} and v.performed_by_staff_member_id = s.id and v.status = 'confirmed' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}) as visits
      from staff_members s where s.tenant_id = ${tid} order by s.display_order, s.display_name`.execute(tx);
    return ok({
      members: members.map((m) => ({ id: m.id, name: m.name, visits: n(m.visits), voids: n(m.voids), redemptions: n(m.redemptions), amountOverrides: n(m.overrides) })),
      roster: roster.map((s) => ({ id: s.id, name: s.name, visits: n(s.visits) })),
    });
  });
}

/** GET /t/{slug}/analytics/write-offs?month=YYYY-MM: case C voids of the month (§11.9 report). */
export function writeOffs(db: Kysely<Database>, t: TenantContext, userId: string, month: string) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const f = await tenantFacts(tx, t.tenantId);
    const { rows } = await sql<{ id: string; occurred_at: Date; voided_at: Date; points: number; void_reason: string; customer_id: string; first_name: string; last_name: string | null }>`
      select v.id, v.occurred_at, v.voided_at, v.points, v.void_reason, c.id as customer_id, c.first_name, c.last_name
      from visits v join customers c on c.tenant_id = v.tenant_id and c.id = v.customer_id
      where v.tenant_id = ${t.tenantId} and v.void_effect = 'written_off_settled' ${visitBranchScope(t, 'v')}
        and date_trunc('month', v.voided_at at time zone ${f.tz}) = to_date(${month}, 'YYYY-MM')
      order by v.voided_at desc`.execute(tx);
    return ok({
      items: rows.map((r) => ({ visitId: r.id, occurredAt: r.occurred_at, voidedAt: r.voided_at, points: r.points, reason: r.void_reason, customer: { id: r.customer_id, name: [r.first_name, r.last_name].filter(Boolean).join(' ') } })),
    });
  });
}

/** Cycle completion (§17): completed ÷ started, non-superseded cycles started 90 or more days ago. */
async function cycleCompletion(tx: Tx, tenantId: string): Promise<{ started: number; completed: number; rate: number | null }> {
  const { rows } = await sql<{ started: string; completed: string }>`
    select count(*) as started, count(*) filter (where status = 'completed') as completed
    from loyalty_cycles where tenant_id = ${tenantId} and status <> 'superseded' and started_at <= now() - interval '90 days'`.execute(tx);
  const started = n(rows[0]!.started);
  const completed = n(rows[0]!.completed);
  return { started, completed, rate: started ? completed / started : null };
}

const advancedOnly = () => rejected(402, 'FEATURE_NOT_IN_PLAN', { feature: 'analytics_advanced' });

/**
 * GET /t/{slug}/analytics/spend (advanced, §17): amounts entered on confirmed visits — total, average
 * per visit and per customer, and per location. Only visits with an amount count.
 */
export function spendStats(db: Kysely<Database>, t: TenantContext, userId: string, q: { from: Date; to: Date }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    if (!hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'analytics_advanced')) return advancedOnly();
    const f = await tenantFacts(tx, t.tenantId);
    const tid = t.tenantId;
    const { rows } = await sql<{ visits: string; customers: string; amount: string; eligible: string }>`
      select count(*) as visits, count(distinct customer_id) as customers,
             coalesce(sum(amount_minor), 0) as amount, coalesce(sum(eligible_amount_minor), 0) as eligible
      from visits where tenant_id = ${tid} and status = 'confirmed' ${visitBranchScope(t)} and occurred_at >= ${q.from} and occurred_at < ${q.to}
        and (amount_minor is not null or eligible_amount_minor is not null)`.execute(tx);
    const { rows: branches } = await sql<{ id: string; name: string; visits: string; amount: string }>`
      select b.id, b.name, count(v.id) as visits, coalesce(sum(coalesce(v.amount_minor, v.eligible_amount_minor)), 0) as amount
      from branches b join visits v on v.tenant_id = b.tenant_id and v.branch_id = b.id
      where b.tenant_id = ${tid} ${branchTableScope(t)} and v.status = 'confirmed' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}
        and (v.amount_minor is not null or v.eligible_amount_minor is not null)
      group by b.id, b.name order by 4 desc`.execute(tx);
    const r = rows[0]!;
    const visits = n(r.visits);
    const customers = n(r.customers);
    // The amount paid when entered, otherwise the eligible amount (per-amount programs).
    const { rows: tot } = await sql<{ spend: string }>`
      select coalesce(sum(coalesce(amount_minor, eligible_amount_minor)), 0) as spend from visits
      where tenant_id = ${tid} and status = 'confirmed' ${visitBranchScope(t)} and occurred_at >= ${q.from} and occurred_at < ${q.to}`.execute(tx);
    const spend = n(tot[0]!.spend);
    return ok({
      currency: f.currency,
      visitsWithAmount: visits,
      customers,
      spendMinor: spend,
      amountMinor: n(r.amount),
      eligibleAmountMinor: n(r.eligible),
      averagePerVisitMinor: visits ? Math.round(spend / visits) : null,
      averagePerCustomerMinor: customers ? Math.round(spend / customers) : null,
      byBranch: branches.map((b) => ({ id: b.id, name: b.name, visits: n(b.visits), spendMinor: n(b.amount) })),
    });
  });
}

/**
 * GET /t/{slug}/analytics/reviews (§17 [V2.1]): pending visits by flag, older than 7 days, median time to
 * review (basic); amount overrides by direction and staff member and the flagged-amount rate (advanced).
 */
export function reviewStats(db: Kysely<Database>, t: TenantContext, userId: string, q: { from: Date; to: Date }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const advanced = hasFeature(await effectiveEntitlements(tx, t.tenantId, now), 'analytics_advanced');
    const tid = t.tenantId;
    const [pending, reviewed] = await Promise.all([
      sql<{ flag: string; count: string; old: string }>`
        select f.flag, count(*) as count, count(*) filter (where v.occurred_at <= now() - interval '7 days') as old
        from visits v cross join lateral unnest(v.review_flags) as f(flag)
        where v.tenant_id = ${tid} and v.review_status = 'pending' ${visitBranchScope(t, 'v')} group by f.flag`.execute(tx),
      sql<{ reviewed: string; median_hours: string | null }>`
        select count(*) as reviewed,
               percentile_cont(0.5) within group (order by extract(epoch from reviewed_at - occurred_at) / 3600) as median_hours
        from visits where tenant_id = ${tid} ${visitBranchScope(t)} and reviewed_at is not null and reviewed_at >= ${q.from} and reviewed_at < ${q.to}`.execute(tx),
    ]);
    const totals = await sql<{ total: string; old: string }>`
      select count(*) as total, count(*) filter (where occurred_at <= now() - interval '7 days') as old
      from visits where tenant_id = ${tid} and review_status = 'pending' ${visitBranchScope(t)}`.execute(tx);
    let overrides: null | { total: number; increased: number; decreased: number; flaggedAmountRate: number | null; byMember: { id: string; name: string; increased: number; decreased: number }[] } = null;
    if (advanced) {
      const { rows: o } = await sql<{ id: string | null; name: string | null; increased: string; decreased: string }>`
        select v.recorded_by_membership_id as id, m.display_name as name,
               count(*) filter (where v.eligible_amount_minor > v.suggested_eligible_amount_minor) as increased,
               count(*) filter (where v.eligible_amount_minor < v.suggested_eligible_amount_minor) as decreased
        from visits v left join v_member_profiles m on m.tenant_id = v.tenant_id and m.membership_id = v.recorded_by_membership_id
        where v.tenant_id = ${tid} and v.amount_source = 'override' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}
        group by v.recorded_by_membership_id, m.display_name order by 3 desc, 4 desc`.execute(tx);
      const { rows: rate } = await sql<{ with_amount: string; flagged: string }>`
        select count(*) as with_amount,
               count(*) filter (where review_flags && array['above_review_threshold','amount_increased']::text[]) as flagged
        from visits where tenant_id = ${tid} and occurred_at >= ${q.from} and occurred_at < ${q.to} and eligible_amount_minor is not null`.execute(tx);
      const inc = o.reduce((a, x) => a + n(x.increased), 0);
      const dec = o.reduce((a, x) => a + n(x.decreased), 0);
      const withAmount = n(rate[0]!.with_amount);
      overrides = {
        total: inc + dec,
        increased: inc,
        decreased: dec,
        flaggedAmountRate: withAmount ? n(rate[0]!.flagged) / withAmount : null,
        byMember: o.map((x) => ({ id: x.id ?? '', name: x.name ?? '—', increased: n(x.increased), decreased: n(x.decreased) })),
      };
    }
    const med = reviewed.rows[0]!.median_hours;
    return ok({
      pending: n(totals.rows[0]!.total),
      pendingOlderThan7d: n(totals.rows[0]!.old),
      pendingByFlag: Object.fromEntries(pending.rows.map((r) => [r.flag, { count: n(r.count), olderThan7d: n(r.old) }])),
      reviewed: n(reviewed.rows[0]!.reviewed),
      medianHoursToReview: med === null ? null : Math.round(Number(med) * 10) / 10,
      overrides,
      advanced,
    });
  });
}
