import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createBusiness, signedInUser, tenantApp, type TestApp } from './helpers.js';

/** Coffee-shop category seed (migration 0019, ADR 0021). */
let t: TestApp;

beforeAll(() => {
  t = tenantApp();
});
afterAll(async () => {
  await t.handle.close();
});

describe('coffee-shop category', () => {
  it('coffee_shop is seeded with services and a default stamp-card template', async () => {
    const list = await call(t.app, 'get', '/api/v1/categories?locale=en');
    expect(list.body.items).toContainEqual(expect.objectContaining({ code: 'coffee_shop', name: 'Coffee shop', iconKey: 'coffee' }));
    const fr = await call(t.app, 'get', '/api/v1/categories?locale=fr');
    expect(fr.body.items.find((c: { code: string }) => c.code === 'coffee_shop').unitLabel).toEqual({ singular: 'café', plural: 'cafés' });

    const u = await signedInUser(t);
    const tpl = await call(t.app, 'get', '/api/v1/categories/coffee_shop/templates?locale=en', u);
    expect(tpl.status).toBe(200);
    const services = tpl.body.services as { id: string; name: string; priceType: string; defaultPrice: { amountMinor: number } }[];
    expect(services.map((s) => [s.name, s.defaultPrice.amountMinor])).toEqual([
      ['Espresso', 2500],
      ['Cappuccino', 4500],
      ['Filter coffee', 3500],
      ['Tea', 2500],
      ['Pastry', 3000],
    ]);
    expect(services.every((s) => s.priceType === 'fixed')).toBe(true);

    const defaults = tpl.body.loyaltyTemplates.filter((l: { isDefault: boolean }) => l.isDefault);
    expect(defaults).toHaveLength(1);
    const d = defaults[0];
    expect(d).toMatchObject({ code: 'stamp_card', earningModel: 'per_visit', pointsPerVisit: 1, requiredPoints: 9, minMinutesBetweenVisits: 30 });
    expect(d.reward).toMatchObject({ type: 'free_service', name: 'Free espresso', validityDays: 60 });
    expect(d.reward.serviceTemplateId).toBe(services.find((s) => s.name === 'Espresso')!.id);

    const { res } = await createBusiness(t, u, { categoryCode: 'coffee_shop', name: 'Café Test' });
    expect(res.status).toBe(201);
  });
});
