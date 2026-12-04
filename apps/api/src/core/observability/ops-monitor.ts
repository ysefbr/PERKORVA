import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema.js';
import type { Alerts } from './alerts.js';

/**
 * Worker-side operational signals (plan §27.4), collected every five minutes by `ops.monitor`:
 * queue lag, dead letters per hour, deadlocks, wallet certificates and unmatched payment events.
 * Collection is read-only SQL as lp_app (pg-boss tables, `pg_stat_database`, `wallet_provider_health`,
 * `payment_events`); evaluation is pure, so thresholds are unit-tested.
 */
export interface OpsSignals {
  /** Oldest waiting job per queue (seconds past its start time). */
  queueLag: { queue: string; waiting: number; lagSeconds: number }[];
  /** Jobs that ended in the last hour, and how many of them failed for good or went to a dead-letter queue. */
  lastHour: { finished: number; deadLetters: number };
  /** Cumulative deadlock counter of this database (pg_stat_database). */
  deadlocksTotal: number;
  certificates: { provider: string; daysLeft: number }[];
  unmatchedPayments24h: number;
}

export const OPS_THRESHOLDS = {
  queueLagSeconds: 300,
  deadLetterRate: 0.01,
  certificateDays: 30,
} as const;

/** Queues that are expected to hold jobs: dead-letter storage and pg-boss internals. */
const IGNORED_QUEUES = ['wallet.dead_letter'];

export async function collectOpsSignals(db: Kysely<Database>): Promise<OpsSignals> {
  const lag = await sql<{ queue: string; waiting: number; lag_seconds: number }>`
    select name as queue, count(*)::int as waiting,
           floor(extract(epoch from now() - min(start_after)))::int as lag_seconds
      from pgboss.job
     where state in ('created', 'retry') and start_after <= now()
       and left(name, 2) <> '__' and name <> all(${IGNORED_QUEUES}::text[])
     group by name`.execute(db);
  const hour = await sql<{ finished: number; dead: number }>`
    select count(*) filter (where completed_on > now() - interval '1 hour' and state in ('completed', 'failed'))::int as finished,
           (count(*) filter (where state = 'failed' and completed_on > now() - interval '1 hour' and dead_letter is null)
            + count(*) filter (where name = 'wallet.dead_letter' and created_on > now() - interval '1 hour'))::int as dead
      from pgboss.job
     where left(name, 2) <> '__'`.execute(db);
  const dl = await sql<{ deadlocks: string }>`select deadlocks::text from pg_stat_database where datname = current_database()`.execute(db);
  const certs = await db
    .selectFrom('wallet_provider_health')
    .select(['provider', sql<number>`floor(extract(epoch from certificate_expires_at - now()) / 86400)::int`.as('days_left')])
    .where('certificate_expires_at', 'is not', null)
    .execute();
  const unmatched = await db
    .selectFrom('payment_events')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('verification', '=', 'unmatched')
    .where('received_at', '>', sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  return {
    queueLag: lag.rows.map((r) => ({ queue: r.queue, waiting: r.waiting, lagSeconds: r.lag_seconds })),
    lastHour: { finished: hour.rows[0]?.finished ?? 0, deadLetters: hour.rows[0]?.dead ?? 0 },
    deadlocksTotal: Number(dl.rows[0]?.deadlocks ?? 0),
    certificates: certs.map((c) => ({ provider: c.provider, daysLeft: c.days_left })),
    unmatchedPayments24h: unmatched.n,
  };
}

/**
 * Raises the §27.4 alerts for one sample. `previousDeadlocks` is the counter seen by the previous run
 * of this process (null on the first run, which only sets the baseline). Returns the codes raised.
 */
export function evaluateOpsSignals(alerts: Alerts, s: OpsSignals, previousDeadlocks: number | null): string[] {
  const raised: string[] = [];
  const raise = (...args: Parameters<Alerts['raise']>) => {
    if (alerts.raise(...args)) raised.push(args[0]);
  };
  for (const q of s.queueLag) {
    if (q.lagSeconds > OPS_THRESHOLDS.queueLagSeconds) raise('queue_lag', { queue: q.queue, waiting: q.waiting, lagSeconds: q.lagSeconds }, { key: q.queue, throttleMs: 30 * 60_000 });
  }
  const { finished, deadLetters } = s.lastHour;
  if (deadLetters > 0 && deadLetters / Math.max(finished, deadLetters) > OPS_THRESHOLDS.deadLetterRate) {
    raise('dead_letters', { deadLetters, finished, rate: Math.round((deadLetters / Math.max(finished, deadLetters)) * 1000) / 1000 });
  }
  if (previousDeadlocks !== null && s.deadlocksTotal > previousDeadlocks) {
    raise('deadlocks', { newDeadlocks: s.deadlocksTotal - previousDeadlocks, total: s.deadlocksTotal }, { throttleMs: 15 * 60_000 });
  }
  for (const c of s.certificates) {
    if (c.daysLeft < OPS_THRESHOLDS.certificateDays) raise('certificate_expiring', { provider: c.provider, daysLeft: c.daysLeft }, { key: c.provider, throttleMs: 24 * 60 * 60_000 });
  }
  if (s.unmatchedPayments24h > 0) raise('payment_unmatched', { count24h: s.unmatchedPayments24h }, { throttleMs: 6 * 60 * 60_000 });
  return raised;
}
