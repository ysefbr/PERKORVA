import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Analytics performance check (plan §17, §28 P12 acceptance: p95 < 500 ms on a 50,000-customer tenant).
 * Recreates the test database like the DB suite, seeds one large tenant and times every endpoint.
 */
export default defineConfig({
  resolve: {
    alias: { '@lp/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)) },
  },
  test: {
    include: ['test/perf/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/db/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 900_000,
    hookTimeout: 900_000,
  },
});
