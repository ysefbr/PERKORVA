import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '../../core/db/schema.js';

/**
 * A-12 wallet health (plan §18.12, §24): provider status from the shared health table (written by the
 * worker), delivery metrics from `wallet_update_logs` and `wallet_passes`, and the §18.12 alerts.
 * admin-api holds no provider secrets: it only reads what the worker recorded.
 */
type Db = Kysely<Database> | Transaction<Database>;

export const WALLET_ALERTS = {
  deadLetterRatePerHour: 0.01,
  undeliveredHours: 6,
  undeliveredCount: 50,
  certificateDays: 30,
} as const;

export interface ProviderHealthView {
  provider: 'apple' | 'google';
  enabled: boolean;
  status: string;
  detail: string | null;
  checkedAt: Date | null;
  certificateExpiresAt: Date | null;
  certificateDaysLeft: number | null;
  issuerStatus: string | null;
  activePasses: number;
  attempts24h: number;
  successRate24h: number | null;
  deadLetters24h: number;
  p95DeliverySeconds: number | null;
  undelivered: number;
  undeliveredOld: number;
}

export async function walletHealthData(db: Db, now = new Date()): Promise<{ providers: ProviderHealthView[]; alerts: { code: string; provider?: string; value?: number }[] }> {
  const [flags, health, passes, logs, latency, lastHour] = await Promise.all([
    db.selectFrom('platform_settings').select(['key', 'value']).where('key', 'in', ['wallet.apple.enabled', 'wallet.google.enabled']).execute(),
    db.selectFrom('wallet_provider_health').selectAll().execute(),
    sql<{ provider: 'apple' | 'google'; active: number; undelivered: number; old: number }>`
      select provider,
             count(*) filter (where status = 'active')::int as active,
             count(*) filter (where delivered_version < content_version)::int as undelivered,
             count(*) filter (where delivered_version < content_version and last_updated_at < ${now}::timestamptz - make_interval(hours => ${WALLET_ALERTS.undeliveredHours}))::int as old
        from wallet_passes group by provider`.execute(db),
    sql<{ provider: 'apple' | 'google'; attempts: number; ok: number; dead: number }>`
      select provider, count(*)::int as attempts,
             count(*) filter (where outcome in ('success','skipped_stale'))::int as ok,
             count(*) filter (where outcome = 'dead_letter')::int as dead
        from wallet_update_logs where created_at >= ${now}::timestamptz - interval '24 hours' group by provider`.execute(db),
    // Commit → delivery: success logs of the version the pass still has, against that version's bump time.
    sql<{ provider: 'apple' | 'google'; p95: number | null }>`
      select l.provider, percentile_cont(0.95) within group (order by extract(epoch from (l.created_at - p.last_updated_at)))::float8 as p95
        from wallet_update_logs l
        join wallet_passes p on p.tenant_id = l.tenant_id and p.id = l.pass_id
       where l.outcome = 'success' and l.operation in ('push','patch','invalidate') and l.content_version = p.content_version
         and l.created_at >= ${now}::timestamptz - interval '24 hours'
       group by l.provider`.execute(db),
    sql<{ attempts: number; dead: number }>`
      select count(*)::int as attempts, count(*) filter (where outcome = 'dead_letter')::int as dead
        from wallet_update_logs where created_at >= ${now}::timestamptz - interval '1 hour'`.execute(db),
  ]);
  const flag = (p: string) => flags.find((f) => f.key === `wallet.${p}.enabled`)?.value === true;
  const providers: ProviderHealthView[] = (['apple', 'google'] as const).map((p) => {
    const h = health.find((x) => x.provider === p);
    const pc = passes.rows.find((x) => x.provider === p);
    const lg = logs.rows.find((x) => x.provider === p);
    const lat = latency.rows.find((x) => x.provider === p);
    const expires = h?.certificate_expires_at ?? null;
    return {
      provider: p,
      enabled: flag(p),
      status: h?.status ?? 'not_configured',
      detail: h?.detail ?? null,
      checkedAt: h?.checked_at ?? null,
      certificateExpiresAt: expires,
      certificateDaysLeft: expires ? Math.floor((expires.getTime() - now.getTime()) / 86_400_000) : null,
      issuerStatus: h?.issuer_status ?? null,
      activePasses: pc?.active ?? 0,
      attempts24h: lg?.attempts ?? 0,
      successRate24h: lg && lg.attempts ? Math.round((lg.ok / lg.attempts) * 1000) / 1000 : null,
      deadLetters24h: lg?.dead ?? 0,
      p95DeliverySeconds: lat?.p95 !== null && lat?.p95 !== undefined ? Math.round(Math.max(0, lat.p95) * 10) / 10 : null,
      undelivered: pc?.undelivered ?? 0,
      undeliveredOld: pc?.old ?? 0,
    };
  });
  const alerts: { code: string; provider?: string; value?: number }[] = [];
  const hour = lastHour.rows[0];
  if (hour && hour.attempts > 0 && hour.dead / hour.attempts > WALLET_ALERTS.deadLetterRatePerHour) alerts.push({ code: 'dead_letters', value: hour.dead });
  for (const p of providers) {
    if (p.undeliveredOld > WALLET_ALERTS.undeliveredCount) alerts.push({ code: 'undelivered', provider: p.provider, value: p.undeliveredOld });
    if (p.certificateDaysLeft !== null && p.certificateDaysLeft <= WALLET_ALERTS.certificateDays) alerts.push({ code: 'certificate_expiry', provider: p.provider, value: p.certificateDaysLeft });
    if (p.status === 'degraded' || p.status === 'certificate_expired') alerts.push({ code: p.status, provider: p.provider });
  }
  return { providers, alerts };
}

/** Wallet section of A-04 (tenant detail). */
export async function tenantWallet(db: Db, tenantId: string) {
  const [passes, objects, recentErrors] = await Promise.all([
    sql<{ provider: string; active: number; revoked: number; undelivered: number; devices: number }>`
      select p.provider,
             count(*) filter (where p.status = 'active')::int as active,
             count(*) filter (where p.status = 'revoked')::int as revoked,
             count(*) filter (where p.delivered_version < p.content_version)::int as undelivered,
             (select count(*)::int from wallet_registrations r where r.tenant_id = ${tenantId}::uuid and r.pass_id in
                (select id from wallet_passes x where x.tenant_id = ${tenantId}::uuid and x.provider = p.provider)) as devices
        from wallet_passes p where p.tenant_id = ${tenantId}::uuid group by p.provider order by p.provider`.execute(db),
    db.selectFrom('wallet_provider_objects').select(['provider', 'external_id', 'review_status', 'last_synced_at', 'last_error']).where('tenant_id', '=', tenantId).execute(),
    db
      .selectFrom('wallet_update_logs')
      .select(['provider', 'operation', 'outcome', 'http_status', 'error', 'created_at'])
      .where('tenant_id', '=', tenantId)
      .where('outcome', 'in', ['retry', 'failed', 'dead_letter'])
      .orderBy('created_at', 'desc')
      .limit(10)
      .execute(),
  ]);
  return {
    providers: passes.rows,
    googleClass: objects.find((o) => o.provider === 'google') ?? null,
    recentErrors: recentErrors.map((e) => ({ provider: e.provider, operation: e.operation, outcome: e.outcome, httpStatus: e.http_status, error: e.error, at: e.created_at })),
  };
}
