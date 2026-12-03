import { CompiledQuery, type Kysely, type Transaction } from 'kysely';
import PgBoss from 'pg-boss';
import type { Database } from '../db/schema.js';

/**
 * pg-boss integration (plan §18.6, D-12). Application processes never migrate the pg-boss schema
 * (`migrate: false`); the migrator installs it as lp_owner and creates every registered queue,
 * because queue creation attaches partitions to tables owned by lp_owner.
 */
export const JOB_SCHEMA = 'pgboss';

/** Queues known in Phase 1. The full registry (§18.6) grows with each phase. */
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
] as const;
export type QueueName = (typeof QUEUES)[number];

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
export interface JobQueue {
  enqueue(tx: Transaction<Database>, name: QueueName, data: Record<string, unknown>): Promise<void>;
}

/** `started` resolves once boss.start() finished; sends wait for it. */
export function pgBossQueue(boss: PgBoss, started: Promise<unknown>): JobQueue {
  return {
    async enqueue(tx, name, data) {
      await started;
      await boss.send(name, data, { db: txExecutor(tx) });
    },
  };
}
