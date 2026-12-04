import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Load-test fixture (plan §26.10, docs/runbooks/load-test.md). Point TEST_DATABASE_* at a dedicated
 * database (e.g. loyalty_load): global setup RECREATES it, then the seed writes .data/load/fixtures.json.
 */
export default defineConfig({
  resolve: {
    alias: { '@lp/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)) },
  },
  test: {
    include: ['test/load/**/*.load.ts'],
    environment: 'node',
    globalSetup: ['test/db/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 7_200_000,
    hookTimeout: 900_000,
  },
});
