import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { TEST_DB } from './env.js';

/**
 * Phase 1 foundation checks for tenant isolation (plan §5.4, §5.10 tests 2–4). A probe table is
 * created by the owner with the SAME helper every tenant table will use (enable_tenant_rls).
 */
const A = randomUUID();
const B = randomUUID();
let owner: pg.Client;
let app: DbHandle;
let appSingle: DbHandle;

beforeAll(async () => {
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
  await owner.query(`
    create table if not exists rls_probe (id uuid primary key, tenant_id uuid not null, note text);
    select enable_tenant_rls('rls_probe');
    grant select, insert, update on rls_probe to lp_app;
  `);
  app = createDb(TEST_DB.app, { max: 4 });
  appSingle = createDb(TEST_DB.app, { max: 1 });
});

afterAll(async () => {
  await app.close();
  await appSingle.close();
  await owner.query('drop table if exists rls_probe');
  await owner.end();
});

const ctx = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

describe('tenant RLS foundation', () => {
  it('fails closed with no tenant context: zero rows and inserts rejected', async () => {
    await withTenantTx(app.db, ctx(A), (tx) =>
      sql`insert into rls_probe (id, tenant_id, note) values (${randomUUID()}, ${A}, 'a1')`.execute(tx),
    );
    const { rows } = await sql<{ n: string }>`select count(*)::text as n from rls_probe`.execute(app.db);
    expect(rows[0]?.n).toBe('0');
    await expect(
      sql`insert into rls_probe (id, tenant_id) values (${randomUUID()}, ${A})`.execute(app.db),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('isolates tenants: A sees only A; writes to B are invisible or rejected', async () => {
    const bId = randomUUID();
    await withTenantTx(app.db, ctx(B), (tx) =>
      sql`insert into rls_probe (id, tenant_id, note) values (${bId}, ${B}, 'b1')`.execute(tx),
    );
    const seenByA = await withTenantTx(app.db, ctx(A), async (tx) => {
      const { rows } = await sql<{ tenant_id: string }>`select tenant_id from rls_probe`.execute(tx);
      return rows.map((r) => r.tenant_id);
    });
    expect(seenByA.length).toBeGreaterThan(0);
    expect(new Set(seenByA)).toEqual(new Set([A]));

    const updated = await withTenantTx(app.db, ctx(A), (tx) =>
      sql`update rls_probe set note = 'hijacked' where id = ${bId}`.execute(tx),
    );
    expect(Number(updated.numAffectedRows ?? 0)).toBe(0);

    await expect(
      withTenantTx(app.db, ctx(A), (tx) =>
        sql`insert into rls_probe (id, tenant_id) values (${randomUUID()}, ${B})`.execute(tx),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('never leaks context across pooled connections (single connection reused)', async () => {
    await withTenantTx(appSingle.db, ctx(A), (tx) => sql`select 1`.execute(tx));
    const inB = await withTenantTx(appSingle.db, ctx(B), async (tx) => {
      const { rows } = await sql<{ tenant_id: string }>`select tenant_id from rls_probe`.execute(tx);
      return rows.map((r) => r.tenant_id);
    });
    expect(inB.every((t) => t === B)).toBe(true);
    const { rows } = await sql<{ setting: string | null; n: string }>`
      select current_setting('app.tenant_id', true) as setting, (select count(*) from rls_probe)::text as n`.execute(
      appSingle.db,
    );
    expect(rows[0]?.setting ?? '').toBe('');
    expect(rows[0]?.n).toBe('0');
  });

  it('rejects a malformed tenant id instead of matching anything', async () => {
    await expect(
      appSingle.db.transaction().execute(async (tx) => {
        await sql`select set_config('app.tenant_id', 'not-a-uuid', true)`.execute(tx);
        await sql`select count(*) from rls_probe`.execute(tx);
      }),
    ).rejects.toMatchObject({ code: '22P02' });
    await expect(withTenantTx(app.db, ctx('not-a-uuid'), async () => 1)).rejects.toThrow(TypeError);
  });

  it('applies FORCE RLS to the table owner too', async () => {
    const { rows } = await owner.query<{ n: string }>('select count(*)::text as n from rls_probe');
    expect(rows[0]?.n).toBe('0');
    const { rows: flags } = await owner.query<{ rls: boolean; force: boolean }>(
      `select relrowsecurity as rls, relforcerowsecurity as force from pg_class where relname = 'rls_probe'`,
    );
    expect(flags[0]).toEqual({ rls: true, force: true });
  });

  it('lets lp_platform (BYPASSRLS) read across tenants', async () => {
    const platform = new pg.Client({ connectionString: TEST_DB.platform });
    await platform.connect();
    try {
      await owner.query('grant select on rls_probe to lp_platform');
      const { rows } = await platform.query<{ n: string }>('select count(distinct tenant_id)::text as n from rls_probe');
      expect(Number(rows[0]?.n)).toBeGreaterThanOrEqual(2);
    } finally {
      await platform.end();
    }
  });
});

describe('role and privilege foundation (plan §5.1)', () => {
  it('lp_app cannot create objects in the public schema', async () => {
    await expect(sql`create table should_fail (id int)`.execute(app.db)).rejects.toMatchObject({ code: '42501' });
  });

  it('PUBLIC cannot execute owner functions; lp_app can execute the context helpers', async () => {
    const { rows } = await owner.query<{ fn: string; pub: boolean; app: boolean }>(`
      select p.proname as fn,
             has_function_privilege('public', p.oid, 'execute') as pub,
             has_function_privilege('lp_app', p.oid, 'execute') as app
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in
        ('app_current_tenant','app_current_user','enable_tenant_rls','make_append_only','reject_mutation')
      order by p.proname`);
    const byName = Object.fromEntries(rows.map((r) => [r.fn, r]));
    expect(byName.app_current_tenant).toMatchObject({ pub: false, app: true });
    expect(byName.app_current_user).toMatchObject({ pub: false, app: true });
    expect(byName.enable_tenant_rls).toMatchObject({ pub: false, app: false });
  });

  it('role attributes match the plan', async () => {
    const { rows } = await owner.query<{ rolname: string; login: boolean; bypass: boolean }>(`
      select rolname, rolcanlogin as login, rolbypassrls as bypass from pg_roles
      where rolname like 'lp\\_%' order by rolname`);
    expect(rows).toEqual([
      { rolname: 'lp_app', login: true, bypass: false },
      { rolname: 'lp_backup', login: true, bypass: true },
      { rolname: 'lp_maintenance', login: false, bypass: true },
      { rolname: 'lp_owner', login: true, bypass: false },
      { rolname: 'lp_platform', login: true, bypass: true },
      { rolname: 'lp_resolver', login: false, bypass: true },
    ]);
  });

  it('lp_backup (P13 dumps) reads every table through pg_read_all_data and can write none', async () => {
    const { rows } = await owner.query<{ member: boolean; ins: boolean; upd: boolean; del: boolean }>(`
      select pg_has_role('lp_backup', 'pg_read_all_data', 'member') as member,
             has_table_privilege('lp_backup', 'customers', 'INSERT') as ins,
             has_table_privilege('lp_backup', 'loyalty_ledger_entries', 'UPDATE') as upd,
             has_table_privilege('lp_backup', 'visits', 'DELETE') as del`);
    expect(rows[0]).toEqual({ member: true, ins: false, upd: false, del: false });
  });
});
