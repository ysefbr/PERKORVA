import { Router } from 'express';
import type { Kysely } from 'kysely';
import { ENTITLEMENT_KEYS, money } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';

const KNOWN = new Set<string>(ENTITLEMENT_KEYS);

/** GET /api/v1/plans (public): active public plans with prices and entitlements (plan §15.8). */
export function plansRouter(db: Kysely<Database>): Router {
  const r = Router();
  r.get('/', async (_req, res) => {
    const plans = await db
      .selectFrom('plans')
      .selectAll()
      .where('status', '=', 'active')
      .where('is_public', '=', true)
      .orderBy('sort_order')
      .execute();
    const ids = plans.map((p) => p.id);
    const ents = ids.length ? await db.selectFrom('plan_entitlements').select(['plan_id', 'key', 'value']).where('plan_id', 'in', ids).execute() : [];
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      items: plans.map((p) => ({
        code: p.code,
        name: p.name,
        description: p.description,
        trialDays: p.trial_days,
        prices: { month: money(p.price_monthly_minor, p.currency), year: money(p.price_annual_minor, p.currency) },
        entitlements: Object.fromEntries(ents.filter((e) => e.plan_id === p.id && KNOWN.has(e.key)).map((e) => [e.key, e.value])),
      })),
    });
  });
  return r;
}
