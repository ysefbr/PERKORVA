import { rmSync } from 'node:fs';
import pg from 'pg';
import { DB, OUTBOX } from './env.js';

/**
 * Runs before the API starts (webServer command): recreates the e2e database with the real migrator
 * (the API suite's global setup, pointed at loyalty_e2e through TEST_DATABASE_*), clears the outbox and
 * enables the per-amount platform flag the spa journey needs (§11.16, DEC-25).
 */
rmSync(OUTBOX, { recursive: true, force: true });
const { default: setup } = await import('../apps/api/test/db/global-setup.js');
await setup();
const c = new pg.Client({ connectionString: DB.platform });
await c.connect();
await c.query(`update platform_settings set value = 'true'::jsonb where key = 'loyalty.per_amount.enabled'`);
await c.end();
console.log('e2e database ready');
