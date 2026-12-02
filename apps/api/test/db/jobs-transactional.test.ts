import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import { createBoss, txExecutor } from '../../src/core/jobs/boss.js';
import { TEST_DB } from './env.js';

/**
 * P1 SPIKE (plan §18.6, §28 P1): can pg-boss enqueue through the caller's transaction so that a
 * rolled-back business transaction never emits a job? Outcome recorded in ADR 0003.
 */
type Boss = ReturnType<typeof createBoss>;
let app: DbHandle;
let boss: Boss;

beforeAll(async () => {
  app = createDb(TEST_DB.app, { max: 4 });
  boss = createBoss(TEST_DB.app, { migrate: false });
  await boss.start();
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await app.close();
});

async function countJobs(marker: string): Promise<number> {
  const { rows } = await sql<{ n: string }>`
    select count(*)::text as n from pgboss.job where name = 'system.heartbeat' and data->>'marker' = ${marker}`.execute(
    app.db,
  );
  return Number(rows[0]?.n ?? 0);
}

describe('pg-boss transactional enqueue (spike)', () => {
  it('runs as lp_app with migrate:false against the schema installed by the migrator', async () => {
    const id = await boss.send('system.heartbeat', { marker: 'direct' });
    expect(id).toBeTruthy();
    expect(await countJobs('direct')).toBe(1);
  });

  it('a job sent inside a ROLLED BACK transaction does not exist', async () => {
    await expect(
      app.db.transaction().execute(async (tx) => {
        await boss.send('system.heartbeat', { marker: 'rolled-back' }, { db: txExecutor(tx) });
        throw new Error('business failure');
      }),
    ).rejects.toThrow('business failure');
    expect(await countJobs('rolled-back')).toBe(0);
  });

  it('a job sent inside a COMMITTED transaction exists exactly once', async () => {
    await app.db.transaction().execute(async (tx) => {
      await boss.send('system.heartbeat', { marker: 'committed' }, { db: txExecutor(tx) });
    });
    expect(await countJobs('committed')).toBe(1);
  });
});
