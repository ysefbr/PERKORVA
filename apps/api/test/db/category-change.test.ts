import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { uuidv7 } from '../../src/core/ids.js';
import { registerCapabilityDataCheck } from '../../src/modules/category-change/index.js';
import { TEST_DB } from './env.js';
import { call, idemKey, signedInUser, tenantApp, trialBusiness, type TestApp } from './helpers.js';

/** §26.16 category-change tests (plan §14.6, DEC-26). */
let t: TestApp;
let owner: pg.Client;
let requiredCategory: string;

beforeAll(async () => {
  t = tenantApp();
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
  // A data-only category with a REQUIRED attribute (no code knows about it).
  requiredCategory = `req_${randomUUID().slice(0, 6)}`;
  const { rows } = await owner.query<{ id: string }>(
    `insert into business_categories (code, name, icon_key, default_unit_label_singular, default_unit_label_plural, capabilities, sort_order)
     values ($1, '{"fr":"Location","en":"Rental"}', 'store', '{"fr":"location"}', '{"fr":"locations"}', '{service_attributes}', 60) returning id`,
    [requiredCategory],
  );
  await owner.query(
    `insert into service_attribute_definitions (category_id, key, label, data_type, enum_options, is_required, sort_order) values
       ($1, 'size', '{"fr":"Taille","en":"Size"}', 'enum', '[{"value":"s","label":{"fr":"S"}},{"value":"l","label":{"fr":"L"}}]', true, 1),
       ($1, 'seats', '{"fr":"Places","en":"Seats"}', 'integer', null, false, 2)`,
    [rows[0]!.id],
  );
});
afterAll(async () => {
  await owner.end();
  await t.handle.close();
});

const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
type Session = { cookie: string; csrf: string };

const preview = (slug: string, s: Session, to: string) => call(t.app, 'get', `/api/v1/t/${slug}/category-change/preview?to=${to}&locale=en`, s);
const confirm = (slug: string, s: Session, body: object, key = idemKey()) =>
  call(t.app, 'post', `/api/v1/t/${slug}/category`, s).set('Idempotency-Key', key).send(body);

async function change(slug: string, s: Session, to: string) {
  const p = await preview(slug, s, to);
  expect(p.status).toBe(200);
  const res = await confirm(slug, s, { categoryCode: to, previewHash: p.body.previewHash });
  expect(res.status).toBe(200);
  return { preview: p.body, result: res.body };
}

/** Row fingerprints of the data a category change must not touch. */
async function fingerprint(tenantId: string) {
  return withTenantTx(t.handle.db, sys(tenantId), async (tx) => {
    const out: Record<string, string | null> = {};
    for (const table of ['services', 'service_attribute_values', 'staff_members', 'service_staff', 'branches'] as const) {
      const { rows } = await sql<{ h: string | null }>`select md5(string_agg(r::text, '|' order by r::text)) as h from ${sql.table(table)} r`.execute(tx);
      out[table] = rows[0]!.h;
    }
    return out;
  });
}

async function washWithServices() {
  const a = await trialBusiness(t, 'pro', { categoryCode: 'car_wash_detailing' });
  const suv = await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Full wash — SUV', priceType: 'fixed', priceMinor: 30000, attributes: { vehicle_class: 'suv' } });
  await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Interior', priceType: 'from', priceMinor: 20000 }).expect(201);
  await call(t.app, 'post', `/api/v1/t/${a.slug}/staff-members`, a.u).send({ displayName: 'Sami', serviceIds: [suv.body.service.id] }).expect(201);
  return { ...a, suvId: suv.body.service.id as string };
}

describe('category change (§14.6)', () => {
  it('previews accurately, changes non-destructively, hides then restores attribute values', async () => {
    const a = await washWithServices();
    const p = await preview(a.slug, a.u, 'barbershop');
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({
      from: { code: 'car_wash_detailing' },
      to: { code: 'barbershop' },
      services: { count: 2, unchanged: true },
      attributesHidden: [{ key: 'vehicle_class', label: 'Vehicle class', serviceCount: 1 }],
      attributesMissing: [],
      capabilities: { gained: [], lost: ['service_attributes'], blocking: [] },
      loyalty: { unchanged: true },
      cardPreview: { before: { category: { code: 'car_wash_detailing' } }, after: { category: { code: 'barbershop' } } },
    });
    expect(p.body.previewHash).toMatch(/^[0-9a-f]{64}$/);

    const before = await fingerprint(a.tenantId);
    const res = await confirm(a.slug, a.u, { categoryCode: 'barbershop', previewHash: p.body.previewHash, reason: 'We moved to haircuts' });
    expect(res.status).toBe(200);
    expect(res.body.category.code).toBe('barbershop');
    expect(await fingerprint(a.tenantId)).toEqual(before);

    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/services?locale=en`, a.u);
    const suv = list.body.items.find((s: { id: string }) => s.id === a.suvId);
    expect(suv.attributes).toEqual({});
    expect(suv.previousCategoryAttributes).toEqual([expect.objectContaining({ key: 'vehicle_class', label: 'Vehicle class', value: 'suv' })]);
    expect(list.body.attributeDefinitions).toEqual([]);
    const edit = await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${a.suvId}`, a.u).send({ attributes: { vehicle_class: 'van' } });
    expect(edit.body).toMatchObject({ code: 'ATTRIBUTE_INVALID', reason: 'unknown' });

    const history = await call(t.app, 'get', `/api/v1/t/${a.slug}/category-change/history?locale=en`, a.u);
    expect(history.body.items).toEqual([expect.objectContaining({ reason: 'We moved to haircuts', actorType: 'user' })]);
    const audit = await withTenantTx(t.handle.db, sys(a.tenantId), async (tx) => ({
      audit: await tx.selectFrom('audit_logs').select(['action', 'metadata']).where('action', '=', 'tenant.category_changed').execute(),
      history: await tx.selectFrom('tenant_category_history').select(['preview_hash', 'impact']).execute(),
    }));
    expect(audit.audit[0]!.metadata).toMatchObject({ from: 'car_wash_detailing', to: 'barbershop' });
    expect(audit.history[0]!.preview_hash.toString('hex')).toBe(p.body.previewHash);
    expect(audit.history[0]!.impact).toMatchObject({ from: 'car_wash_detailing', to: 'barbershop', services: 2 });

    // Reversal: the hidden value becomes active again.
    const back = await preview(a.slug, a.u, 'car_wash_detailing');
    expect(back.body.attributesRestored).toEqual([expect.objectContaining({ key: 'vehicle_class', serviceCount: 1 })]);
    await change(a.slug, a.u, 'car_wash_detailing');
    const restored = await call(t.app, 'get', `/api/v1/t/${a.slug}/services`, a.u);
    expect(restored.body.items.find((s: { id: string }) => s.id === a.suvId).attributes).toEqual({ vehicle_class: 'suv' });
    expect(await fingerprint(a.tenantId)).toEqual(before);
  });

  it('flags services missing new required attributes; the next edit requires them', async () => {
    const a = await trialBusiness(t, 'pro');
    const svc = await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Coupe', priceType: 'fixed', priceMinor: 15000 });
    const p = await preview(a.slug, a.u, requiredCategory);
    expect(p.body.attributesMissing).toEqual([
      expect.objectContaining({ key: 'size', required: true, serviceCount: 1 }),
      expect.objectContaining({ key: 'seats', required: false, serviceCount: 1 }),
    ]);
    expect(p.body.capabilities.gained).toEqual(['service_attributes']);
    await confirm(a.slug, a.u, { categoryCode: requiredCategory, previewHash: p.body.previewHash }).expect(200);

    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/services`, a.u);
    expect(list.body.items[0]).toMatchObject({ detailsIncomplete: true, missingAttributes: ['size'] });
    const rename = await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${svc.body.service.id}`, a.u).send({ name: 'Coupe homme' });
    expect(rename.body).toMatchObject({ code: 'ATTRIBUTE_INVALID', key: 'size', reason: 'required' });
    const seatsBad = await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${svc.body.service.id}`, a.u).send({ attributes: { size: 's', seats: 2.5 } });
    expect(seatsBad.body).toMatchObject({ code: 'ATTRIBUTE_INVALID', key: 'seats', reason: 'integer' });
    const fixed = await call(t.app, 'patch', `/api/v1/t/${a.slug}/services/${svc.body.service.id}`, a.u).send({ name: 'Coupe homme', attributes: { size: 'l', seats: 2 } });
    expect(fixed.body.service).toMatchObject({ detailsIncomplete: false, attributes: { size: 'l', seats: 2 } });
  });

  it('rejects a stale preview without changing anything', async () => {
    const a = await washWithServices();
    const p = await preview(a.slug, a.u, 'barbershop');
    await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: 'Wax', priceType: 'free', attributes: { vehicle_class: 'van' } }).expect(201);
    const res = await confirm(a.slug, a.u, { categoryCode: 'barbershop', previewHash: p.body.previewHash });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CATEGORY_PREVIEW_STALE');
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}`, a.u)).body.category.code).toBe('car_wash_detailing');
  });

  it('blocks losing a capability whose extension module holds data', async () => {
    const a = await washWithServices();
    const unregister = registerCapabilityDataCheck('service_attributes', async () => true);
    try {
      const p = await preview(a.slug, a.u, 'barbershop');
      expect(p.body.capabilities.blocking).toEqual(['service_attributes']);
      const res = await confirm(a.slug, a.u, { categoryCode: 'barbershop', previewHash: p.body.previewHash });
      expect(res.body).toMatchObject({ code: 'CATEGORY_CHANGE_BLOCKED', capability: 'service_attributes' });
    } finally {
      unregister();
    }
  });

  it('replays an idempotent confirm and refuses a reused key with another body', async () => {
    const a = await trialBusiness(t, 'pro');
    const p = await preview(a.slug, a.u, 'nail_studio');
    const key = idemKey();
    const first = await confirm(a.slug, a.u, { categoryCode: 'nail_studio', previewHash: p.body.previewHash }, key);
    const replay = await confirm(a.slug, a.u, { categoryCode: 'nail_studio', previewHash: p.body.previewHash }, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    const reused = await confirm(a.slug, a.u, { categoryCode: 'spa_wellness', previewHash: p.body.previewHash }, key);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const rows = await withTenantTx(t.handle.db, sys(a.tenantId), (tx) => tx.selectFrom('tenant_category_history').select('id').execute());
    expect(rows).toHaveLength(1);
  });

  it('permissions, re-auth, Idempotency-Key, unavailable and unchanged categories', async () => {
    const a = await trialBusiness(t, 'pro');
    const manager = await signedInUser(t);
    await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.insertInto('tenant_memberships').values({ id: uuidv7(), tenant_id: a.tenantId, user_id: manager.userId, role: 'manager' }).execute(),
    );
    const p = await preview(a.slug, a.u, 'nail_studio');
    expect((await preview(a.slug, manager, 'nail_studio')).body.code).toBe('FORBIDDEN');
    expect((await confirm(a.slug, manager, { categoryCode: 'nail_studio', previewHash: p.body.previewHash })).status).toBe(403);
    const noKey = await call(t.app, 'post', `/api/v1/t/${a.slug}/category`, a.u).send({ categoryCode: 'nail_studio', previewHash: p.body.previewHash });
    expect(noKey.body.errors[0].path).toBe('Idempotency-Key');

    const hidden = `hid_${randomUUID().slice(0, 6)}`;
    await owner.query(
      `insert into business_categories (code, name, icon_key, default_unit_label_singular, default_unit_label_plural, status)
       values ($1, '{"fr":"Caché"}', 'store', '{"fr":"x"}', '{"fr":"x"}', 'hidden')`,
      [hidden],
    );
    expect((await preview(a.slug, a.u, hidden)).body.code).toBe('CATEGORY_NOT_FOUND');
    expect((await preview(a.slug, a.u, 'barbershop')).body).toMatchObject({ code: 'INVALID_TRANSITION', reason: 'same_category' });

    await owner.query(`update sessions set reauthenticated_at = now() - interval '11 minutes' where user_id = $1`, [a.u.userId]);
    expect((await confirm(a.slug, a.u, { categoryCode: 'nail_studio', previewHash: p.body.previewHash })).body.code).toBe('REAUTH_REQUIRED');
  });

  it('hidden values are deletable only by the owner, explicitly and audited', async () => {
    const a = await washWithServices();
    await change(a.slug, a.u, 'barbershop');
    const manager = await signedInUser(t);
    await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.insertInto('tenant_memberships').values({ id: uuidv7(), tenant_id: a.tenantId, user_id: manager.userId, role: 'manager' }).execute(),
    );
    const list = await call(t.app, 'get', `/api/v1/t/${a.slug}/services`, a.u);
    const definitionId = list.body.items.find((s: { id: string }) => s.id === a.suvId).previousCategoryAttributes[0].definitionId;
    const path = `/api/v1/t/${a.slug}/services/${a.suvId}/attribute-values/${definitionId}`;
    expect((await call(t.app, 'delete', path, manager)).body).toMatchObject({ code: 'FORBIDDEN', reason: 'owner_only' });
    expect((await call(t.app, 'delete', path, a.u)).status).toBe(204);
    expect((await call(t.app, 'delete', path, a.u)).status).toBe(404);
    const audit = await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.selectFrom('audit_logs').select('metadata').where('action', '=', 'service.attribute_value_deleted').execute(),
    );
    expect(audit[0]!.metadata).toMatchObject({ key: 'vehicle_class', hidden: true, value: 'suv' });
  });
});
