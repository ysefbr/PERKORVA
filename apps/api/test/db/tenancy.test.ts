import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { uuidv7 } from '../../src/core/ids.js';
import { TEST_DB } from './env.js';
import { call, createBusiness, signedInUser, tenantApp, type TestApp } from './helpers.js';

/** Phase 3: categories, plans, onboarding, tenant profile, branches, entitlements (plan §14, §15.8, §19.4). */
let t: TestApp;
let owner: pg.Client;

beforeAll(async () => {
  t = tenantApp();
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
});
afterAll(async () => {
  await owner.end();
  await t.handle.close();
});

async function trialBusiness(planCode = 'pro') {
  const u = await signedInUser(t);
  const { res, slug } = await createBusiness(t, u);
  expect(res.status).toBe(201);
  const trial = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/start-trial`, u).send({});
  expect(trial.status).toBe(200);
  expect(trial.body.subscription.planCode).toBe('trial');
  if (planCode !== 'trial') expect((await call(t.app, 'post', `/api/v1/t/${slug}/billing/change-plan`, u).send({ planCode, interval: 'month' })).status).toBe(200);
  return { u, slug, tenantId: res.body.tenant.id as string };
}

describe('categories and plans (public catalog)', () => {
  it('lists the active seeded categories, localized and cacheable', async () => {
    const res = await call(t.app, 'get', '/api/v1/categories?locale=ar');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age=3600');
    const codes = res.body.items.map((c: { code: string }) => c.code);
    expect(codes).toEqual(expect.arrayContaining(['barbershop', 'spa_wellness', 'car_wash_detailing', 'other']));
    const barber = res.body.items.find((c: { code: string }) => c.code === 'barbershop');
    expect(barber.name).toMatch(/[\u0600-\u06FF]/);
  });

  it('templates need a session and 404 on an unknown category', async () => {
    expect((await call(t.app, 'get', '/api/v1/categories/barbershop/templates')).status).toBe(401);
    const u = await signedInUser(t);
    const res = await call(t.app, 'get', '/api/v1/categories/car_wash_detailing/templates', u);
    expect(res.status).toBe(200);
    expect(res.body.services.length).toBeGreaterThan(0);
    expect(res.body.loyaltyTemplates.filter((l: { isDefault: boolean }) => l.isDefault)).toHaveLength(1);
    expect(res.body.serviceAttributes.map((a: { key: string }) => a.key)).toContain('vehicle_class');
    const missing = await call(t.app, 'get', '/api/v1/categories/no_such_thing/templates', u);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('CATEGORY_NOT_FOUND');
  });

  it('a category inserted as data appears with its templates and can be onboarded (§26.14 item 1)', async () => {
    const code = `cat_${randomUUID().slice(0, 6)}`;
    const { rows } = await owner.query<{ id: string }>(
      `insert into business_categories (code, name, icon_key, default_unit_label_singular, default_unit_label_plural, sort_order)
       values ($1, '{"fr":"Toilettage","en":"Pet grooming"}', 'paw', '{"fr":"visite"}', '{"fr":"visites"}', 50) returning id`,
      [code],
    );
    const categoryId = rows[0]!.id;
    await owner.query(
      `insert into category_service_templates (category_id, name, price_type, default_price_minor) values ($1, '{"fr":"Bain"}', 'fixed', 25000)`,
      [categoryId],
    );
    await owner.query(
      `insert into category_loyalty_templates (category_id, code, is_default, name, earning_model, points_per_visit, required_points,
         reward_type, reward_name, reward_discount_bp)
       values ($1, 'default', true, '{"fr":"Carte"}', 'per_visit', 1, 8, 'discount_percent', '{"fr":"-50 %"}', 5000)`,
      [categoryId],
    );
    const list = await call(t.app, 'get', '/api/v1/categories?locale=en');
    expect(list.body.items.find((c: { code: string }) => c.code === code)?.name).toBe('Pet grooming');
    const u = await signedInUser(t);
    const tpl = await call(t.app, 'get', `/api/v1/categories/${code}/templates`, u);
    expect(tpl.body.services[0].defaultPrice).toEqual({ amountMinor: 25000, currency: 'TND' });
    const { res } = await createBusiness(t, u, { categoryCode: code });
    expect(res.status).toBe(201);
  });

  it('lists public plans with money objects and entitlements', async () => {
    const res = await call(t.app, 'get', '/api/v1/plans');
    expect(res.status).toBe(200);
    const starter = res.body.items.find((p: { code: string }) => p.code === 'starter');
    expect(starter.prices.month).toEqual({ amountMinor: 29000, currency: 'TND' });
    expect(starter.entitlements.earning_models).toEqual(['per_visit']);
  });
});

describe('onboarding', () => {
  it('creates a pending tenant with owner membership, Main branch and audit row', async () => {
    const u = await signedInUser(t);
    const { res, slug } = await createBusiness(t, u, { locale: 'en', phone: '22 123 456' });
    expect(res.status).toBe(201);
    expect(res.body.tenant).toMatchObject({ slug, status: 'pending', onboardingStep: 'business_details', phone: '+21622123456' });

    const me = await call(t.app, 'get', '/api/v1/auth/me', u);
    expect(me.body.memberships).toEqual([expect.objectContaining({ slug, role: 'owner', tenantStatus: 'pending', categoryCode: 'barbershop' })]);

    const branches = await call(t.app, 'get', `/api/v1/t/${slug}/branches`, u);
    expect(branches.body.items.map((b: { name: string }) => b.name)).toEqual(['Main']);

    const tenantId = res.body.tenant.id as string;
    const audit = await withTenantTx(t.handle.db, { tenantId, userId: null, actorType: 'system' }, (tx) =>
      tx.selectFrom('audit_logs').select('action').where('tenant_id', '=', tenantId).execute(),
    );
    expect(audit.map((a) => a.action)).toContain('tenant.created');
  });

  it('rejects taken, reserved and malformed slugs, bad phones and unknown categories', async () => {
    const u = await signedInUser(t);
    const { slug } = await createBusiness(t, u);
    expect((await createBusiness(t, u, { slug })).res.body.code).toBe('SLUG_TAKEN');
    expect((await createBusiness(t, u, { slug: slug.toUpperCase() })).res.body.code).toBe('SLUG_TAKEN');
    expect((await createBusiness(t, u, { slug: 'admin' })).res.body.code).toBe('SLUG_TAKEN');
    expect((await createBusiness(t, u, { slug: 'a--b' })).res.status).toBe(400);
    expect((await createBusiness(t, u, { phone: '123' })).res.status).toBe(400);
    expect((await createBusiness(t, u, { categoryCode: 'nope' })).res.body.code).toBe('CATEGORY_NOT_FOUND');
    const avail = await call(t.app, 'get', `/api/v1/onboarding/slug-availability?slug=${slug}`, u);
    expect(avail.body).toEqual({ slug, available: false });
  });

  it('caps pending tenants at 3 per user, even when requested concurrently', async () => {
    const u = await signedInUser(t);
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => createBusiness(t, u)));
    const statuses = results.map((r) => r.res.status).sort();
    expect(statuses).toEqual([201, 201, 201, 403, 403]);
    expect(results.find((r) => r.res.status === 403)!.res.body.reason).toBe('pending_tenant_limit');
  });

  it('requires a verified email and refuses platform staff (account separation)', async () => {
    const u = await signedInUser(t);
    await owner.query('update users set email_verified_at = null where id = $1', [u.userId]);
    expect((await createBusiness(t, u)).res.body.code).toBe('EMAIL_NOT_VERIFIED');
    await owner.query('update users set email_verified_at = now() where id = $1', [u.userId]);
    await owner.query(`insert into platform_role_assignments (id, user_id, role) values ($1, $2, 'support')`, [uuidv7(), u.userId]);
    const res = (await createBusiness(t, u)).res;
    expect(res.status).toBe(403);
    expect(res.body.reason).toBe('account_separation');
  });

  it('starts one trial per owner email on the Trial plan: pending → trial, trialing subscription, no invoice, checklist updated', async () => {
    const { u, slug, tenantId } = await trialBusiness('trial');
    const tenant = await call(t.app, 'get', `/api/v1/t/${slug}`, u);
    expect(tenant.body.tenant.status).toBe('trial');
    expect(tenant.body.entitlements).toMatchObject({ planCode: 'trial', subscriptionStatus: 'trialing' });
    // The Trial plan has Pro's limits and features.
    const pro = (await call(t.app, 'get', '/api/v1/plans')).body.items.find((p: { code: string }) => p.code === 'pro');
    expect(tenant.body.entitlements.values).toEqual(pro.entitlements);
    const view = await call(t.app, 'get', `/api/v1/t/${slug}/billing/subscription`, u);
    expect(view.body.openInvoices).toHaveLength(0);
    const checklist = await call(t.app, 'get', `/api/v1/t/${slug}/onboarding`, u);
    expect(checklist.body.checklist.find((c: { key: string }) => c.key === 'plan').done).toBe(true);

    // Already in trial: the onboarding policy blocks a second start.
    const again = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/start-trial`, u).send({});
    expect(again.body.code).toBe('TENANT_STATUS_BLOCKED');
    // A second business of the same owner cannot get another trial.
    const second = await createBusiness(t, u);
    const reused = await call(t.app, 'post', `/api/v1/t/${second.slug}/onboarding/start-trial`, u).send({});
    expect(reused.status).toBe(409);
    expect(reused.body.code).toBe('TRIAL_ALREADY_USED');
    expect((await call(t.app, 'get', `/api/v1/t/${second.slug}`, u)).body.tenant.status).toBe('pending');

    const audit = await withTenantTx(t.handle.db, { tenantId, userId: null, actorType: 'system' }, (tx) =>
      tx.selectFrom('audit_logs').select(['action', 'metadata']).where('tenant_id', '=', tenantId).execute(),
    );
    expect(audit.find((a) => a.action === 'tenant.status_changed')?.metadata).toEqual({ from: 'pending', to: 'trial' });
  });

  it('takes no plan choice: the trial is always the Trial plan', async () => {
    const u = await signedInUser(t);
    const { slug } = await createBusiness(t, u);
    const res = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/start-trial`, u).send({ planCode: 'pro' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    // Not offered in the public catalog.
    expect((await call(t.app, 'get', '/api/v1/plans')).body.items.map((p: { code: string }) => p.code)).not.toContain('trial');
  });
});

describe('tenant isolation and RBAC on /t/{slug}', () => {
  it('answers the same 404 for another business and for a slug that does not exist', async () => {
    const a = await trialBusiness();
    const b = await signedInUser(t);
    const other = await call(t.app, 'get', `/api/v1/t/${a.slug}`, b);
    const none = await call(t.app, 'get', `/api/v1/t/no-such-business`, b);
    expect(other.status).toBe(404);
    expect(other.body.code).toBe('TENANT_NOT_FOUND');
    expect(none.body.code).toBe(other.body.code);
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}`, b).send({ name: 'Hijack' })).status).toBe(404);
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}/branches`)).status).toBe(401);
  });

  it('a staff member reads but cannot configure; onboarding is owner-only', async () => {
    const a = await trialBusiness();
    const staff = await signedInUser(t);
    await withTenantTx(t.handle.db, { tenantId: a.tenantId, userId: null, actorType: 'system' }, (tx) =>
      tx.insertInto('tenant_memberships').values({ id: uuidv7(), tenant_id: a.tenantId, user_id: staff.userId, role: 'staff' }).execute(),
    );
    const view = await call(t.app, 'get', `/api/v1/t/${a.slug}`, staff);
    expect(view.status).toBe(200);
    expect(view.body.membership.role).toBe('staff');
    expect(view.body.membership.permissions).not.toContain('tenant:update');
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}/branches`, staff)).status).toBe(200);
    for (const [method, path, body] of [
      ['patch', `/api/v1/t/${a.slug}`, { name: 'Nope' }],
      ['post', `/api/v1/t/${a.slug}/branches`, { name: 'Annexe' }],
      ['get', `/api/v1/t/${a.slug}/onboarding`, undefined],
    ] as const) {
      const res = await call(t.app, method, path, staff).send(body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
  });

  it('requires the CSRF token on writes', async () => {
    const a = await trialBusiness();
    const res = await call(t.app, 'patch', `/api/v1/t/${a.slug}`, { cookie: a.u.cookie }).send({ name: 'No CSRF' });
    expect(res.body.code).toBe('CSRF_REJECTED');
  });
});

describe('tenant profile, branding and settings', () => {
  it('edits the profile while pending (configure policy) but not branding colours', async () => {
    const u = await signedInUser(t);
    const { slug } = await createBusiness(t, u);
    const res = await call(t.app, 'patch', `/api/v1/t/${slug}`, u).send({
      legalName: 'Salon Test SARL',
      address: { line1: '12 rue de Marseille', city: 'Tunis' },
      websiteUrl: 'https://salon.example',
    });
    expect(res.status).toBe(200);
    expect(res.body.tenant.address).toEqual({ line1: '12 rue de Marseille', city: 'Tunis' });
    const branding = await call(t.app, 'patch', `/api/v1/t/${slug}`, u).send({ branding: { primaryColor: '#1A1A2E', foregroundColor: '#FFFFFF' } });
    expect(branding.status).toBe(402);
    expect(branding.body).toMatchObject({ code: 'FEATURE_NOT_IN_PLAN', feature: 'custom_branding' });
    const checklist = await call(t.app, 'get', `/api/v1/t/${slug}/onboarding`, u);
    expect(checklist.body.checklist.find((c: { key: string }) => c.key === 'business_details').done).toBe(true);
  });

  it('applies entitled branding, enforces contrast, merges settings and rejects unknown fields', async () => {
    const a = await trialBusiness('pro');
    const ok = await call(t.app, 'patch', `/api/v1/t/${a.slug}`, a.u).send({ branding: { primaryColor: '#1A1A2E', foregroundColor: '#FFFFFF' } });
    expect(ok.status).toBe(200);
    expect(ok.body.tenant.branding).toEqual({ primaryColor: '#1A1A2E', foregroundColor: '#FFFFFF', logoUrl: null });
    const low = await call(t.app, 'patch', `/api/v1/t/${a.slug}`, a.u).send({ branding: { primaryColor: '#777777', foregroundColor: '#888888' } });
    expect(low.status).toBe(400);
    expect(low.body.errors[0].path).toBe('branding.foregroundColor');

    const settings = await call(t.app, 'patch', `/api/v1/t/${a.slug}`, a.u).send({ settings: { staffVoidWindowMinutes: 30 } });
    expect(settings.status).toBe(200);
    const view = await call(t.app, 'get', `/api/v1/t/${a.slug}`, a.u);
    expect(view.body.settings).toMatchObject({ schemaVersion: 2, staffVoidWindowMinutes: 30, inactiveCustomerDays: 45 });
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}`, a.u).send({ status: 'active' })).status).toBe(400);
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}`, a.u).send({ settings: { staffVoidWindowMinutes: 61 } })).status).toBe(400);
  });
});

describe('branches and entitlement limits', () => {
  it('blocks branch creation while pending (operate policy)', async () => {
    const u = await signedInUser(t);
    const { slug } = await createBusiness(t, u);
    const res = await call(t.app, 'post', `/api/v1/t/${slug}/branches`, u).send({ name: 'Annexe' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'TENANT_STATUS_BLOCKED', status: 403, tenantStatus: 'pending', policy: 'operate' });
  });

  it('enforces branches_limit (starter = 1) with 402 {key, limit, current}', async () => {
    const a = await trialBusiness('starter');
    const res = await call(t.app, 'post', `/api/v1/t/${a.slug}/branches`, a.u).send({ name: 'Annexe' });
    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', key: 'branches_limit', limit: 1, current: 1 });
  });

  it('lets exactly one of two concurrent creations at limit − 1 pass (L1c lock)', async () => {
    const a = await trialBusiness('pro'); // branches_limit 2, Main already counts
    const [x, y] = await Promise.all([
      call(t.app, 'post', `/api/v1/t/${a.slug}/branches`, a.u).send({ name: 'Annexe A' }),
      call(t.app, 'post', `/api/v1/t/${a.slug}/branches`, a.u).send({ name: 'Annexe B' }),
    ]);
    expect([x.status, y.status].sort()).toEqual([201, 402]);
  });

  it('names are unique per tenant; the last active branch cannot be closed; re-opening counts', async () => {
    const a = await trialBusiness('pro');
    const created = await call(t.app, 'post', `/api/v1/t/${a.slug}/branches`, a.u).send({
      name: 'Annexe',
      phone: '71 000 000',
      latitude: 36.8,
      longitude: 10.18,
      openingHours: { mon: [{ open: '09:00', close: '19:00' }] },
    });
    expect(created.status).toBe(201);
    expect(created.body.branch).toMatchObject({ phone: '+21671000000', latitude: 36.8, longitude: 10.18 });
    const dup = await call(t.app, 'patch', `/api/v1/t/${a.slug}/branches/${created.body.branch.id}`, a.u).send({ name: 'Principal' });
    expect(dup.body.code).toBe('NAME_TAKEN');

    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/branches`, a.u);
    const main = list.body.items.find((b: { name: string }) => b.name === 'Principal');
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}/branches/${main.id}`, a.u).send({ status: 'closed' })).status).toBe(200);
    const last = await call(t.app, 'patch', `/api/v1/t/${a.slug}/branches/${created.body.branch.id}`, a.u).send({ status: 'closed' });
    expect(last.body).toMatchObject({ code: 'INVALID_TRANSITION', reason: 'last_active_branch' });

    await call(t.app, 'post', `/api/v1/t/${a.slug}/branches`, a.u).send({ name: 'Annexe 2' }).expect(201);
    const reopen = await call(t.app, 'patch', `/api/v1/t/${a.slug}/branches/${main.id}`, a.u).send({ status: 'active' });
    expect(reopen.body.code).toBe('PLAN_LIMIT_REACHED');
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}/branches/${randomUUID()}`, a.u).send({ name: 'X' })).body.code).toBe('BRANCH_NOT_FOUND');
  });

  it('lp_app under tenant A cannot see tenant B rows (RLS on new tables)', async () => {
    const a = await trialBusiness();
    const b = await trialBusiness();
    const seen = await withTenantTx(t.handle.db, { tenantId: a.tenantId, userId: null, actorType: 'system' }, async (tx) => ({
      tenants: await tx.selectFrom('tenants').select('id').execute(),
      branches: await tx.selectFrom('branches').select('tenant_id').execute(),
      subs: await tx.selectFrom('subscriptions').select('tenant_id').execute(),
      members: await tx.selectFrom('tenant_memberships').select('tenant_id').execute(),
    }));
    expect(seen.tenants.map((r) => r.id)).toEqual([a.tenantId]);
    for (const rows of [seen.branches, seen.subs, seen.members]) {
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.tenant_id === a.tenantId)).toBe(true);
    }
    expect(b.tenantId).not.toBe(a.tenantId);
  });
});
