import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { createDb } from './core/db/pool.js';
import { createLogger } from './core/logging/logger.js';
import { runMigrations } from './migrate/run.js';
import { bootstrapPlatformAdmin } from './platform-admin/bootstrap.js';

/**
 * Idempotent database bootstrap + migration runner for managed Postgres environments (e.g. Railway)
 * where superuser credentials exist only in `DATABASE_URL` inside a one-off/pre-deploy task.
 * Never run this in `api`, `admin-api`, or `worker` (credential separation, plan §5.1).
 */
const superUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.DATABASE_URL_OWNER;
const ownerPw = process.env.LP_OWNER_PW;
const appPw = process.env.LP_APP_PW;
const platformPw = process.env.LP_PLATFORM_PW;
const backupPw = process.env.LP_BACKUP_PW;

if (!superUrl || !ownerUrl || !ownerPw || !appPw || !platformPw || !backupPw) {
  console.error('usage: DATABASE_URL, DATABASE_URL_OWNER, LP_OWNER_PW, LP_APP_PW, LP_PLATFORM_PW, LP_BACKUP_PW');
  process.exit(2);
}

const logger = createLogger('info', { service: 'bootstrap-db', env: process.env.APP_ENV ?? 'production' });
const dbDir = join(process.cwd(), 'db');

const sqlIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;
const sqlLit = (s: string) => `'${s.replace(/'/g, "''")}'`;

const roles: [string, string][] = [
  ['lp_owner', 'LOGIN'],
  ['lp_app', 'LOGIN'],
  ['lp_platform', 'LOGIN BYPASSRLS'],
  ['lp_resolver', 'NOLOGIN BYPASSRLS'],
  ['lp_maintenance', 'NOLOGIN BYPASSRLS'],
  ['lp_backup', 'LOGIN BYPASSRLS'],
];

const adminPool = new Pool({ connectionString: superUrl, max: 1 });
try {
  for (const [name, opts] of roles) {
    const exists = await adminPool.query('select 1 from pg_roles where rolname = $1', [name]);
    if (exists.rowCount === 0) {
      await adminPool.query(`create role ${sqlIdent(name)} ${opts}`);
    }
  }
  await adminPool.query('grant pg_read_all_data to lp_backup');
  await adminPool.query('grant lp_resolver, lp_maintenance to lp_owner');
  await adminPool.query(`alter role lp_owner with password ${sqlLit(ownerPw)}`);
  await adminPool.query(`alter role lp_app with password ${sqlLit(appPw)}`);
  await adminPool.query(`alter role lp_platform with password ${sqlLit(platformPw)}`);
  await adminPool.query(`alter role lp_backup with password ${sqlLit(backupPw)}`);

  const targetDb = new URL(ownerUrl).pathname.replace(/^\//, '') || 'loyalty';
  const dbExists = await adminPool.query('select 1 from pg_database where datname = $1', [targetDb]);
  if (dbExists.rowCount === 0) {
    await adminPool.query(`create database ${sqlIdent(targetDb)} owner lp_owner`);
  } else {
    // Ensure lp_owner owns an existing managed database (e.g. Railway's default `railway` DB)
    // so schema migrations and helper functions succeed without granting superuser to lp_owner.
    await adminPool.query(`alter database ${sqlIdent(targetDb)} owner to lp_owner`);
  }

  const targetUrl = new URL(superUrl);
  targetUrl.pathname = `/${targetDb}`;
  const targetPool = new Pool({ connectionString: targetUrl.toString(), max: 1 });
  try {
    await targetPool.query('alter schema public owner to lp_owner');
    const privSql = readFileSync(join(dbDir, 'database-privileges.sql'), 'utf8');
    await targetPool.query(privSql);
  } finally {
    await targetPool.end();
  }
} finally {
  await adminPool.end();
}

await runMigrations(ownerUrl, logger);

const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL;
const adminPw = process.env.BOOTSTRAP_ADMIN_PASSWORD;
const adminName = process.env.BOOTSTRAP_ADMIN_NAME ?? 'Platform Admin';
const mfaKey = process.env.MFA_ENCRYPTION_KEY_V1;
if (adminEmail && adminPw && mfaKey) {
  const handle = createDb(ownerUrl, { max: 1, applicationName: 'lp-bootstrap-admin' });
  try {
    const existing = await handle.db.selectFrom('users').select('id').where('email', '=', adminEmail.toLowerCase()).executeTakeFirst();
    if (!existing) {
      const res = await bootstrapPlatformAdmin(handle.db, {
        email: adminEmail,
        fullName: adminName,
        password: adminPw,
        role: 'super_admin',
        mfaKey: Buffer.from(mfaKey, 'base64').subarray(0, 32),
        mfaKeyVersion: 1,
      });
      logger.info({ userId: res.userId }, 'bootstrapped platform super_admin');
      if (process.stdout.isTTY) {
        process.stdout.write(`\n[bootstrap-db] super_admin created (${res.userId})\n`);
        process.stdout.write(`otpauthUri: ${res.otpauthUri}\n`);
        process.stdout.write(`recoveryCodes: ${res.recoveryCodes.join(' ')}\n\n`);
      } else {
        logger.warn({ userId: res.userId }, 'super_admin MFA enrollment credentials suppressed in non-interactive stdout; run interactively or reset MFA via platform admin');
      }
    } else {
      logger.info({ email: adminEmail }, 'platform super_admin already exists');
    }
  } finally {
    await handle.close();
  }
}
process.exit(0);
