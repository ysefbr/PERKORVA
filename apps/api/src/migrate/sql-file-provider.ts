import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql, type Migration, type MigrationProvider } from 'kysely';

const MIGRATION_FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;

/**
 * Forward-only raw-SQL migrations from db/migrations (plan §9). Each file runs inside the Kysely
 * migrator's transaction. `sql.raw` is permitted only in this module (lint rule).
 */
export class SqlFileMigrationProvider implements MigrationProvider {
  constructor(private readonly directory: string) {}

  async getMigrations(): Promise<Record<string, Migration>> {
    const files = (await readdir(this.directory)).filter((f) => MIGRATION_FILE.test(f)).sort();
    const seen = new Set<string>();
    const migrations: Record<string, Migration> = {};
    for (const file of files) {
      const number = file.slice(0, 4);
      if (seen.has(number)) throw new Error(`duplicate migration number ${number}`);
      seen.add(number);
      const text = await readFile(join(this.directory, file), 'utf8');
      migrations[file.replace(/\.sql$/, '')] = {
        up: async (db) => {
          await sql.raw(text).execute(db);
        },
      };
    }
    return migrations;
  }
}
