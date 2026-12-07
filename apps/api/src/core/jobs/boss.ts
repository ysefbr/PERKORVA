import { CompiledQuery, type Kysely, type Transaction } from 'kysely';
import PgBoss from 'pg-boss';
import type { Database } from '../db/schema.js';

/**
 * pg-boss integration (plan §18.6, D-12). Application processes never migrate the pg-boss schema
 * (`migrate: false`); the migrator installs it as lp_owner and creates every registered queue,
 * because queue creation attaches partitions to tables owned by lp_owner.
 */
export const JOB_SCHEMA = 'pgboss';

/** Queues known so far. The full registry (§18.6) grows with each phase. */
export const QUEUES = [
  'system.heartbeat',
  'customers.export',
  'loyalty.expire_rewards',
  'loyalty.reconcile',
  'billing.process_payment_event',
  'billing.reconcile_payments',
  'billing.lifecycle',
  'billing.render_invoice',
  'billing.notify',
  'platform.daily_metrics',
  // P11 wallet (§18.6)
  'wallet.customer_changed',
  'wallet.tenant_changed',
  'wallet.apple.sync',
  'wallet.google.sync',
  'wallet.google.class_sync',
  'wallet.invalidate',
  'wallet.reconcile',
  'wallet.cert_check',
  'wallet.dead_letter',
  // P12 notifications (§16, §18.6)
  'notify.reward_unlocked',
  'notify.send',
  'notify.review_digest',
  'loyalty.reward_expiring_reminders',
  'maintenance.purge_notifications',
  'maintenance.purge_ops',
  // P13 operations (§27.4) and key rotation (§12.4)
  'ops.monitor',
  'security.rotate_credentials',
] as const;
export type QueueName = (typeof QUEUES)[number];

/**
 * Per-queue policy (§18.6). `short` keeps at most one QUEUED job per singleton key, so bursts collapse
 * (a job that is already running does not block the next one). Provider calls retry 8 times with
 * exponential backoff from 30 s, then land in `wallet.dead_letter` (kept 30 days, never consumed;
 * admins retry from A-12).
 */
const WALLET_PROVIDER_QUEUE = { policy: 'short', retryLimit: 8, retryDelay: 30, retryBackoff: true, deadLetter: 'wallet.dead_letter' } as const;
export const QUEUE_OPTIONS: Partial<Record<QueueName, Omit<PgBoss.Queue, 'name'>>> = {
  'wallet.customer_changed': { policy: 'short', retryLimit: 5, retryDelay: 10, retryBackoff: true, deadLetter: 'wallet.dead_letter' },
  'wallet.tenant_changed': { policy: 'short', retryLimit: 5, retryDelay: 10, retryBackoff: true, deadLetter: 'wallet.dead_letter' },
  'wallet.apple.sync': WALLET_PROVIDER_QUEUE,
  'wallet.google.sync': WALLET_PROVIDER_QUEUE,
  'wallet.google.class_sync': WALLET_PROVIDER_QUEUE,
  'wallet.invalidate': WALLET_PROVIDER_QUEUE,
  'wallet.reconcile': { retryLimit: 3, retryDelay: 60, retryBackoff: true },
  'wallet.cert_check': { retryLimit: 3, retryDelay: 60, retryBackoff: true },
  'wallet.dead_letter': { retentionDays: 30 },
  'notify.reward_unlocked': { policy: 'short', retryLimit: 5, retryDelay: 30, retryBackoff: true },
  'notify.send': { policy: 'short', retryLimit: 5, retryDelay: 60, retryBackoff: true },
  'notify.review_digest': { retryLimit: 3, retryDelay: 300, retryBackoff: true },
  'loyalty.reward_expiring_reminders': { retryLimit: 3, retryDelay: 300, retryBackoff: true },
  'maintenance.purge_notifications': { retryLimit: 3, retryDelay: 600 },
  'maintenance.purge_ops': { policy: 'singleton', retryLimit: 3, retryDelay: 600 },
  'customers.export': { retryLimit: 2, retryDelay: 30, retryBackoff: true },
  'ops.monitor': { policy: 'singleton', retryLimit: 0 },
  'security.rotate_credentials': { policy: 'short', retryLimit: 5, retryDelay: 60, retryBackoff: true },
};

/**
 * Worker fetch options (P13 finding). A pg-boss worker waits `pollingIntervalSeconds` after EVERY fetch,
 * so its throughput is at most batchSize ÷ interval: with the defaults (1 job, 2 s) a queue drains at
 * 0.5 jobs/s, and a 10,000-pass wallet update would take hours. High-volume queues fetch batches every
 * second; provider rate limits are still enforced by the spread `startAfter` of each job (§18.10).
 */
const BURST = { batchSize: 25, pollingIntervalSeconds: 1 } as const;
const FAN_OUT = { batchSize: 5, pollingIntervalSeconds: 1 } as const;
export const WORK_OPTIONS: Partial<Record<QueueName, { batchSize: number; pollingIntervalSeconds: number }>> = {
  'wallet.apple.sync': BURST,
  'wallet.google.sync': BURST,
  'wallet.invalidate': BURST,
  'wallet.customer_changed': BURST,
  'notify.reward_unlocked': BURST,
  'notify.send': BURST,
  'billing.process_payment_event': { batchSize: 10, pollingIntervalSeconds: 1 },
  'wallet.tenant_changed': FAN_OUT,
  'wallet.google.class_sync': FAN_OUT,
  'wallet.reconcile': FAN_OUT,
  'customers.export': FAN_OUT,
  'loyalty.reward_expiring_reminders': FAN_OUT,
  'notify.review_digest': FAN_OUT,
  'security.rotate_credentials': FAN_OUT,
};

/**
 * Registers a worker that handles each job of a batch on its own: a failing job is failed alone (and
 * retried or dead-lettered by its queue policy) while the others of the batch complete. pg-boss only
 * completes jobs still `active`, so a job failed here is not completed afterwards.
 */
export function workEach<T extends object>(
  boss: PgBoss,
  queue: QueueName,
  handler: (job: PgBoss.JobWithMetadata<T>) => Promise<unknown>,
  onError?: (err: unknown, job: PgBoss.JobWithMetadata<T>) => void,
): Promise<string> {
  return boss.work<T>(queue, { ...(WORK_OPTIONS[queue] ?? {}), includeMetadata: true }, async (jobs) => {
    for (const job of jobs) {
      try {
        await handler(job);
      } catch (err) {
        onError?.(err, job);
        await boss.fail(queue, job.id, { message: err instanceof Error ? err.message : String(err) });
      }
    }
  });
}

export function createBoss(connectionString: string, options: { migrate: boolean; supervise?: boolean; schedule?: boolean }): PgBoss {
  return new PgBoss({
    connectionString,
    schema: JOB_SCHEMA,
    migrate: options.migrate,
    // The API only enqueues: maintenance and cron scheduling belong to the worker.
    supervise: options.supervise ?? true,
    schedule: options.schedule ?? true,
    application_name: 'lp-jobs',
  });
}

/**
 * Adapter that lets pg-boss write a job through the CALLER'S transaction connection, so a
 * rolled-back business transaction never emits a job (plan §18.6 "transactional enqueue").
 * Verified by the P1 spike test `test/db/jobs-transactional.test.ts` (ADR 0003).
 */
export function txExecutor(tx: Transaction<Database> | Kysely<Database>) {
  return {
    executeSql: async (text: string, values: unknown[] = []) => {
      const result = await tx.executeQuery(CompiledQuery.raw(text, values));
      return { rows: result.rows as unknown[] };
    },
  };
}

/** What application code needs from the queue: a send that joins the caller's transaction. */
export interface EnqueueOptions {
  /** Collapses duplicates on `short` queues (§18.6). */
  singletonKey?: string;
  /** Delay in seconds. */
  startAfter?: number;
}
export interface JobQueue {
  enqueue(tx: Transaction<Database>, name: QueueName, data: Record<string, unknown>, options?: EnqueueOptions): Promise<void>;
}

/** `started` resolves once boss.start() finished; sends wait for it. */
export function pgBossQueue(boss: PgBoss, started: Promise<unknown>): JobQueue {
  return {
    async enqueue(tx, name, data, options = {}) {
      await started;
      await boss.send(name, data, {
        db: txExecutor(tx),
        ...(options.singletonKey ? { singletonKey: options.singletonKey } : {}),
        ...(options.startAfter ? { startAfter: options.startAfter } : {}),
      });
    },
  };
}
