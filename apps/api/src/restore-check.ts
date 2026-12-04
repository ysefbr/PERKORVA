import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { createLogger } from './core/logging/logger.js';
import { createAlerts } from './core/observability/alerts.js';
import { MIGRATIONS_DIR } from './migrate/run.js';
import { manifestSql, runRestoreChecks } from './ops/restore-check.js';

/**
 * Restore check CLI (plan §26.11, runbook docs/runbooks/restore-drill.md).
 *   RESTORE_CHECK_URL   restored scratch database, as its superuser or lp_backup (never production)
 *   RESTORE_MANIFEST    optional path of the `<stamp>.manifest.json` written next to the dump
 * Prints a JSON report; exits 1 (and logs the `restore_check_failed` alert) when a check fails.
 */
const url = process.env.RESTORE_CHECK_URL;
const logger = createLogger(process.env.LOG_LEVEL ?? 'info', { service: 'restore-check' });
if (!url) {
  logger.fatal('RESTORE_CHECK_URL is required');
  process.exit(2);
}
const manifestPath = process.env.RESTORE_MANIFEST;
const client = new pg.Client({ connectionString: url, application_name: 'lp-restore-check' });
await client.connect();
try {
  const report = await runRestoreChecks(client, {
    migrationsDir: MIGRATIONS_DIR,
    manifestSql: manifestSql(join(dirname(MIGRATIONS_DIR), '..', 'ops', 'backup')),
    manifest: manifestPath ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, number>) : null,
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    createAlerts(logger).raise('restore_check_failed', { failing: report.checks.filter((c) => !c.ok).map((c) => c.name) });
    process.exitCode = 1;
  }
} finally {
  await client.end();
}
