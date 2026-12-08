import { sql } from 'kysely';
import { z } from 'zod';
import { ok, pickLocalized, rejected, TaxRules, type AppLocale, type Outcome, type PlatformPermission, type PlatformRoleName } from '@lp/contracts';
import { QUEUES, type QueueName } from '../../core/jobs/boss.js';
import { BankDetails, Seller } from '../billing/settings.js';
import { cursorFilter, cursorOf, platformAudit, type Actor, type PlatformDeps } from './common.js';
import { walletHealthData } from './wallet-health.service.js';

/** A-02 overview, A-11 audit, A-12 wallet health and dead letters, A-13 configuration (plan §17, §24). */

// ───────────────────────────── A-02 overview ─────────────────────────────

export async function overview(deps: PlatformDeps, perms: ReadonlySet<PlatformPermission>, periodDays: number, locale: AppLocale): Promise<Outcome<Record<string, unknown>>> {
  const since = new Date(Date.now() - periodDays * 86_400_000);
  const soon = new Date(Date.now() + 7 * 86_400_000);
  const [byStatus, byCategory, trials] = await Promise.all([
    deps.db.selectFrom('tenants').select(['status', sql<number>`count(*)::int`.as('n')]).groupBy('status').execute(),
    deps.db
      .selectFrom('tenants as t')
      .innerJoin('business_categories as c', 'c.id', 't.category_id')
      .select(['c.code', 'c.name', 'c.icon_key', 't.status', sql<number>`count(*)::int`.as('n')])
      .where('t.status', '!=', 'archived')
      .groupBy(['c.code', 'c.name', 'c.icon_key', 't.status'])
      .execute(),
    deps.db.selectFrom('tenants').select(['id', 'name', 'slug', 'trial_ends_at']).where('status', '=', 'trial').where('trial_ends_at', '<=', soon).orderBy('trial_ends_at').limit(20).execute(),
  ]);
  type CategoryCount = { code: string; name: string; iconKey: string; total: number; byStatus: Record<string, number> };
  const categories = new Map<string, CategoryCount>();
  for (const r of byCategory) {
    const c: CategoryCount = categories.get(r.code) ?? { code: r.code, name: pickLocalized(r.name, locale) ?? r.code, iconKey: r.icon_key, total: 0, byStatus: {} };
    c.total += r.n;
    c.byStatus[r.status] = r.n;
    categories.set(r.code, c);
  }
  const base = {
    periodDays,
    tenantsByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s.n])),
    tenantsByCategory: [...categories.values()].sort((a, b) => b.total - a.total),
    trialsEndingSoon: trials.map((t) => ({ id: t.id, name: t.name, slug: t.slug, trialEndsAt: t.trial_ends_at })),
    walletHealth: await walletSummary(deps),
  };
  if (!perms.has('platform:revenue')) return ok({ ...base, revenue: null });

  const { rows } = await sql<{ paid: number; mrr: string; new_subs: number; cancellations: number; failed: number }>`
    select
      (select count(*)::int from subscriptions where status in ('active','past_due')) as paid,
      (select coalesce(sum(case billing_interval when 'year' then round(price_minor / 12.0) else price_minor end), 0)::text
         from subscriptions where status in ('active','past_due')) as mrr,
      (select count(*)::int from payments p join invoices i on i.id = p.invoice_id
        where p.succeeded_at >= ${since} and i.billing_snapshot->>'kind' = 'first_period') as new_subs,
      (select count(*)::int from subscriptions where cancelled_at >= ${since}) as cancellations,
      (select count(*)::int from payments where status = 'failed' and updated_at >= ${since}) as failed`.execute(deps.db);
  const r = rows[0]!;
  const trend = await deps.db
    .selectFrom('platform_daily_metrics')
    // The calendar day as text: a `date` column arrives as a JS Date, and String(Date) is "Tue Dec 08 …".
    .select([sql<string>`to_char(metric_date, 'YYYY-MM-DD')`.as('day'), 'value'])
    .where('metric', '=', 'mrr_minor')
    .where('dims_key', '=', '')
    .where('metric_date', '>=', since.toISOString().slice(0, 10))
    .orderBy('metric_date')
    .execute();
  const paidAtStart = await deps.db.selectFrom('platform_daily_metrics').select('value').where('metric', '=', 'tenants_paid').where('dims_key', '=', '').where('metric_date', '<=', since.toISOString().slice(0, 10)).orderBy('metric_date', 'desc').executeTakeFirst();
  const startPaid = paidAtStart ? Number(paidAtStart.value) : null;
  return ok({
    ...base,
    revenue: {
      paidTenants: r.paid,
      mrrMinor: Number(r.mrr),
      currency: 'TND',
      newSubscriptions: r.new_subs,
      cancellations: r.cancellations,
      logoChurn: startPaid ? Math.round((r.cancellations / startPaid) * 1000) / 1000 : null,
      failedPayments: r.failed,
      mrrTrend: trend.map((p) => ({ date: p.day, mrrMinor: Number(p.value) })),
    },
  });
}

// ───────────────────────────── A-11 audit ─────────────────────────────

/** "Scoped by role" (§6.3): billing admins see billing actions; support does not see billing or plans. */
function scopeFor(roles: readonly PlatformRoleName[]): { include?: string[]; exclude?: string[] } | null {
  if (roles.includes('super_admin')) return null;
  if (roles.includes('billing_admin') && roles.includes('support')) return null;
  if (roles.includes('billing_admin')) return { include: ['billing.%', 'subscription.%', 'plan.%', 'tenant.status_changed', 'platform.tenant_status_changed'] };
  return { exclude: ['billing.%', 'plan.%'] };
}

export async function platformAuditLog(
  deps: PlatformDeps,
  roles: readonly PlatformRoleName[],
  q: { actor?: string | undefined; tenantId?: string | undefined; categoryCode?: string | undefined; action?: string | undefined; actorType?: string | undefined; from?: string | undefined; to?: string | undefined; cursor?: string | undefined; limit: number },
) {
  let query = deps.db
    .selectFrom('audit_logs as a')
    .leftJoin('users as u', 'u.id', 'a.actor_user_id')
    .leftJoin('tenants as t', 't.id', 'a.tenant_id')
    .leftJoin('business_categories as c', 'c.id', 't.category_id')
    .select(['a.id', 'a.created_at', 'a.actor_type', 'a.action', 'a.target_type', 'a.target_id', 'a.reason', 'a.metadata', 'a.ip', 'u.email as actor_email', 't.id as tenant_id', 't.name as tenant_name', 't.slug', 'c.code as category_code']);
  const scope = scopeFor(roles);
  if (scope?.include) query = query.where((eb) => eb.or(scope.include!.map((p) => (p.includes('%') ? eb('a.action', 'like', p) : eb('a.action', '=', p)))));
  if (scope?.exclude) for (const p of scope.exclude) query = query.where('a.action', 'not like', p);
  if (q.actor) query = query.where('u.email', 'ilike', `%${q.actor}%`);
  if (q.tenantId) query = query.where('a.tenant_id', '=', q.tenantId);
  if (q.categoryCode) query = query.where('c.code', '=', q.categoryCode);
  if (q.actorType) query = query.where('a.actor_type', '=', q.actorType as never);
  if (q.action) query = query.where((eb) => eb.or([eb('a.action', '=', q.action!), eb('a.action', 'like', `${q.action}.%`)]));
  if (q.from) query = query.where('a.created_at', '>=', new Date(q.from));
  if (q.to) query = query.where('a.created_at', '<', new Date(q.to));
  const c = cursorFilter(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('a.created_at', '<', c.at), eb.and([eb('a.created_at', '=', c.at), eb('a.id', '<', c.id)])]));
  const rows = await query.orderBy('a.created_at', 'desc').orderBy('a.id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return ok({
    scoped: scope !== null,
    items: page.map((a) => ({
      id: a.id,
      at: a.created_at,
      actorType: a.actor_type,
      actorEmail: a.actor_email,
      action: a.action,
      targetType: a.target_type,
      targetId: a.target_id,
      reason: a.reason,
      metadata: a.metadata,
      ip: a.ip,
      tenant: a.tenant_id ? { id: a.tenant_id, name: a.tenant_name, slug: a.slug, categoryCode: a.category_code } : null,
    })),
    nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
  });
}

// ───────────────────────────── A-12 wallet health and dead letters ─────────────────────────────

/** A-02 summary: worst provider status (among enabled ones), undelivered passes and alerts. */
async function walletSummary(deps: PlatformDeps) {
  const h = await walletHealthData(deps.db);
  const enabled = h.providers.filter((p) => p.enabled);
  const status = !enabled.length ? 'disabled' : enabled.every((p) => p.status === 'ok') ? 'ok' : 'attention';
  return { status, providers: h.providers.map((p) => ({ provider: p.provider, enabled: p.enabled, status: p.status })), undelivered: h.providers.reduce((n, p) => n + p.undelivered, 0), alerts: h.alerts.length };
}

export async function walletHealth(deps: PlatformDeps) {
  const h = await walletHealthData(deps.db);
  const { rows } = await sql<{ n: number }>`select count(*)::int as n from (${deadLetterRows()}) d`.execute(deps.db);
  return ok({ ...h, deadLetters: rows[0]?.n ?? 0 });
}

/**
 * Dead letters (§18.6): failed jobs of queues without a dead-letter queue, plus the jobs pg-boss (or a
 * permanent failure) placed in `wallet.dead_letter`. A job retried from A-12 leaves the list (its
 * `platform.job_retried` audit row is the record).
 */
const deadLetterRows = () => sql`
  select j.id, j.name, j.data, j.output, j.retry_count, j.created_on, j.completed_on
    from pgboss.job j
   where ((j.state = 'failed' and j.dead_letter is null) or (j.name = 'wallet.dead_letter' and j.state = 'created'))
     and not exists (select 1 from audit_logs a where a.action = 'platform.job_retried' and a.target_type = 'job' and a.target_id = j.id)`;

export async function deadLetters(deps: PlatformDeps) {
  const { rows } = await sql<{ id: string; name: string; data: Record<string, unknown> | null; output: unknown; retry_count: number; created_on: Date; completed_on: Date | null }>`
    select * from (${deadLetterRows()}) d order by coalesce(d.completed_on, d.created_on) desc limit 100`.execute(deps.db);
  return ok({
    items: rows.map((j) => {
      const fromDlq = j.name === 'wallet.dead_letter';
      const output = typeof j.output === 'object' && j.output !== null ? ((j.output as { message?: string }).message ?? JSON.stringify(j.output).slice(0, 300)) : j.output;
      return {
        id: j.id,
        queue: fromDlq && typeof j.data?.queue === 'string' ? j.data.queue : j.name,
        deadLetter: fromDlq,
        data: j.data,
        error: fromDlq && typeof j.data?.error === 'string' ? j.data.error : output,
        retries: j.retry_count,
        createdAt: j.created_on,
        failedAt: j.completed_on ?? j.created_on,
      };
    }),
  });
}

/** POST /platform/jobs/{id}/retry: sends a new job with the same payload (admin-api may only send). */
export async function retryJob(deps: PlatformDeps, actor: Actor, id: string): Promise<Outcome<unknown>> {
  const { rows } = await sql<{ name: string; data: Record<string, unknown> | null }>`
    select name, data from pgboss.job where id = ${id}::uuid and (state = 'failed' or (name = 'wallet.dead_letter' and state = 'created'))`.execute(deps.db);
  const job = rows[0];
  if (!job) return rejected(404, 'JOB_NOT_FOUND');
  const data = job.data ?? {};
  const queue = job.name === 'wallet.dead_letter' ? data.queue : job.name;
  if (typeof queue !== 'string' || queue === 'wallet.dead_letter' || !(QUEUES as readonly string[]).includes(queue) || !deps.jobs) return rejected(409, 'INVALID_TRANSITION', { reason: 'queue_not_retryable' });
  const { error: _error, ...payload } = data;
  await deps.db.transaction().execute(async (tx) => {
    // The most specific id is the singleton key: 'short' queues keep one queued job per key, so a coarser
    // key (the tenant) would merge unrelated retries (e.g. two notifications of one business).
    const key = (['passId', 'notificationId', 'rewardId', 'customerId', 'eventId', 'tenantId'] as const).map((k) => payload[k]).find((v): v is string => typeof v === 'string');
    await deps.jobs!.enqueue(tx, queue as QueueName, payload, key ? { singletonKey: key } : {});
    await platformAudit(tx, actor, { tenantId: typeof payload.tenantId === 'string' ? payload.tenantId : null, action: 'platform.job_retried', targetType: 'job', targetId: id, metadata: { queue } });
  });
  return ok({ id, queue, retried: true }, 202);
}

// ───────────────────────────── A-13 configuration ─────────────────────────────

const days = (max: number) => z.number().int().min(0).max(max);
const localizedBanner = z.strictObject({ fr: z.string().trim().min(1).max(300), ar: z.string().trim().max(300).optional(), en: z.string().trim().max(300).optional() });

/** Editable keys and their validation (per-key, §24 A-13). Unknown keys are refused. */
export const CONFIG_REGISTRY = {
  'billing.tax_rules': TaxRules,
  'billing.seller': Seller,
  'billing.bank_details': BankDetails,
  'billing.grace_days': days(60),
  'billing.trial_notice_days': days(30),
  'billing.renewal_notice_days': days(30),
  'billing.checkout_due_days': days(60),
  'billing.gateway_pending_fail_hours': days(240),
  'billing.gateway_enabled': z.boolean(),
  'lifecycle.suspended_to_cancelled_days': days(365),
  'lifecycle.cancelled_readonly_days': days(365),
  'lifecycle.archive_to_purge_days': z.number().int().min(30).max(3650),
  'lifecycle.pending_timeout_days': days(365),
  'trial.default_days': days(90),
  'wallet.apple.enabled': z.boolean(),
  'wallet.google.enabled': z.boolean(),
  'loyalty.per_amount.enabled': z.boolean(),
  'platform.maintenance_banner': localizedBanner.nullable(),
} as const satisfies Record<string, z.ZodType>;
export type ConfigKey = keyof typeof CONFIG_REGISTRY;
export const CONFIG_KEYS = Object.keys(CONFIG_REGISTRY) as ConfigKey[];

export async function getConfig(deps: PlatformDeps) {
  const rows = await deps.db.selectFrom('platform_settings as s').leftJoin('users as u', 'u.id', 's.updated_by').select(['s.key', 's.value', 's.updated_at', 'u.email']).where('s.key', 'in', CONFIG_KEYS).orderBy('s.key').execute();
  return ok({ items: rows.map((r) => ({ key: r.key, value: r.value, updatedAt: r.updated_at, updatedBy: r.email })) });
}

/** PUT /platform/config/{key} (TOTP): validated per key, audited with before and after. */
export async function putConfig(deps: PlatformDeps, actor: Actor, key: string, body: { value: unknown; reason: string }): Promise<Outcome<unknown>> {
  if (!(key in CONFIG_REGISTRY)) return rejected(422, 'SETTING_INVALID', { key, reason: 'unknown_key' });
  const parsed = CONFIG_REGISTRY[key as ConfigKey].safeParse(body.value);
  if (!parsed.success) return rejected(422, 'SETTING_INVALID', { key, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return deps.db.transaction().execute(async (tx) => {
    const before = await tx.selectFrom('platform_settings').select('value').where('key', '=', key).forUpdate().executeTakeFirst();
    await tx
      .insertInto('platform_settings')
      .values({ key, value: JSON.stringify(parsed.data), updated_by: actor.userId, updated_at: sql<Date>`now()` })
      .onConflict((oc) => oc.column('key').doUpdateSet({ value: JSON.stringify(parsed.data), updated_by: actor.userId, updated_at: sql<Date>`now()` }))
      .execute();
    await platformAudit(tx, actor, { tenantId: null, action: 'platform.config_changed', targetType: 'setting', reason: body.reason, metadata: { key, from: before?.value ?? null, to: parsed.data } });
    return ok({ key, value: parsed.data });
  });
}
