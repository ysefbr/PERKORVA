import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Database tests run against a real PostgreSQL (plan §26.1) as lp_app / lp_owner — never as a
 * superuser except to recreate the test database in globalSetup. Defaults match docker-compose.yml.
 */
export default defineConfig({
  resolve: {
    alias: { '@lp/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)) },
  },
  test: {
    include: ['test/db/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/db/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
