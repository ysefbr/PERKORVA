import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { uuidv7 } from '../../src/core/ids.js';
import { TEST_DB } from './env.js';
import {
  call,
  createBusiness,
  loginStaff,
  reauth,
  signedInUser,
  STRONG_PASSWORD,
  tenantApp,
  tokenFromLink,
  trialBusiness,
  uniqueEmail,
  type TestApp,
} from './helpers.js';

/** Phase 4: services, attributes, roster, members and invitations (plan §13.8–§13.10, §19.4). */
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

const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

async function addMember(tenantId: string, role: 'manager' | 'staff') {
  const u = await signedInUser(t);
  const membershipId = uuidv7();
  await withTenantTx(t.handle.db, sys(tenantId), (tx) =>
    tx.insertInto('tenant_memberships').values({ id: membershipId, tenant_id: tenantId, user_id: u.userId, role }).execute(),
  );
  return { ...u, membershipId };
}

/** A fresh login counts as recent authentication (ADR 0004); age it to test REAUTH_REQUIRED. */
const ageReauth = (userId: string) =>
  owner.query(`update sessions set reauthenticated_at = now() - interval '11 minutes' where user_id = $1`, [userId]);

async function setOverride(tenantId: string, overrides: Record<string, unknown>) {
  await withTenantTx(t.handle.db, sys(tenantId), (tx) =>
    tx.updateTable('subscriptions').set({ entitlement_overrides: JSON.stringify(overrides) as never }).where('tenant_id', '=', tenantId).execute(),
  );
}

describe('services (B-14)', () => {
  it('an owner-only business without roster or durations works', async () => {
    const a = await trialBusiness(t, 'starter');
    const created = await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Coupe', priceType: 'fixed', priceMinor: 15000 });
    expect(created.status).toBe(201);
    expect(created.body.service).toMatchObject({ name: 'Coupe', priceMinor: 15000, currency: 'TND', durationMinutes: null, staffMemberIds: [], detailsIncomplete: false });
    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/services`, a.u);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.attributeDefinitions).toEqual([]);
  });

  it('enforces price rules, unique names and services_limit', async () => {
    const a = await trialBusiness(t, 'starter');
    const svc = (body: object) => call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send(body);
    expect((await svc({ name: 'A', priceType: 'fixed' })).body).toMatchObject({ code: 'SERVICE_INVALID', reason: 'price_required' });
    expect((await svc({ name: 'A', priceType: 'free', priceMinor: 100 })).body).toMatchObject({ code: 'SERVICE_INVALID', reason: 'price_not_allowed' });
    expect((await svc({ name: 'Devis', priceType: 'variable' })).status).toBe(201);
    expect((await svc({ name: 'Devis', priceType: 'free' })).body.code).toBe('NAME_TAKEN');
    await setOverride(a.tenantId, { services_limit: 2 });
    expect((await svc({ name: 'B', priceType: 'from', priceMinor: 40000 })).status).toBe(201);
    expect((await svc({ name: 'C', priceType: 'free' })).body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', key: 'services_limit', limit: 2, current: 2 });
    // Archived services do not count; re-activating does.
    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/services`, a.u);
    const b = list.body.items.find((s: { name: string }) => s.name === 'B');
    await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${b.id}`, a.u).send({ status: 'archived' }).expect(200);
    expect((await svc({ name: 'C', priceType: 'free' })).status).toBe(201);
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${b.id}`, a.u).send({ status: 'active' })).body.code).toBe('PLAN_LIMIT_REACHED');
    // Switching to a priced type keeps nothing implicit: the price must be given.
    const c = (await call(t.app, 'get', `/api/v1/t/${a.slug}/services?status=active`, a.u)).body.items.find((s: { name: string }) => s.name === 'C');
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${c.id}`, a.u).send({ priceType: 'fixed' })).body.reason).toBe('price_required');
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${randomUUID()}`, a.u).send({ name: 'X' })).body.code).toBe('SERVICE_NOT_FOUND');
  });

  it('the car-wash attribute renders and validates; other categories show none', async () => {
    const wash = await trialBusiness(t, 'pro', { categoryCode: 'car_wash_detailing' });
    const list = await call(t.app, 'get', `/api/v1/t/${wash.slug}/services?locale=en`, wash.u);
    expect(list.body.attributeDefinitions).toEqual([
      expect.objectContaining({ key: 'vehicle_class', dataType: 'enum', label: 'Vehicle class', isRequired: false }),
    ]);
    const svc = (body: object) => call(t.app, 'post', `/api/v1/t/${wash.slug}/services`, wash.u).send(body);
    expect((await svc({ name: 'Full wash — SUV', priceType: 'fixed', priceMinor: 30000, attributes: { vehicle_class: 'truck' } })).body).toMatchObject({
      code: 'ATTRIBUTE_INVALID',
      key: 'vehicle_class',
      reason: 'enum',
    });
    const ok = await svc({ name: 'Full wash — SUV', priceType: 'fixed', priceMinor: 30000, attributes: { vehicle_class: 'suv' } });
    expect(ok.body.service.attributes).toEqual({ vehicle_class: 'suv' });
    expect((await svc({ name: 'Wash', priceType: 'free', attributes: { colour: 'red' } })).body).toMatchObject({ code: 'ATTRIBUTE_INVALID', key: 'colour', reason: 'unknown' });

    const barber = await trialBusiness(t, 'starter');
    expect((await call(t.app, 'get', `/api/v1/t/${barber.slug}/services`, barber.u)).body.attributeDefinitions).toEqual([]);
    const res = await call(t.app, 'post', `/api/v1/t/${barber.slug}/services`, barber.u).send({ name: 'Coupe', priceType: 'free', attributes: { vehicle_class: 'suv' } });
    expect(res.body).toMatchObject({ code: 'ATTRIBUTE_INVALID', key: 'vehicle_class', reason: 'unknown' });
  });

  it('onboarding creates services from templates and custom entries before the plan step', async () => {
    const u = await signedInUser(t);
    const { slug } = await createBusiness(t, u, { categoryCode: 'car_wash_detailing' });
    const tpl = await call(t.app, 'get', '/api/v1/categories/car_wash_detailing/templates', u);
    const [first, second] = tpl.body.services;
    // Refusals first: a refused submit creates nothing, so the step can still run once afterwards.
    const foreign = await call(t.app, 'get', '/api/v1/categories/barbershop/templates', u);
    const wrong = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/services`, u).send({ fromTemplates: [{ templateId: foreign.body.services[0].id }] });
    expect(wrong.body).toMatchObject({ code: 'SERVICE_INVALID', reason: 'template' });
    // The pending allowance is the smallest services_limit of the public plans (starter = 30).
    const many = Array.from({ length: 31 }, (_, i) => ({ name: `S${i}`, priceType: 'free' }));
    const capped = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/services`, u).send({ custom: many });
    expect(capped.body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', key: 'services_limit', limit: 30, current: 0 });
    const dup = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/services`, u).send({ custom: [{ name: 'Mon lavage', priceType: 'free' }, { name: 'Mon lavage', priceType: 'free' }] });
    expect(dup.body.code).toBe('NAME_TAKEN');

    const res = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/services`, u).send({
      fromTemplates: [{ templateId: first.id }, { templateId: second.id, name: 'Mon lavage', attributes: { vehicle_class: 'compact' } }],
      custom: [{ name: 'Lustrage maison', priceType: 'variable' }],
    });
    expect(res.status).toBe(201);
    expect(res.body.services).toHaveLength(3);
    expect(res.body.services[0].sourceTemplateId).toBe(first.id);
    expect(res.body.services[1]).toMatchObject({ name: 'Mon lavage', attributes: { vehicle_class: 'compact' } });
    const checklist = await call(t.app, 'get', `/api/v1/t/${slug}/onboarding`, u);
    expect(checklist.body.checklist.find((c: { key: string }) => c.key === 'services').done).toBe(true);
    expect(checklist.body.step).toBe('plan');

    // The step runs once: a second submit would duplicate the services.
    const again = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/services`, u).send({ custom: [{ name: 'Autre', priceType: 'free' }] });
    expect(again.body).toMatchObject({ code: 'INVALID_TRANSITION', reason: 'services_exist' });
    // Regular service creation is not available while pending.
    expect((await call(t.app, 'post', `/api/v1/t/${slug}/services`, u).send({ name: 'X', priceType: 'free' })).body.code).toBe('TENANT_STATUS_BLOCKED');
  });

  it('assigns roster members to services; unknown ones are rejected', async () => {
    const a = await trialBusiness(t, 'pro');
    const sm = await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, a.u).send({ displayName: 'Sami', title: 'Coiffeur' });
    expect(sm.status).toBe(201);
    const svc = await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Barbe', priceType: 'fixed', priceMinor: 8000, staffMemberIds: [sm.body.staffMember.id] });
    expect(svc.body.service.staffMemberIds).toEqual([sm.body.staffMember.id]);
    const roster = await call(t.app, 'get', `/api/v1/t/${a.slug}/staff-members`, a.u);
    expect(roster.body.items[0].serviceIds).toEqual([svc.body.service.id]);
    const bad = await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Soin', priceType: 'free', staffMemberIds: [randomUUID()] });
    expect(bad.body.code).toBe('STAFF_MEMBER_INVALID');
  });

  it('staff can read the catalog but not change it', async () => {
    const a = await trialBusiness(t, 'pro');
    const staff = await addMember(a.tenantId, 'staff');
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}/services`, staff)).status).toBe(200);
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}/staff-members`, staff)).status).toBe(200);
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, staff).send({ name: 'X', priceType: 'free' })).body.code).toBe('FORBIDDEN');
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, staff).send({ displayName: 'X' })).body.code).toBe('FORBIDDEN');
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}/members`, staff)).body.code).toBe('FORBIDDEN');
  });
});

describe('invitations and members (B-15)', () => {
  async function invite(a: { slug: string; u: { cookie: string; csrf: string } }, body: Record<string, unknown>) {
    const res = await call(t.app, 'post', `/api/v1/t/${a.slug}/invitations`, a.u).send(body);
    const link = res.status === 201 ? t.email.lastTo(body.email as string)?.link : undefined;
    return { res, token: link ? tokenFromLink(link) : undefined };
  }

  it('a new person accepts: account created, staff membership, roster entry, branch scope', async () => {
    const a = await trialBusiness(t, 'pro');
    const branches = await call(t.app, 'get', `/api/v1/t/${a.slug}/branches`, a.u);
    const email = uniqueEmail();
    const { res, token } = await invite(a, { email, role: 'staff', branchIds: [branches.body.items[0].id] });
    expect(res.status).toBe(201);
    expect(t.email.lastTo(email)).toMatchObject({ template: 'invitation', params: { tenantName: 'Salon Test' } });
    expect(t.email.lastTo(email)!.link).toContain('/accept-invitation#token=');

    const inspect = await call(t.app, 'post', '/api/v1/invitations/inspect').send({ token, locale: 'en' });
    expect(inspect.body).toMatchObject({ tenantName: 'Salon Test', role: 'staff', email, accountExists: false, category: { iconKey: 'scissors' } });

    const missing = await call(t.app, 'post', '/api/v1/invitations/accept').send({ token });
    expect(missing.body.code).toBe('VALIDATION_FAILED');
    const accepted = await call(t.app, 'post', '/api/v1/invitations/accept').send({ token, fullName: 'Nour A.', password: STRONG_PASSWORD });
    expect(accepted.body).toEqual({ tenantSlug: a.slug });

    const login = await loginStaff(t, email);
    expect(login.res.status).toBe(200);
    expect(login.res.body.memberships).toEqual([expect.objectContaining({ slug: a.slug, role: 'staff' })]);
    const members = await call(t.app, 'get', `/api/v1/t/${a.slug}/members`, a.u);
    const nour = members.body.items.find((m: { email: string }) => m.email === email);
    expect(nour).toMatchObject({ role: 'staff', displayName: 'Nour A.', branchIds: [branches.body.items[0].id] });
    expect(nour.staffMemberId).toBeTruthy();
    expect((await call(t.app, 'post', '/api/v1/invitations/accept').send({ token, fullName: 'X', password: STRONG_PASSWORD })).body.code).toBe('INVITATION_INVALID');
  });

  it('existing accounts must sign in with the invited email; platform staff cannot join', async () => {
    const a = await trialBusiness(t, 'pro');
    const invitee = await signedInUser(t);
    const { token } = await invite(a, { email: invitee.email, role: 'manager' });
    expect((await call(t.app, 'post', '/api/v1/invitations/accept').send({ token })).body).toMatchObject({ code: 'UNAUTHENTICATED', reason: 'sign_in_required' });
    const other = await signedInUser(t);
    expect((await call(t.app, 'post', '/api/v1/invitations/accept', other).send({ token })).body.code).toBe('EMAIL_MISMATCH');
    expect((await call(t.app, 'post', '/api/v1/invitations/accept', { cookie: invitee.cookie }).send({ token })).body.code).toBe('CSRF_REJECTED');
    expect((await call(t.app, 'post', '/api/v1/invitations/accept', invitee).send({ token })).status).toBe(200);
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}`, invitee)).body.membership.role).toBe('manager');

    const staffer = await signedInUser(t);
    await owner.query(`insert into platform_role_assignments (id, user_id, role) values ($1, $2, 'support')`, [uuidv7(), staffer.userId]);
    const second = await invite(a, { email: staffer.email, role: 'staff' });
    expect((await call(t.app, 'post', '/api/v1/invitations/accept', staffer).send({ token: second.token })).body.reason).toBe('account_separation');
  });

  it('enforces seats_limit, ALREADY_MEMBER, manager scope and revocation', async () => {
    const a = await trialBusiness(t, 'starter'); // seats_limit 2
    const manager = await addMember(a.tenantId, 'manager');
    expect((await invite(a, { email: uniqueEmail(), role: 'staff' })).res.body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', key: 'seats_limit', limit: 2 });
    await setOverride(a.tenantId, { seats_limit: 4 });
    expect((await invite(a, { email: manager.email, role: 'staff' })).res.body.code).toBe('ALREADY_MEMBER');
    expect((await invite({ slug: a.slug, u: manager }, { email: uniqueEmail(), role: 'manager' })).res.body).toMatchObject({ code: 'FORBIDDEN', reason: 'manager_scope' });
    await ageReauth(a.u.userId);
    expect((await invite(a, { email: uniqueEmail(), role: 'owner' })).res.body.code).toBe('REAUTH_REQUIRED');

    const email = uniqueEmail();
    const first = await invite({ slug: a.slug, u: manager }, { email, role: 'staff' });
    expect(first.res.status).toBe(201);
    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/invitations`, a.u);
    expect(list.body.items.map((i: { email: string }) => i.email)).toContain(email);
    await call(t.app, 'post', `/api/v1/t/${a.slug}/invitations/${first.res.body.invitation.id}/revoke`, a.u).expect(200);
    expect((await call(t.app, 'post', '/api/v1/invitations/accept').send({ token: first.token, fullName: 'X', password: STRONG_PASSWORD })).body.code).toBe('INVITATION_INVALID');

    // Accept re-checks the limit: two invitations, one free seat.
    await setOverride(a.tenantId, { seats_limit: 3 });
    const x = await invite(a, { email: uniqueEmail(), role: 'staff' });
    const y = await invite(a, { email: uniqueEmail(), role: 'staff' });
    expect((await call(t.app, 'post', '/api/v1/invitations/accept').send({ token: x.token, fullName: 'X', password: STRONG_PASSWORD })).status).toBe(200);
    expect((await call(t.app, 'post', '/api/v1/invitations/accept').send({ token: y.token, fullName: 'Y', password: STRONG_PASSWORD })).body.code).toBe('PLAN_LIMIT_REACHED');
  });

  it('role changes: staff:roles, re-auth for owner changes, LAST_OWNER, manager scope', async () => {
    const a = await trialBusiness(t, 'pro');
    const manager = await addMember(a.tenantId, 'manager');
    const staff = await addMember(a.tenantId, 'staff');
    const ownerMembership = (await call(t.app, 'get', `/api/v1/t/${a.slug}`, a.u)).body.membership.id;
    const patch = (s: { cookie: string; csrf: string }, id: string, body: object) => call(t.app, 'patch', `/api/v1/t/${a.slug}/members/${id}`, s).send(body);

    expect((await patch(manager, staff.membershipId, { role: 'manager' })).body.code).toBe('FORBIDDEN');
    expect((await patch(manager, staff.membershipId, { status: 'suspended' })).status).toBe(200);
    expect((await patch(manager, ownerMembership, { status: 'suspended' })).body.reason).toBe('manager_scope');
    await ageReauth(a.u.userId);
    expect((await patch(a.u, staff.membershipId, { role: 'owner' })).body.code).toBe('REAUTH_REQUIRED');
    expect((await patch(a.u, manager.membershipId, { extraPermissions: ['loyalty:manage'] })).body.code).toBe('REAUTH_REQUIRED');
    expect((await patch(a.u, staff.membershipId, { extraPermissions: ['loyalty:manage'] })).body.code).toBe('VALIDATION_FAILED');

    await reauth(t, a.u);
    expect((await patch(a.u, manager.membershipId, { extraPermissions: ['loyalty:manage'] })).status).toBe(200);
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}`, manager)).body.membership.permissions).toContain('loyalty:manage');
    expect((await patch(a.u, ownerMembership, { role: 'manager' })).body.code).toBe('LAST_OWNER');
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/members/${ownerMembership}/remove`, a.u)).body.code).toBe('LAST_OWNER');
    expect((await patch(a.u, manager.membershipId, { role: 'staff' })).status).toBe(200);
    const after = await call(t.app, 'get', `/api/v1/t/${a.slug}/members`, a.u);
    expect(after.body.items.find((m: { id: string }) => m.id === manager.membershipId)).toMatchObject({ role: 'staff', extraPermissions: [] });
  });

  it('a removed member loses access and can be re-invited onto the same membership', async () => {
    const a = await trialBusiness(t, 'pro');
    const staff = await addMember(a.tenantId, 'staff');
    await call(t.app, 'post', `/api/v1/t/${a.slug}/members/${staff.membershipId}/remove`, a.u).expect(204);
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}`, staff)).body.code).toBe('TENANT_NOT_FOUND');
    const { token } = await invite(a, { email: staff.email, role: 'staff' });
    expect((await call(t.app, 'post', '/api/v1/invitations/accept', staff).send({ token })).status).toBe(200);
    const view = await call(t.app, 'get', `/api/v1/t/${a.slug}`, staff);
    expect(view.body.membership.id).toBe(staff.membershipId);
  });

  it('roster: link to a membership once; unknown membership 404', async () => {
    const a = await trialBusiness(t, 'pro');
    const staff = await addMember(a.tenantId, 'staff');
    const linked = await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, a.u).send({ displayName: 'Lina', membershipId: staff.membershipId });
    expect(linked.status).toBe(201);
    const again = await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, a.u).send({ displayName: 'Lina 2', membershipId: staff.membershipId });
    expect(again.body.code).toBe('MEMBERSHIP_ALREADY_LINKED');
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, a.u).send({ displayName: 'Z', membershipId: randomUUID() })).body.code).toBe('MEMBER_NOT_FOUND');
    const off = await call(t.app, 'patch', `/api/v1/t/${a.slug}/staff-members/${linked.body.staffMember.id}`, a.u).send({ status: 'inactive', membershipId: null });
    expect(off.body.staffMember).toMatchObject({ status: 'inactive', membershipId: null });
  });

  it('composite FKs stop cross-tenant references (§26.13 tenant isolation)', async () => {
    const a = await trialBusiness(t, 'pro');
    const b = await trialBusiness(t, 'pro');
    const svcB = await call(t.app, 'post', `/api/v1/t/${b.slug}/services`, b.u).send({ name: 'B', priceType: 'free' });
    const smA = await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, a.u).send({ displayName: 'A' });
    await expect(
      withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
        tx.insertInto('service_staff').values({ tenant_id: a.tenantId, service_id: svcB.body.service.id, staff_member_id: smA.body.staffMember.id }).execute(),
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });
});
