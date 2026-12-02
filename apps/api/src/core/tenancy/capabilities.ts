import type { Transaction } from 'kysely';
import type { Database } from '../db/schema.js';

/**
 * Effective capabilities (plan §3.6): the category's default capabilities, then the tenant's platform
 * overrides. Data-driven: no category codes here. `categoryId` lets the category-change preview
 * evaluate a category the tenant does not have yet.
 */
export async function effectiveCapabilities(tx: Transaction<Database>, tenantId: string, categoryId: string): Promise<string[]> {
  const [category, overrides] = await Promise.all([
    tx.selectFrom('business_categories').select('capabilities').where('id', '=', categoryId).executeTakeFirstOrThrow(),
    tx.selectFrom('tenant_capability_overrides').select(['capability', 'enabled']).where('tenant_id', '=', tenantId).execute(),
  ]);
  const caps = new Set(category.capabilities);
  for (const o of overrides) {
    if (o.enabled) caps.add(o.capability);
    else caps.delete(o.capability);
  }
  return [...caps].sort();
}
