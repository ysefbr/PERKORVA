import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

/**
 * Lighthouse check (plan §P15.9, §P15.10): Home, Pricing and one category page, mobile emulation with
 * Lighthouse's default throttling (slow 4G, 4× CPU). Fails below 95 in Performance, Accessibility, Best
 * Practices or SEO, or with LCP ≥ 1.2 s. Run against the served build (`npm run preview -w @lp/site`).
 * `is-crawlable` is skipped: every non-production build is noindex on purpose (P15.6).
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.env.SITE_BASE ?? 'http://localhost:5292').replace(/\/$/, '');
const category = readdirSync(join(root, 'dist', 'fr', 'businesses'))[0];
const pages = ['/fr/', '/fr/pricing/', `/fr/businesses/${category}/`, '/ar/'];
const MIN = 0.95;
const MAX_LCP_MS = 1200;

async function chromePath(): Promise<string | undefined> {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    const { chromium } = await import('playwright-core');
    return chromium.executablePath();
  } catch {
    return undefined;
  }
}

const chromePathFound = await chromePath();
const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-sandbox'], ...(chromePathFound ? { chromePath: chromePathFound } : {}) });
const failures: string[] = [];
const rows: Record<string, Record<string, number>> = {};
try {
  for (const p of pages) {
    const result = await lighthouse(`${base}${p}`, {
      port: chrome.port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      skipAudits: ['is-crawlable'],
    });
    if (!result) throw new Error(`lighthouse: no result for ${p}`);
    const lhr = result.lhr;
    const scores = Object.fromEntries(Object.entries(lhr.categories).map(([k, c]) => [k, Math.round((c.score ?? 0) * 100)]));
    const lcp = Math.round(lhr.audits['largest-contentful-paint']?.numericValue ?? Infinity);
    rows[p] = { ...scores, lcpMs: lcp };
    for (const [k, c] of Object.entries(lhr.categories)) if ((c.score ?? 0) < MIN) failures.push(`${p} ${k} ${Math.round((c.score ?? 0) * 100)}`);
    if (lcp >= MAX_LCP_MS) failures.push(`${p} LCP ${lcp} ms`);
    const out = join(root, '..', '..', '.data', 'lighthouse');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${p.replace(/\W+/g, '_') || 'home'}.json`), JSON.stringify(lhr));
  }
} finally {
  await chrome.kill();
}
console.table(rows);
if (failures.length) {
  console.error(`lighthouse: below target\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('lighthouse: all pages ≥ 95 and LCP < 1.2 s');
