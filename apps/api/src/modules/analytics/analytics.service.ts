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

async function tenantFacts(tx: Tx, tenantId: string) {
  const t = await tx.selectFrom('tenants').select(['timezone', 'settings', 'currency']).where('id', '=', tenantId).executeTakeFirstOrThrow();
  const unit = await tx
    .selectFrom('loyalty_programs as p')
    .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
    .select(['v.unit_label_plural'])
    .where('p.tenant_id', '=', tenantId)
    .executeTakeFirst();
  return { tz: t.timezone, settings: readSettings(t.settings), currency: t.currency, unitLabelPlural: unit?.unit_label_plural ?? null };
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
        (select count(distinct customer_id) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= now() - interval '60 days') as active_customers,
        (select count(*) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= ${startOfDay(f.tz)}) as visits_today,
        (select count(*) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= ${startOfDay(f.tz, 7)} and occurred_at < ${startOfDay(f.tz, 6)}) as visits_same_day_last_week,
        (select count(*) from visits where tenant_id = ${tid} and status = 'confirmed' and occurred_at >= ${startOfMonth(f.tz)}) as visits_month,
        (select coalesce(sum(points), 0) from loyalty_ledger_entries where tenant_id = ${tid} and entry_type = 'visit_earn' and effective_at >= ${startOfMonth(f.tz)}) as points_month,
        (select count(*) from rewards where tenant_id = ${tid} and status = 'available') as rewards_available,
        (select count(*) from rewards where tenant_id = ${tid} and status = 'redeemed' and redeemed_at >= now() - interval '30 days') as rewards_redeemed_30d,
        (select count(*) from rewards where tenant_id = ${tid} and status = 'available' and expires_at is not null and expires_at <= now() + interval '7 days') as rewards_expiring_7d,
        (select count(*) from visits where tenant_id = ${tid} and review_status = 'pending') as pending_reviews,
        (select count(*) from customers where tenant_id = ${tid} and status = 'active'
           and coalesce(last_visit_at, created_at) < now() - make_interval(days => ${f.settings.inactiveCustomerDays})) as inactive_customers,
        (select count(*) from visits where tenant_id = ${tid} and void_effect = 'written_off_settled' and voided_at >= ${startOfMonth(f.tz)}) as write_offs_month`.execute(tx);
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
    const f = await tenantFacts(tx, t.tenantId);
    if (q.to.getTime() - q.from.getTime() > 400 * 86_400_000) return rejected(400, 'VALIDATION_FAILED', { errors: [{ path: 'to', code: 'range', message: 'at most 400 days' }] });
    const g = GRANULARITY[q.granularity];
    const { rows } = await sql<{ bucket: string; visits: string; points: string }>`
      with buckets as (
        select generate_series(date_trunc(${g}, ${q.from}::timestamptz at time zone ${f.tz}),
                               date_trunc(${g}, ${q.to}::timestamptz at time zone ${f.tz}), ('1 ' || ${g})::interval) as bucket)
      select to_char(b.bucket, 'YYYY-MM-DD') as bucket,
             count(v.id) as visits,
             coalesce(sum(v.points), 0) as points
      from buckets b
      left join visits v on v.tenant_id = ${t.tenantId} and v.status = 'confirmed'
        and date_trunc(${g}, v.occurred_at at time zone ${f.tz}) = b.bucket
        and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}
        ${q.branchId ? sql`and v.branch_id = ${q.branchId}` : sql``}
      group by b.bucket order by b.bucket`.execute(tx);
    return ok({ unitLabelPlural: f.unitLabelPlural, series: rows.map((r) => ({ bucket: r.bucket, visits: n(r.visits), points: n(r.points) })) });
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
        (select count(*) from visits v where v.tenant_id = ${tid} and v.recorded_by_membership_id = m.membership_id and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}) as visits,
        (select count(*) from visits v where v.tenant_id = ${tid} and v.voided_by_membership_id = m.membership_id and v.voided_at >= ${q.from} and v.voided_at < ${q.to}) as voids,
        (select count(*) from rewards r where r.tenant_id = ${tid} and r.redeemed_by_membership_id = m.membership_id and r.redeemed_at >= ${q.from} and r.redeemed_at < ${q.to}) as redemptions,
        (select count(*) from visits v where v.tenant_id = ${tid} and v.recorded_by_membership_id = m.membership_id and v.amount_source = 'override' and v.occurred_at >= ${q.from} and v.occurred_at < ${q.to}) as overrides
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
      where v.tenant_id = ${t.tenantId} and v.void_effect = 'written_off_settled'
        and date_trunc('month', v.voided_at at time zone ${f.tz}) = to_date(${month}, 'YYYY-MM')
      order by v.voided_at desc`.execute(tx);
    return ok({
      items: rows.map((r) => ({ visitId: r.id, occurredAt: r.occurred_at, voidedAt: r.voided_at, points: r.points, reason: r.void_reason, customer: { id: r.customer_id, name: [r.first_name, r.last_name].filter(Boolean).join(' ') } })),
    });
  });
}
