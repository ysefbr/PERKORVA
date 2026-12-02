import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/** P3 acceptance: the category-code lint rule fails on a planted conditional (plan §3.6, §28 P3). */
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

async function ruleIds(code: string, file: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${root}${file}` });
  return result!.messages.map((m) => m.ruleId ?? 'parse');
}

const planted = "export const f = (c: { code: string }) => (c.code === 'barbershop' ? 1 : 0);\n";
const switched = "export function g(code: string) { switch (code) { case 'spa_wellness': return 1; default: return 0; } }\n";

describe('category-code guardrail', () => {
  it.each([
    ['apps/api/src/core/planted.ts', planted],
    ['apps/api/src/modules/branches/planted.ts', switched],
    ['apps/web/src/features/planted.tsx', planted],
  ])('rejects a category conditional in %s', async (file, code) => {
    expect(await ruleIds(code, file)).toContain('no-restricted-syntax');
  });

  it('allows category codes in the categories module', async () => {
    expect(await ruleIds(planted, 'apps/api/src/modules/categories/planted.ts')).toEqual([]);
  });

  it('rejects sql.raw and session-level SET outside the migrator', async () => {
    const raw = "import { sql } from 'kysely';\nexport const q = sql.raw('select 1');\n";
    const set = "import { sql } from 'kysely';\nexport const q = sql`set app.tenant_id = 'x'`;\n";
    expect(await ruleIds(raw, 'apps/api/src/core/planted.ts')).toContain('no-restricted-syntax');
    expect(await ruleIds(set, 'apps/api/src/core/planted.ts')).toContain('no-restricted-syntax');
  });
});
