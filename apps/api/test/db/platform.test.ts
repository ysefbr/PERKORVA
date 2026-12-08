import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { TEST_DB } from './env.js';
import { adminCall, call, CARD_APP_URL, freshTotp, createBusiness, idemKey, platformAdmin, platformApp, signedInUser, tenantApp, trialBusiness, uniquePhone, type TestApp } from './helpers.js';
import { addCustomer, invariants, loyaltyBusiness, perVisit, visit } from './loyalty-helpers.js';

/** Phase 10: platform administration (§24 A-02–A-04, A-09–A-16; §26.14; §5.9; §8). */
let t: TestApp;
let p: TestApp;
type S = Awaited<ReturnType<typeof platformAdmin>>;
let root: S;
let root2: S;
let support: S;
let billing: S;

beforeAll(async () => {
  t = tenantApp();
  p = platformApp();
  [root, root2, support, billing] = await Promise.all([platformAdmin(p, 'super_admin'), platformAdmin(p, 'super_admin'), platformAdmin(p, 'support'), platformAdmin(p, 'billing_admin')]);
});
afterAll(async () => {
  await t.handle.close();
  await p.handle.close();
});

const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const L = (fr: string, en = fr, ar = fr) => ({ fr, en, ar });

describe('§26.14 test_generic_service: an admin-created category used end to end without deployment', () => {
  it('creates the category, templates and attributes through admin-api, then onboards, earns and redeems', async () => {
    const code = `test_generic_service_${randomUUID().slice(0, 6)}`;
    const cat = await adminCall(p, root, 'post', '/categories').send({
      code,
      name: L('Service générique', 'Generic service', 'خدمة عامة'),
      iconKey: 'store',
      unitLabelSingular: L('crédit', 'credit'),
      unitLabelPlural: L('crédits', 'credits'),
      capabilities: ['service_attributes'],
    });
    expect(cat.status, JSON.stringify(cat.body)).toBe(201);
    const catId = cat.body.id as string;
    // Code is immutable: PATCH refuses it as an unknown field.
    expect((await adminCall(p, root, 'patch', `/categories/${catId}`).send({ code: 'other' })).status).toBe(400);

    const s1 = await adminCall(p, root, 'post', `/categories/${catId}/service-templates`).send({ name: L('Séance standard', 'Standard session'), priceType: 'fixed', defaultPriceMinor: 20000, loyaltyPoints: 2, sortOrder: 1 });
    const s2 = await adminCall(p, root, 'post', `/categories/${catId}/service-templates`).send({ name: L('Séance premium', 'Premium session'), priceType: 'from', defaultPriceMinor: 35000, loyaltyPoints: 3, sortOrder: 2 });
    expect([s1.status, s2.status]).toEqual([201, 201]);
    const badTpl = await adminCall(p, root, 'post', `/categories/${catId}/service-templates`).send({ name: L('x'), priceType: 'fixed' });
    expect(badTpl.status).toBe(400);

    const minutes = await adminCall(p, root, 'post', `/categories/${catId}/attributes`).send({ key: 'session_minutes', label: L('Durée (min)', 'Minutes'), dataType: 'integer', isRequired: true });
    const outdoor = await adminCall(p, root, 'post', `/categories/${catId}/attributes`).send({ key: 'outdoor', label: L('En extérieur', 'Outdoor'), dataType: 'boolean' });
    expect([minutes.status, outdoor.status]).toEqual([201, 201]);

    // Loyalty template validated like a tenant program: a free service needs a service template.
    const invalid = await adminCall(p, root, 'post', `/categories/${catId}/loyalty-templates`).send({ code: 'bad', name: L('x'), earningModel: 'per_service', requiredPoints: 10, rewardType: 'free_service', rewardName: L('x') });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe('TEMPLATE_INVALID');
    const lt = await adminCall(p, root, 'post', `/categories/${catId}/loyalty-templates`).send({
      code: 'generic_credits',
      isDefault: true,
      name: L('Crédits par séance', 'Credits per session'),
      earningModel: 'per_service',
      requiredPoints: 6,
      rewardType: 'custom',
      rewardName: L('Séance offerte', 'Free session'),
      rewardValidityDays: 90,
    });
    expect(lt.status, JSON.stringify(lt.body)).toBe(201);

    // 1. Onboarding loads everything from the database.
    const u = await signedInUser(t);
    const cats = await call(t.app, 'get', '/api/v1/categories?locale=en', u);
    expect(cats.body.items.find((c: { code: string }) => c.code === code)).toMatchObject({ name: 'Generic service', iconKey: 'store', unitLabel: { plural: 'credits' } });
    const tpl = (await call(t.app, 'get', `/api/v1/categories/${code}/templates?locale=en`, u)).body;
    expect(tpl.services.map((s: { name: string }) => s.name)).toEqual(['Standard session', 'Premium session']);
    expect(tpl.serviceAttributes.map((a: { key: string; dataType: string }) => `${a.key}:${a.dataType}`)).toEqual(['session_minutes:integer', 'outdoor:boolean']);
    expect(tpl.loyaltyTemplates[0]).toMatchObject({ earningModel: 'per_service', isDefault: true, reward: { type: 'custom', name: 'Free session' } });

    const { res, slug } = await createBusiness(t, u, { categoryCode: code, name: 'Generic Studio' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const tenantId = res.body.tenant.id as string;
    const api = (m: 'get' | 'post' | 'put', path: string) => call(t.app, m, `/api/v1/t/${slug}${path}`, u);

    // 2. Typed attributes validate (type and required errors → ATTRIBUTE_INVALID).
    const fromTemplates = (attrs: Record<string, unknown>) =>
      tpl.services.map((s: { id: string; name: string; priceType: string; defaultPrice: { amountMinor: number } }) => ({ templateId: s.id, name: s.name, priceType: s.priceType, priceMinor: s.defaultPrice.amountMinor, attributes: attrs }));
    const wrongType = await api('post', '/onboarding/services').send({ fromTemplates: fromTemplates({ session_minutes: 'long' }), custom: [] });
    expect(wrongType.body.code).toBe('ATTRIBUTE_INVALID');
    const missing = await api('post', '/onboarding/services').send({ fromTemplates: fromTemplates({ outdoor: true }), custom: [] });
    expect(missing.body.code).toBe('ATTRIBUTE_INVALID');
    const created = await api('post', '/onboarding/services').send({ fromTemplates: fromTemplates({ session_minutes: 45, outdoor: false }), custom: [] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.services[0].attributes).toEqual({ session_minutes: 45, outdoor: false });
    expect((await api('post', '/onboarding/start-trial').send({})).status).toBe(200);

    // 3. The suggested template produces a valid version; every field stays editable.
    const loyaltyTpl = (await api('get', '/loyalty/templates?locale=en')).body.items[0];
    expect(loyaltyTpl.rules.earningModel).toBe('per_service');
    const services = created.body.services as { id: string }[];
    const rules = { ...loyaltyTpl.rules, minMinutesBetweenVisits: 0, eligibleServices: services.map((s, i) => ({ serviceId: s.id, points: i + 2 })), reward: { ...loyaltyTpl.rules.reward, name: 'Free session (edited)' } };
    const put = await api('put', '/loyalty/program?locale=en').send(rules);
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body.version.unitLabelPlural).toBe('credits');
    expect((await api('post', '/onboarding/activate-program')).status).toBe(200);

    // 4. Visit → reward → redemption with the category's labels and the reward text.
    const cust = await api('post', '/customers').set('Idempotency-Key', idemKey()).send({ firstName: 'Generic', phone: uniquePhone(), marketingConsent: { granted: false } });
    const customerId = cust.body.customer.id as string;
    const branchId = (await api('get', '/branches')).body.items[0].id as string;
    for (let i = 0; i < 2; i++) {
      const v = await api('post', '/visits?locale=en').set('Idempotency-Key', idemKey()).send({ customerId, branchId, source: 'manual_search', lines: [{ serviceId: services[1]!.id, quantity: 1 }] });
      expect(v.status, JSON.stringify(v.body)).toBe(201);
    }
    const token = (cust.body.cardLinkUrl as string).split('/c/')[1]!;
    const card = await request(t.app).get('/api/v1/public/card?locale=en').set('Origin', new URL(CARD_APP_URL).origin).set('Authorization', `Card ${token}`);
    expect(card.body.rewards.available[0].text).toContain('Free session (edited)');
    const redeemed = await api('post', `/rewards/${card.body.rewards.available[0].id}/redeem`).set('Idempotency-Key', idemKey()).send({ branchId });
    expect(redeemed.body.reward.status).toBe('redeemed');
    expect(await invariants(t, tenantId, customerId)).toEqual([]);

    // A new field added later appears for onboarding without a deployment; retiring hides it.
    const later = await adminCall(p, root, 'post', `/categories/${catId}/attributes`).send({ key: 'level', label: L('Niveau', 'Level'), dataType: 'enum', enumOptions: [{ value: 'beginner', label: L('Débutant', 'Beginner') }] });
    expect(later.status).toBe(201);
    expect((await call(t.app, 'get', `/api/v1/categories/${code}/templates?locale=en`, u)).body.serviceAttributes.map((a: { key: string }) => a.key)).toContain('level');
    const removeOption = await adminCall(p, root, 'patch', `/categories/${catId}/attributes/${later.body.id}`).send({ enumOptions: [{ value: 'expert', label: L('Expert') }] });
    expect(removeOption.body.code).toBe('TEMPLATE_INVALID');
    await adminCall(p, root, 'patch', `/categories/${catId}/attributes/${later.body.id}`).send({ status: 'retired' }).expect(200);
    expect((await call(t.app, 'get', `/api/v1/categories/${code}/templates?locale=en`, u)).body.serviceAttributes.map((a: { key: string }) => a.key)).not.toContain('level');

    // Retire: TOTP re-auth + reason; the category leaves sign-up but existing businesses keep working.
    await p.handle.db.updateTable('sessions').set({ reauthenticated_at: new Date(Date.now() - 3_600_000) }).where('user_id', '=', root.userId).execute();
    expect((await adminCall(p, root, 'patch', `/categories/${catId}`).send({ status: 'retired', reason: 'test cleanup' })).body.code).toBe('REAUTH_REQUIRED');
    await adminCall(p, root, 'post', '/auth/reauthenticate').send({ password: 'correct-horse-battery-42', totp: await freshTotp(root.userId, root.totpSecret) }).expect(204);
    const retired = await adminCall(p, root, 'patch', `/categories/${catId}`).send({ status: 'retired', reason: 'test cleanup' });
    expect(retired.status).toBe(200);
    expect(retired.body.tenants).toBe(1);
    expect((await call(t.app, 'get', '/api/v1/categories', u)).body.items.map((c: { code: string }) => c.code)).not.toContain(code);
    expect((await api('get', '/visits')).status).toBe(200);
  });

  it('only platform:categories can manage categories', async () => {
    expect((await adminCall(p, support, 'get', '/categories')).status).toBe(403);
    expect((await adminCall(p, billing, 'post', '/categories').send({})).status).toBe(403);
  });
});

describe('tenant data access is reason-gated and audited first (§5.9)', () => {
  it('requires X-Access-Reason, masks phones, audits every read and phone reveal', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await addCustomer(t, b);
    await visit(t, b, c);
    const noReason = await adminCall(p, support, 'get', `/tenants/${b.tenantId}/customers`);
    expect(noReason.status).toBe(400);
    const reason = 'Ticket #4211: owner asked about a missing visit';
    const customers = await adminCall(p, support, 'get', `/tenants/${b.tenantId}/customers`).set('X-Access-Reason', reason);
    expect(customers.status).toBe(200);
    expect(customers.body.items[0].phoneMasked).toContain('•');
    expect(JSON.stringify(customers.body)).not.toMatch(/\+216\d{8}/);
    const visits = await adminCall(p, support, 'get', `/tenants/${b.tenantId}/visits`).set('X-Access-Reason', reason);
    expect(visits.body.items).toHaveLength(1);
    const reveal = await adminCall(p, support, 'post', `/tenants/${b.tenantId}/customers/${c}/reveal-phone`).set('X-Access-Reason', reason).send({});
    expect(reveal.body.phone).toMatch(/^\+216/);
    const audit = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('audit_logs').select(['action', 'actor_type', 'reason', 'metadata']).where('tenant_id', '=', b.tenantId).where('actor_type', '=', 'platform').orderBy('created_at').orderBy('id').execute());
    expect(audit.map((a) => a.action)).toEqual(['platform.tenant_data_read', 'platform.tenant_data_read', 'platform.tenant_data_read', 'platform.customer_phone_revealed']);
    expect(audit.every((a) => a.reason === reason)).toBe(true);
    // Billing admins have no tenant-data permission; nobody on the platform can write loyalty tables.
    expect((await adminCall(p, billing, 'get', `/tenants/${b.tenantId}/customers`).set('X-Access-Reason', reason)).status).toBe(403);
    await expect(sql`update visits set points = 99 where tenant_id = ${b.tenantId}`.execute(p.handle.db)).rejects.toThrow(/permission denied/);
  });

  it('A-03 search and A-04 detail (no customer data, anomaly rates, capabilities, status history)', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const name = (await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('tenants').select('slug').where('id', '=', b.tenantId).executeTakeFirstOrThrow())).slug;
    const list = await adminCall(p, support, 'get', `/tenants?q=${name}`);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: b.tenantId, status: 'trial', planCode: 'pro', programStatus: 'active', earningModel: 'per_visit' });
    const detail = await adminCall(p, support, 'get', `/tenants/${b.tenantId}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ status: 'trial', loyalty: { status: 'active' }, subscription: { planCode: 'pro' } });
    expect(detail.body.owners).toHaveLength(1);
    expect(detail.body.statusHistory[0]).toMatchObject({ from: 'pending', to: 'trial' });
    expect(detail.body.capabilities.effective).toEqual(expect.any(Array));
    expect(JSON.stringify(detail.body)).not.toContain('first_name');
  });
});

describe('status changes and capability overrides (A-04)', () => {
  it('suspends and cancels with TOTP re-auth; never sets active; billing admins cannot archive', async () => {
    const b = await trialBusiness(t, 'pro');
    expect((await adminCall(p, root, 'post', `/tenants/${b.tenantId}/status`).send({ status: 'active', reason: 'manual activation' })).body.code).toBe('INVALID_TRANSITION');
    expect((await adminCall(p, billing, 'post', `/tenants/${b.tenantId}/status`).send({ status: 'archived', reason: 'cleanup please' })).body.code).toBe('FORBIDDEN');
    const cancel = await adminCall(p, billing, 'post', `/tenants/${b.tenantId}/status`).send({ status: 'cancelled', reason: 'customer asked by phone' });
    expect(cancel.body.code).toBe('INVALID_TRANSITION'); // trial → cancelled is not a lifecycle transition
    await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('tenants').set({ status: 'past_due', grace_ends_at: new Date() }).where('id', '=', b.tenantId).execute());
    const suspend = await adminCall(p, billing, 'post', `/tenants/${b.tenantId}/status`).send({ status: 'suspended', reason: 'unpaid after reminders' });
    expect(suspend.status, JSON.stringify(suspend.body)).toBe(200);
    expect(suspend.body).toEqual({ from: 'past_due', to: 'suspended' });
  });

  it('overrides a capability with a reason, then removes the override', async () => {
    const b = await trialBusiness(t, 'pro');
    const on = await adminCall(p, root, 'put', `/tenants/${b.tenantId}/capabilities/appointments`).send({ enabled: true, reason: 'pilot of a future module' });
    expect(on.status).toBe(200);
    expect(on.body.effective).toContain('appointments');
    const tenantView = await call(t.app, 'get', `/api/v1/t/${(await adminCall(p, root, 'get', `/tenants/${b.tenantId}`)).body.slug}`, b.u);
    expect(tenantView.body.capabilities).toContain('appointments');
    const off = await adminCall(p, root, 'put', `/tenants/${b.tenantId}/capabilities/appointments`).send({ enabled: null, reason: 'pilot ended' });
    expect(off.body.effective).not.toContain('appointments');
  });

  it('support category change through admin-api: preview hash, reason, platform actor', async () => {
    const b = await trialBusiness(t, 'pro');
    const preview = await adminCall(p, root, 'get', `/tenants/${b.tenantId}/category-change/preview?to=hair_beauty_salon`);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const stale = await adminCall(p, root, 'post', `/tenants/${b.tenantId}/category`).send({ categoryCode: 'hair_beauty_salon', previewHash: '0'.repeat(64), reason: 'wrong category at sign-up' });
    expect(stale.body.code).toBe('CATEGORY_PREVIEW_STALE');
    const ok = await adminCall(p, root, 'post', `/tenants/${b.tenantId}/category`).send({ categoryCode: 'hair_beauty_salon', previewHash: preview.body.previewHash, reason: 'wrong category at sign-up' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const h = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('tenant_category_history').select(['actor_type', 'changed_by_user_id', 'reason']).where('tenant_id', '=', b.tenantId).executeTakeFirstOrThrow());
    expect(h).toEqual({ actor_type: 'platform', changed_by_user_id: root.userId, reason: 'wrong category at sign-up' });
  });
});

describe('two-person purge (§8, A-14)', () => {
  it('needs a second admin, waits 90 days after archiving, deletes operational data and keeps accounting', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await addCustomer(t, b);
    await visit(t, b, c);
    const notArchived = await adminCall(p, root, 'post', '/approvals').send({ action: 'tenant_purge', targetTenantId: b.tenantId, reason: 'business closed long ago' });
    expect(notArchived.body.code).toBe('PURGE_NOT_ALLOWED');

    const ownerDb = new pg.Client({ connectionString: TEST_DB.platform });
    await ownerDb.connect();
    await ownerDb.query(`update tenants set status = 'archived', archived_at = now() - interval '10 days' where id = $1`, [b.tenantId]);
    const req = await adminCall(p, root, 'post', '/approvals').send({ action: 'tenant_purge', targetTenantId: b.tenantId, reason: 'business closed long ago' });
    expect(req.status, JSON.stringify(req.body)).toBe(201);
    expect((await adminCall(p, root, 'post', `/approvals/${req.body.id}/approve`).send({})).body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect((await adminCall(p, support, 'post', `/approvals/${req.body.id}/approve`).send({})).status).toBe(403);
    expect((await adminCall(p, root2, 'post', `/approvals/${req.body.id}/approve`).send({})).status).toBe(200);

    const early = await adminCall(p, root, 'post', `/tenants/${b.tenantId}/purge`).send({ approvalId: req.body.id });
    expect(early.body.code).toBe('PURGE_NOT_ALLOWED');
    await ownerDb.query(`update tenants set archived_at = now() - interval '91 days' where id = $1`, [b.tenantId]);
    const purge = await adminCall(p, root, 'post', `/tenants/${b.tenantId}/purge`).send({ approvalId: req.body.id });
    expect(purge.status, JSON.stringify(purge.body)).toBe(202);
    expect(purge.body.deleted).toMatchObject({ customers: 1, visits: 1 });
    const again = await adminCall(p, root, 'post', `/tenants/${b.tenantId}/purge`).send({ approvalId: req.body.id });
    expect(again.body.code).toBe('APPROVAL_NOT_USABLE');

    const left = await ownerDb.query<{ customers: number; visits: number; ledger: number; services: number; members: number; subs: number; audit: number; purged: boolean }>(
      `select (select count(*)::int from customers where tenant_id = $1) as customers, (select count(*)::int from visits where tenant_id = $1) as visits,
              (select count(*)::int from loyalty_ledger_entries where tenant_id = $1) as ledger, (select count(*)::int from services where tenant_id = $1) as services,
              (select count(*)::int from tenant_memberships where tenant_id = $1) as members, (select count(*)::int from subscriptions where tenant_id = $1) as subs,
              (select count(*)::int from audit_logs where tenant_id = $1) as audit, (select purged_at is not null from tenants where id = $1) as purged`,
      [b.tenantId],
    );
    expect(left.rows[0]).toMatchObject({ customers: 0, visits: 0, ledger: 0, services: 0, members: 0, subs: 1, purged: true });
    expect(left.rows[0]!.audit).toBeGreaterThan(5);
    const executed = await ownerDb.query(`select status, executed_by from platform_approvals where id = $1`, [req.body.id]);
    expect(executed.rows[0]).toEqual({ status: 'executed', executed_by: root.userId });
    await ownerDb.end();
  });

  it('the purge function is not callable by lp_app, and refuses without an approval', async () => {
    const c = new pg.Client({ connectionString: TEST_DB.owner });
    await c.connect();
    const r = await c.query(`select has_function_privilege('lp_app', 'purge_tenant_operational_data(uuid, uuid, uuid)', 'execute') as app,
                                    has_function_privilege('lp_platform', 'purge_tenant_operational_data(uuid, uuid, uuid)', 'execute') as platform`);
    expect(r.rows[0]).toEqual({ app: false, platform: true });
    await c.end();
    const b = await trialBusiness(t, 'starter');
    await expect(sql`select purge_tenant_operational_data(${b.tenantId}::uuid, ${randomUUID()}::uuid, ${root.userId}::uuid)`.execute(p.handle.db)).rejects.toThrow(/approval does not match/);
  });
});

describe('platform users and support actions (A-09, A-10)', () => {
  it('grants roles only to MFA-enrolled accounts without memberships; keeps a super admin', async () => {
    const owner = await trialBusiness(t, 'starter');
    const sep = await adminCall(p, root, 'post', '/users').send({ email: (await withTenantTx(t.handle.db, sys(owner.tenantId), (tx) => tx.selectFrom('v_member_profiles').select('email').where('tenant_id', '=', owner.tenantId).executeTakeFirstOrThrow())).email, roles: ['support'], reason: 'new support hire' });
    expect(sep.body.code).toBe('ACCOUNT_SEPARATION');
    const fresh = await signedInUser(t);
    const noMfa = await adminCall(p, root, 'post', '/users').send({ email: fresh.email, roles: ['support'], reason: 'new support hire' });
    expect(noMfa.body).toMatchObject({ code: 'INVALID_TRANSITION', reason: 'mfa_not_enabled' });
    const list = await adminCall(p, root, 'get', '/users');
    expect(list.body.items.map((u: { email: string }) => u.email)).toContain(support.email);
    const demote = await adminCall(p, root, 'patch', `/users/${support.userId}`).send({ roles: [], reason: 'left the company' });
    expect(demote.body.roles).toEqual([]);
    expect((await adminCall(p, support, 'get', '/tenants')).status).toBe(401); // sessions revoked
    expect((await adminCall(p, billing, 'get', '/users')).status).toBe(403);
  });

  it('unlocks a user and resends an invitation only with the identity checklist', async () => {
    const helper = await platformAdmin(p, 'support');
    const owner = await trialBusiness(t, 'pro');
    const email = (await withTenantTx(t.handle.db, sys(owner.tenantId), (tx) => tx.selectFrom('v_member_profiles').select(['email', 'user_id']).where('tenant_id', '=', owner.tenantId).executeTakeFirstOrThrow()));
    await t.handle.db.updateTable('users').set({ status: 'locked', locked_until: new Date(Date.now() + 3_600_000), failed_login_count: 10 }).where('id', '=', email.user_id).execute();
    const lookup = await adminCall(p, helper, 'get', `/support/users?email=${encodeURIComponent(email.email)}`);
    expect(lookup.body.users[0]).toMatchObject({ status: 'locked', memberships: [expect.objectContaining({ role: 'owner' })] });
    const unchecked = await adminCall(p, helper, 'post', '/support/unlock-user').send({ userId: email.user_id, reason: 'verified by phone', checklist: { identityVerified: true, requestFromAccountHolder: false } });
    expect(unchecked.body.code).toBe('CHECKLIST_INCOMPLETE');
    const unlocked = await adminCall(p, helper, 'post', '/support/unlock-user').send({ userId: email.user_id, reason: 'verified by phone', checklist: { identityVerified: true, requestFromAccountHolder: true } });
    expect(unlocked.status).toBe(200);
    const u = await t.handle.db.selectFrom('users').select(['status', 'failed_login_count']).where('id', '=', email.user_id).executeTakeFirstOrThrow();
    expect(u).toEqual({ status: 'active', failed_login_count: 0 });

    const inv = await call(t.app, 'post', `/api/v1/t/${owner.slug}/invitations`, owner.u).send({ email: `inv-${randomUUID().slice(0, 6)}@example.com`, role: 'staff' });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const resend = await adminCall(p, helper, 'post', '/support/resend-invitation').send({ invitationId: inv.body.invitation.id, reason: 'owner says email was lost', checklist: { identityVerified: true, requestFromAccountHolder: true } });
    expect(resend.status, JSON.stringify(resend.body)).toBe(200);
    expect(p.email.sent.at(-1)).toMatchObject({ template: 'invitation' });
  });
});

describe('audit, config, operations, overview and loyalty monitor (A-02, A-11–A-13, A-16)', () => {
  it('scopes the platform audit by role', async () => {
    const all = await adminCall(p, root, 'get', '/audit?limit=100');
    expect(all.body.scoped).toBe(false);
    const forBilling = await adminCall(p, billing, 'get', '/audit?limit=100');
    expect(forBilling.body.scoped).toBe(true);
    expect(forBilling.body.items.every((a: { action: string }) => /^(billing|subscription|plan)\.|status_changed$/.test(a.action))).toBe(true);
    const forSupport = await platformAdmin(p, 'support');
    const s = await adminCall(p, forSupport, 'get', '/audit?limit=100');
    expect(s.body.items.some((a: { action: string }) => a.action.startsWith('billing.'))).toBe(false);
  });

  it('validates config per key and audits changes', async () => {
    const bad = await adminCall(p, root, 'put', '/config/billing.grace_days').send({ value: -1, reason: 'testing validation' });
    expect(bad.body.code).toBe('SETTING_INVALID');
    const unknown = await adminCall(p, root, 'put', '/config/not.a.key').send({ value: 1, reason: 'testing validation' });
    expect(unknown.body.code).toBe('SETTING_INVALID');
    const banner = await adminCall(p, root, 'put', '/config/platform.maintenance_banner').send({ value: { fr: 'Maintenance ce soir', en: 'Maintenance tonight' }, reason: 'planned maintenance' });
    expect(banner.status, JSON.stringify(banner.body)).toBe(200);
    await adminCall(p, root, 'put', '/config/platform.maintenance_banner').send({ value: null, reason: 'maintenance done' }).expect(200);
    const cfg = await adminCall(p, root, 'get', '/config');
    expect(cfg.body.items.find((i: { key: string }) => i.key === 'billing.tax_rules').value[0].confirmed).toBe(false);
    expect((await adminCall(p, billing, 'get', '/config')).status).toBe(403);
  });

  it('snapshots platform metrics; hides revenue from support; lists wallet health and dead letters', async () => {
    const { rows } = await sql<{ n: number }>`select snapshot_platform_metrics(current_date) as n`.execute(t.handle.db);
    expect(rows[0]!.n).toBeGreaterThan(0);
    const metrics = await p.handle.db.selectFrom('platform_daily_metrics').select(['metric', 'dims_key']).where('metric_date', '=', sql<string>`current_date`).execute();
    expect(metrics.some((m) => m.metric === 'tenants' && m.dims_key.startsWith('category='))).toBe(true);
    const rootView = await adminCall(p, root, 'get', '/overview?period=30');
    expect(rootView.body.revenue).toMatchObject({ currency: 'TND', mrrTrend: expect.any(Array) });
    // Trend days are calendar dates (YYYY-MM-DD) the console can read, ending with today's snapshot.
    const { rows: today } = await sql<{ d: string }>`select to_char(current_date, 'YYYY-MM-DD') as d`.execute(t.handle.db);
    for (const pt of rootView.body.revenue.mrrTrend) expect(pt.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(rootView.body.revenue.mrrTrend.at(-1).date).toBe(today[0]!.d);
    expect(rootView.body.tenantsByCategory.length).toBeGreaterThan(0);
    const viewer = await platformAdmin(p, 'support');
    const supportView = await adminCall(p, viewer, 'get', '/overview');
    expect(supportView.status).toBe(200);
    expect(supportView.body.revenue).toBeNull();
    const wallet = await adminCall(p, root, 'get', '/wallet-health');
    expect(wallet.body.providers.map((x: { provider: string }) => x.provider)).toEqual(['apple', 'google']);
    expect((await adminCall(p, root, 'get', '/jobs/dead-letter')).status).toBe(200);
    expect((await adminCall(p, billing, 'get', '/wallet-health')).status).toBe(403);
  });

  it('flags loyalty anomalies (cooldown overrides) and lists businesses without an active program', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ minMinutesBetweenVisits: 600 }) });
    const c = await addCustomer(t, b);
    expect((await visit(t, b, c)).status).toBe(201);
    for (let i = 0; i < 21; i++) {
      const v = await visit(t, b, c, { cooldownOverride: { reason: 'customer came back for a second wash' } });
      expect(v.status, JSON.stringify(v.body)).toBe(201);
    }
    const idle = await trialBusiness(t, 'pro');
    const analyst = await platformAdmin(p, 'support');
    const m = await adminCall(p, analyst, 'get', '/loyalty-monitor');
    expect(m.status).toBe(200);
    const mine = m.body.anomalies.find((a: { tenantId: string }) => a.tenantId === b.tenantId);
    expect(mine.flags).toContain('high_cooldown_override_rate');
    expect(m.body.withoutActiveProgram.map((x: { id: string }) => x.id)).toContain(idle.tenantId);
    expect(m.body.distribution.some((d: { earningModel: string }) => d.earningModel === 'per_visit')).toBe(true);
    const detail = await adminCall(p, analyst, 'get', `/tenants/${b.tenantId}`);
    expect(detail.body.loyalty.rates.flags).toContain('high_cooldown_override_rate');
  });
});
