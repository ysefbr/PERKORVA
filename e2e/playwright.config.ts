import { defineConfig, devices } from '@playwright/test';
import { API, apiEnv, CARD, PORTS, ROOT, SITE, WEB } from './env.js';

/**
 * Plan §26.10 / §26.17 browser tests. One worker: the journeys share one API and database.
 * `npm run test:e2e` builds the staff and card apps, recreates `loyalty_e2e`, starts the API.
 */
const preview = (ws: '@lp/web' | '@lp/card', port: number) => ({
  command: `npm run build -w ${ws} && npm run preview -w ${ws} -- --port ${port} --strictPort`,
  cwd: ROOT,
  url: `http://localhost:${port}`,
  env: { LP_PREVIEW_API: API },
  timeout: 240_000,
  reuseExistingServer: !process.env.CI,
});

export default defineConfig({
  testDir: './tests',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  // One retry on CI; a test that needs it is reported as flaky, not hidden.
  retries: process.env.CI ? 1 : 0,
  fullyParallel: false,
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../.data/e2e/report' }]],
  outputDir: '../.data/e2e/results',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node --import tsx setup-db.ts && node --conditions=source --import tsx ../apps/api/src/server.ts',
      cwd: `${ROOT}/e2e`,
      url: `${API}/readyz`,
      env: apiEnv,
      timeout: 180_000,
      reuseExistingServer: false,
    },
    preview('@lp/web', PORTS.web),
    preview('@lp/card', PORTS.card),
    {
      // The public website (P15): built from a snapshot of the running API, then served like Vercel.
      command: `node -e "(async()=>{for(;;){try{if((await fetch('${API}/readyz')).ok)return}catch{}await new Promise(r=>setTimeout(r,500))}})()" && npm run build -w @lp/site && npm run preview -w @lp/site`,
      cwd: ROOT,
      url: `${SITE}/fr/`,
      env: { SITE_API_URL: API, VITE_API_URL: API, VITE_APP_URL: WEB, SITE_URL: SITE, PORT: String(PORTS.site), SITE_CONTACT_EMAIL: 'contact@e2e.invalid', SITE_WHATSAPP: '21670000000' },
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
  metadata: { web: WEB, card: CARD },
});
