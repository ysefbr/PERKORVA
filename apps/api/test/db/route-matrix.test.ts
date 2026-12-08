import { sql } from 'kysely';
import { ROLE_PERMISSIONS, type TenantPermission, type TenantRole } from '@lp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { call, idemKey, tenantApp, type TestApp } from './helpers.js';
import { addCustomer, addMember, loyaltyBusiness, perVisit, visit, type Biz } from './loyalty-helpers.js';
import { listRoutes, type RouteEntry } from './routes.js';

/**
 * Generated from the live route registry (Express router stack), so a new route is covered without
 * editing this file:
 *  - §26.4 #7 cross-tenant matrix: every tenant route with an `{id}` called as business A's owner with
 *    business B's ids → 404, and B's rows (counts and updated_at) unchanged;
 *  - §26.5 RBAC matrix: every permission- or role-protected tenant route called by each role → `403
 *    FORBIDDEN` exactly when the role lacks the permission, never otherwise; no database change on denial.
 */
let t: TestApp;
let A: Biz;
let B: Biz;
const ids: Record<'A' | 'B', Record<string, string>> = { A: {}, B: {} };
const PREFIX = '/api/v1/t/:slug';
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

/** The id kind of each `:param`, from the path segment before it. */
const KIND: Record<string, string> = {
  customers: 'customer',
  visits: 'visit',
  rewards: 'reward',
  services: 'service',
  branches: 'branch',
  'staff-members': 'staff',
  members: 'member',
  invitations: 'invitation',
  exports: 'export',
  'attribute-values': 'definition',
  cycles: 'cycle',
  invoices: 'invoice',
  payments: 'payment',
};

async function seed(b: Biz, key: 'A' | 'B') {
  const customer = await addCustomer(t, b);
  const v = await visit(t, b, customer);
  expect(v.status).toBe(201);
  const staff = await call(t.app, 'post', `/api/v1/t/${b.slug}/staff-members`, b.u).send({ displayName: 'Rami', serviceIds: [] });
  const invitation = await call(t.app, 'post', `/api/v1/t/${b.slug}/invitations`, b.u).send({ email: `inv-${key}-${Date.now()}@example.com`, role: 'staff' });
  const exp = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/exports`, b.u).set('Idempotency-Key', idemKey()).send({});
  const rows = await withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => ({
    cycle: (await tx.selectFrom('loyalty_cycles').select('id').where('tenant_id', '=', b.tenantId).executeTakeFirstOrThrow()).id,
    reward: (await tx.selectFrom('rewards').select('id').where('tenant_id', '=', b.tenantId).executeTakeFirst())?.id,
    member: (await tx.selectFrom('tenant_memberships').select('id').where('tenant_id', '=', b.tenantId).executeTakeFirstOrThrow()).id,
    invitation: (await tx.selectFrom('invitations').select('id').where('tenant_id', '=', b.tenantId).executeTakeFirst())?.id,
    export: (await tx.selectFrom('customer_exports').select('id').where('tenant_id', '=', b.tenantId).executeTakeFirst())?.id,
  }));
  const def = await sql<{ id: string }>`select id from service_attribute_definitions limit 1`.execute(t.handle.db);
  ids[key] = {
    customer,
    visit: v.body.visit.id,
    cycle: rows.cycle,
    reward: rows.reward ?? '00000000-0000-7000-8000-000000000001',
    service: Object.values(b.services)[0]!,
    branch: b.branchId,
    staff: staff.body.staffMember?.id ?? staff.body.id ?? '00000000-0000-7000-8000-000000000002',
    member: rows.member,
    invitation: rows.invitation ?? invitation.body.invitation?.id ?? '00000000-0000-7000-8000-000000000003',
    export: rows.export ?? exp.body.export?.id ?? '00000000-0000-7000-8000-000000000004',
    definition: def.rows[0]?.id ?? '00000000-0000-7000-8000-000000000005',
    invoice: '00000000-0000-7000-8000-000000000006',
    payment: '00000000-0000-7000-8000-000000000007',
  };
}

/** Row counts and the newest updated_at of the business's tables. */
async function fingerprint(tenantId: string) {
  return withTenantTx(t.handle.db, sys(tenantId), async (tx) => {
    const out: Record<string, string> = {};
    for (const table of ['customers', 'customer_credentials', 'visits', 'rewards', 'loyalty_cycles', 'loyalty_ledger_entries', 'services', 'branches', 'staff_members', 'tenant_memberships', 'invitations', 'customer_exports', 'tenants'] as const) {
      const hasUpdated = table !== 'loyalty_ledger_entries';
      const { rows } = await sql<{ n: string; u: string | null }>`select count(*)::text as n, ${hasUpdated ? sql`max(updated_at)::text` : sql`null`} as u from ${sql.table(table)}`.execute(tx);
      out[table] = `${rows[0]!.n}/${rows[0]!.u}`;
    }
    return out;
  });
}

function fill(route: RouteEntry, slug: string, who: 'A' | 'B'): string | null {
  const segments = route.path.replace(PREFIX, `/api/v1/t/${slug}`).split('/');
  for (let i = 0; i < segments.length; i++) {
    if (!segments[i]!.startsWith(':')) continue;
    const kind = KIND[segments[i - 1]!];
    if (!kind) return null;
    segments[i] = ids[who][kind]!;
  }
  return segments.join('/');
}

/**
 * Minimal VALID bodies, so a mutation reaches its id lookup instead of stopping at validation (a 400
 * would prove nothing about isolation). Keyed by method and the path after the tenant prefix.
 */
const BODY: Record<string, () => object> = {
  'PATCH /branches/:id': () => ({ name: 'Probe location' }),
  'PATCH /services/:id': () => ({ name: 'Probe service' }),
  'PATCH /staff-members/:id': () => ({ displayName: 'Probe' }),
  'PATCH /members/:id': () => ({ role: 'staff' }),
  'PATCH /customers/:id': () => ({ firstName: 'Probe' }),
  'POST /customers/:id/deactivate': () => ({ reason: 'cross-tenant probe' }),
  'POST /customers/:id/anonymize': () => ({ confirmFirstName: 'Lina' }),
  'POST /customers/:id/credentials/rotate': () => ({ kinds: ['qr'], reason: 'cross-tenant probe' }),
  'POST /visits/:id/void': () => ({ reason: 'cross-tenant probe' }),
  'POST /visits/:id/partial-refund': () => ({ refundAmountMinor: '1.000', reason: 'cross-tenant probe' }),
  'POST /rewards/:id/redeem': () => ({ branchId: A.branchId }),
  'POST /rewards/:id/cancel': () => ({ reason: 'cross-tenant probe' }),
  'POST /customers/:id/loyalty-adjustments': () => ({ points: 1, kind: 'goodwill', reason: 'cross-tenant probe' }),
  'POST /billing/invoices/:id/payment-reports': () => ({ amountMinor: 1000, paidOn: '2026-01-02', reference: 'PROBE-1' }),
};

const send = (route: RouteEntry, path: string, s: { cookie: string; csrf: string }) => {
  const m = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
  const r = call(t.app, m, path, s).set('Idempotency-Key', idemKey());
  return m === 'get' || m === 'delete' ? r : r.send(BODY[`${route.method} ${route.path.replace(PREFIX, '')}`]?.() ?? {});
};

beforeAll(async () => {
  t = tenantApp();
  A = await loyaltyBusiness(t, { plan: 'business', rules: perVisit({ requiredPoints: 1 }) });
  B = await loyaltyBusiness(t, { plan: 'business', rules: perVisit({ requiredPoints: 1 }) });
  await seed(A, 'A');
  await seed(B, 'B');
});
afterAll(() => t.handle.close());

describe('§26.4 #7 cross-tenant route matrix (generated)', () => {
  it("every tenant route with an id answers 404 to business A's owner for business B's ids; B unchanged", async () => {
    const routes = listRoutes(t.app).filter((r) => r.path.startsWith(PREFIX) && /\/:(?!slug)/.test(r.path));
    expect(routes.length).toBeGreaterThanOrEqual(25);
    const unmapped = routes.filter((r) => fill(r, A.slug, 'B') === null).map((r) => `${r.method} ${r.path}`);
    expect(unmapped, 'add the id kind of these routes to KIND').toEqual([]);

    const before = await fingerprint(B.tenantId);
    const leaks: string[] = [];
    for (const r of routes) {
      const res = await send(r, fill(r, A.slug, 'B')!, A.u);
      if (res.status !== 404) leaks.push(`${r.method} ${r.path} → ${res.status} ${res.body?.code ?? ''}`);
    }
    expect(leaks).toEqual([]);
    expect(await fingerprint(B.tenantId)).toEqual(before);
  });
});

describe('§26.5 RBAC matrix (generated)', () => {
  it('403 FORBIDDEN exactly when the role lacks the permission or role; no change on denial', async () => {
    const sessions: Record<TenantRole, { cookie: string; csrf: string }> = {
      owner: A.u,
      manager: await addMember(t, A.tenantId, 'manager'),
      staff: await addMember(t, A.tenantId, 'staff'),
    };
    const routes = listRoutes(t.app).filter((r) => r.path.startsWith(PREFIX) && (r.permissions.length || r.roles.length));
    expect(routes.length).toBeGreaterThan(50);
    const wrong: string[] = [];
    let denied = 0;
    // Denials first (they must change nothing), then the allowed calls.
    for (const pass of ['denied', 'allowed'] as const) {
      const before = await fingerprint(A.tenantId);
      for (const r of routes) {
        const path = fill(r, A.slug, 'A');
        if (!path) continue;
        for (const role of ['owner', 'manager', 'staff'] as const) {
          const allowed = r.permissions.every((p) => ROLE_PERMISSIONS[role].has(p as TenantPermission)) && (!r.roles.length || r.roles.includes(role));
          if ((pass === 'denied') === allowed) continue;
          const res = await send(r, path, sessions[role]);
          const forbidden = res.status === 403 && res.body?.code === 'FORBIDDEN' && (Array.isArray(res.body.missing) || !r.permissions.length);
          if (!allowed && !forbidden) wrong.push(`${role} ${r.method} ${r.path}: expected 403 FORBIDDEN, got ${res.status} ${res.body?.code ?? ''}`);
          if (allowed && res.status === 403 && Array.isArray(res.body?.missing)) wrong.push(`${role} ${r.method} ${r.path}: allowed but 403 (missing ${res.body.missing})`);
          if (!allowed) denied++;
        }
      }
      if (pass === 'denied') expect(await fingerprint(A.tenantId)).toEqual(before);
    }
    expect(wrong).toEqual([]);
    expect(denied).toBeGreaterThan(20);
  });
});
