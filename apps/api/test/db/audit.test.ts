import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordAudit } from '../../src/core/audit/audit.js';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { TEST_DB } from './env.js';

/** audit_logs: append-only, partitioned, tenant RLS for lp_app (plan §9.4, §5.4). */
const A = randomUUID();
const B = randomUUID();
let app: DbHandle;
let platform: DbHandle;
let owner: pg.Client;
const ctx = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

beforeAll(async () => {
  app = createDb(TEST_DB.app, { max: 2 });
  platform = createDb(TEST_DB.platform, { max: 2 });
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
});
afterAll(async () => {
  await app.close();
  await platform.close();
  await owner.end();
});

describe('audit_logs', () => {
  it('records events for the current tenant and hides other tenants', async () => {
    await withTenantTx(app.db, ctx(A), (tx) => recordAudit(tx, { tenantId: A, actorType: 'system', action: 'probe.recorded' }));
    await withTenantTx(app.db, ctx(B), (tx) => recordAudit(tx, { tenantId: B, actorType: 'system', action: 'probe.recorded' }));
    const seen = await withTenantTx(app.db, ctx(A), (tx) =>
      tx.selectFrom('audit_logs').select('tenant_id').where('action', '=', 'probe.recorded').execute(),
    );
    expect(seen.map((r) => r.tenant_id)).toEqual([A]);
  });

  it('rejects writing another tenant’s (or a null-tenant) row from lp_app', async () => {
    await expect(
      withTenantTx(app.db, ctx(A), (tx) => recordAudit(tx, { tenantId: B, actorType: 'system', action: 'probe.forged' })),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      withTenantTx(app.db, ctx(A), (tx) => recordAudit(tx, { tenantId: null, actorType: 'system', action: 'probe.forged' })),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('is append-only: no UPDATE/DELETE for lp_app (grant) or the owner (trigger)', async () => {
    await expect(
      withTenantTx(app.db, ctx(A), (tx) => sql`update audit_logs set reason = 'x'`.execute(tx)),
    ).rejects.toMatchObject({ code: '42501' });
    // Partitions carry no RLS of their own, so the owner can see rows there — the trigger must stop it.
    const part = `audit_logs_${new Date().toISOString().slice(0, 7).replace('-', '')}`;
    await expect(owner.query(`delete from ${part}`)).rejects.toMatchObject({ code: '0A000' });
    await expect(owner.query(`update ${part} set reason = 'tampered'`)).rejects.toMatchObject({ code: '0A000' });
  });

  it('allows retention deletes only when acting as lp_maintenance', async () => {
    const part = `audit_logs_${new Date().toISOString().slice(0, 7).replace('-', '')}`;
    await owner.query('begin');
    try {
      await owner.query(`grant select, delete on ${part} to lp_maintenance`);
      await owner.query('set local role lp_maintenance');
      await expect(owner.query(`delete from ${part} where action = 'nonexistent.action'`)).resolves.toBeDefined();
    } finally {
      await owner.query('rollback');
    }
  });

  it('partitions are not directly accessible to application roles', async () => {
    const part = `audit_logs_${new Date().toISOString().slice(0, 7).replace('-', '')}`;
    await expect(sql`select count(*) from ${sql.table(part)}`.execute(app.db)).rejects.toMatchObject({ code: '42501' });
  });

  it('lets lp_platform write platform-wide events (tenant_id NULL)', async () => {
    await platform.db.transaction().execute((tx) =>
      recordAudit(tx, { tenantId: null, actorType: 'platform', action: 'platform.probe' }),
    );
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from audit_logs where action = 'platform.probe'`.execute(
      platform.db,
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('creates future monthly partitions idempotently', async () => {
    const { rows } = await sql<{ created: number }>`select create_audit_partitions(3) as created`.execute(app.db);
    expect(rows[0]!.created).toBe(0);
  });
});
