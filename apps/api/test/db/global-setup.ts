import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { pino } from 'pino';
import { findMigrationsDir, runMigrations } from '../../src/migrate/run.js';
import { TEST_DB } from './env.js';

/**
 * Recreates the test database from scratch (superuser used ONLY here), applies per-database
 * privileges exactly as in production (db/database-privileges.sql), then runs the real migrator
 * as lp_owner. Tests themselves connect as lp_app / lp_owner / lp_platform.
 */
export default async function setup(): Promise<void> {
  const admin = new pg.Client({ connectionString: TEST_DB.admin });
  await admin.connect();
  try {
    await admin.query(`drop database if exists ${TEST_DB.name} with (force)`);
    await admin.query(`create database ${TEST_DB.name} owner lp_owner`);
  } finally {
    await admin.end();
  }

  const privileges = await readFile(join(findMigrationsDir(), '..', 'database-privileges.sql'), 'utf8');
  const adminOnTest = new pg.Client({ connectionString: TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`) });
  await adminOnTest.connect();
  try {
    await adminOnTest.query(privileges);
  } finally {
    await adminOnTest.end();
  }

  await runMigrations(TEST_DB.owner, pino({ level: 'warn' }));
}
