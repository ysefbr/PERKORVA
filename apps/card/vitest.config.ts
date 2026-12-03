import { defineConfig } from 'vitest/config';

/** Card unit tests: pure logic in Node (no browser). */
export default defineConfig({
  resolve: { conditions: ['source', 'module', 'node', 'development|production'] },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
