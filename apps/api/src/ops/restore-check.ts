import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';

/**
 * Restore verification (plan §26.11): run against a freshly restored copy, as a role that bypasses RLS
 * (superuser of the scratch server, or lp_backup). Read-only. Checks:
 *  1. migrations: every file in db/migrations is recorded as applied, and nothing unknown is;
 *  2. row counts: each key table holds at least the rows counted just before the dump (manifest);
 *  3. loyalty invariants I1–I4 (§11.5) over all cycles;
 *  4. RLS catalog: every tenant table has RLS enabled and forced with a `tenant_isolation` policy.
 */
export interface CheckResult {
  name: string;
  ok: boolean;
  detail: Record<string, unknown>;
}

export interface RestoreReport {
  ok: boolean;
  checks: CheckResult[];
  durationMs: number;
}

/** Tables with tenant_id that are not tenant-scoped by design (same list as the RLS catalog test). */
const RLS_EXEMPT = ['trial_grants', 'payment_events', 'rls_probe'];

export function manifestSql(dir: string): string {
  return readFileSync(join(dir, 'manifest.sql'), 'utf8');
}

export async function readCounts(client: pg.ClientBase, sqlText: string): Promise<Record<string, number>> {
  const { rows } = await client.query<{ json_build_object: Record<string, string | number> }>(sqlText);
  const raw = rows[0]!.json_build_object;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
}

export async function runRestoreChecks(
  client: pg.ClientBase,
  opts: { migrationsDir: string; manifestSql: string; manifest?: Record<string, number> | null },
): Promise<RestoreReport> {
  const started = Date.now();
  const checks: CheckResult[] = [];

  // 1. Migrations
  const files = readdirSync(opts.migrationsDir).filter((f) => f.endsWith('.sql')).map((f) => f.replace(/\.sql$/, '')).sort();
  const { rows: applied } = await client.query<{ name: string }>('select name from kysely_migration order by name');
  const names = applied.map((r) => r.name);
  const missing = files.filter((f) => !names.includes(f));
  const unknown = names.filter((n) => !files.includes(n));
  checks.push({ name: 'migrations', ok: !missing.length && !unknown.length, detail: { applied: names.length, expected: files.length, missing, unknown } });

  // 2. Row counts
  const counts = await readCounts(client, opts.manifestSql);
  const short = opts.manifest ? Object.entries(opts.manifest).filter(([k, n]) => (counts[k] ?? -1) < n).map(([k, n]) => ({ table: k, expected: n, restored: counts[k] ?? null })) : [];
  checks.push({ name: 'row_counts', ok: !short.length, detail: { counts, compared: !!opts.manifest, short } });

  // 3. Invariants I1–I4
  const { rows: inv } = await client.query<{ i1: number; i2: number; i3: number; i4: number; cycles: number }>(`
    with sums as (select cycle_id, sum(points)::int as pts from loyalty_ledger_entries where cycle_id is not null group by cycle_id)
    select
      (select count(*)::int from loyalty_cycles) as cycles,
      (select count(*)::int from loyalty_cycles c left join sums s on s.cycle_id = c.id where c.earned_points <> coalesce(s.pts, 0)) as i1,
      (select count(*)::int from (select 1 from loyalty_cycles where status = 'active' group by tenant_id, customer_id, program_id having count(*) > 1) x) as i2,
      (select count(*)::int from loyalty_cycles c where (c.status = 'completed') <> exists (select 1 from rewards r where r.cycle_id = c.id and r.tenant_id = c.tenant_id)
                                                     and c.status in ('completed', 'active'))
        + (select count(*)::int from (select 1 from rewards where cycle_id is not null group by cycle_id having count(*) > 1) y) as i3,
      (select count(*)::int from loyalty_cycles where
         (status = 'active' and not (earned_points >= 0 and earned_points < required_points))
         or (status = 'completed' and earned_points <> required_points)
         or (status = 'superseded' and earned_points <> 0)) as i4`);
  const v = inv[0]!;
  checks.push({ name: 'invariants_i1_i4', ok: v.i1 + v.i2 + v.i3 + v.i4 === 0, detail: { ...v } });

  // 4. RLS catalog
  const { rows: rls } = await client.query<{ table: string; rls: boolean; force: boolean; policy: boolean }>(
    `select c.relname as table, c.relrowsecurity as rls, c.relforcerowsecurity as force,
            exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'tenant_isolation') as policy
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
        and exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'tenant_id')
        and c.relname <> all($1::text[])`,
    [RLS_EXEMPT],
  );
  const bad = rls.filter((r) => !r.rls || !r.force || !r.policy).map((r) => r.table);
  checks.push({ name: 'rls_catalog', ok: rls.length > 20 && !bad.length, detail: { tables: rls.length, failing: bad } });

  return { ok: checks.every((c) => c.ok), checks, durationMs: Date.now() - started };
}
