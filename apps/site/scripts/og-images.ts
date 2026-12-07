import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SITE } from '../src/env.js';
import { CONTENT, fill } from '../src/content/index.js';
import { LOCALES, type Locale } from '../src/content/schema.js';

/**
 * Share images (plan §P15.6 "one static share image per locale") and the square PNG logo used by the
 * Organization structured data (Google ignores SVG logos). Rendered with Chromium from the site's own
 * copy, fonts and colours; the PNGs are committed in public/ like the icons, so builds need no browser.
 *
 *   npm run og-images -w @lp/site      (re-run when the product name, tagline or hero title changes)
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public');
const require = createRequire(import.meta.url);
const font = (pkg: string, file: string) => readFileSync(join(dirname(require.resolve(`${pkg}/package.json`)), 'files', file)).toString('base64');
const fonts = `
  @font-face { font-family: Display; font-weight: 200 800; src: url(data:font/woff2;base64,${font('@fontsource-variable/bricolage-grotesque', 'bricolage-grotesque-latin-wght-normal.woff2')}) format('woff2'); }
  @font-face { font-family: Display; font-weight: 200 800; src: url(data:font/woff2;base64,${font('@fontsource-variable/bricolage-grotesque', 'bricolage-grotesque-latin-ext-wght-normal.woff2')}) format('woff2'); unicode-range: U+0100-024F, U+1E00-1EFF, U+2020, U+20A0-20AB, U+20AD-20CF; }
  @font-face { font-family: Arabic; font-weight: 100 900; src: url(data:font/woff2;base64,${font('@fontsource-variable/noto-kufi-arabic', 'noto-kufi-arabic-arabic-wght-normal.woff2')}) format('woff2'); }`;

// The PERKORVA ribbon "P" monogram (same paths as the site header).
const MONOGRAM = (color: string) => `<svg viewBox="0 0 64 64" fill="none"><path fill="${color}" d="M22 10h19c10.5 0 18 7.2 18 17s-7.5 17-18 17H28.5c-4.2 0-7.5 2.7-8.7 6.5L17 58H9v-9.5c0-8.6 6.7-15.5 15.5-15.5H40c5.5 0 9.5-3.4 9.5-8S45.5 17 40 17H29v11.5h-9V10z"/><path fill="${color}" opacity="0.85" d="M20 34.5c-6.2 2.2-11 8-11 15V58h8.5c5.8 0 10.5-4.7 10.5-10.5V43h-8v4.5c0 1.4-1.1 2.5-2.5 2.5H16v-.5c0-3.5 2.2-6.6 5.5-7.8l-1.5-7.2z"/></svg>`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function ogHtml(l: Locale): string {
  const c = CONTENT[l];
  const t = (s: string) => esc(fill(s, { PRODUCT: SITE.product }));
  const rtl = l === 'ar';
  const stamps = Array.from({ length: 8 }, (_, i) => `<li class="${i < 6 ? 'on' : ''}"></li>`).join('');
  return `<!doctype html><html lang="${l}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${fonts}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { width: 1200px; height: 630px; overflow: hidden; background: #0f172a; color: #f5f5f5; font-family: ${rtl ? 'Arabic' : 'Display'}, sans-serif;
      background-image: radial-gradient(circle at ${rtl ? '12%' : '88%'} 18%, rgb(0 245 212 / 0.18), transparent 45%); }
    .wrap { display: grid; grid-template-columns: 1.25fr 1fr; gap: 48px; align-items: center; height: 100%; padding: 64px 72px; }
    .brand { display: flex; align-items: center; gap: 14px; font-family: Display, sans-serif; font-weight: 800; font-size: 34px; letter-spacing: -0.02em; direction: ltr; justify-content: flex-start; }
    [dir=rtl] .brand { justify-content: flex-end; }
    .brand svg { width: 46px; height: 46px; }
    h1 { margin-top: 40px; font-weight: 750; font-size: ${rtl ? 54 : 62}px; line-height: ${rtl ? 1.35 : 1.02}; letter-spacing: ${rtl ? 0 : '-0.035em'}; }
    p { margin-top: 26px; font-size: ${rtl ? 26 : 28}px; line-height: 1.4; color: rgb(245 245 245 / 0.75); }
    .card { aspect-ratio: 1.586; border-radius: 26px; background: #f5f5f5; color: #0f172a; padding: 7%; display: flex; flex-direction: column; transform: rotate(${rtl ? 4 : -4}deg);
      box-shadow: 0 40px 80px -30px rgb(0 0 0 / 0.7); }
    .card b { font-family: ${rtl ? 'Arabic' : 'Display'}, sans-serif; font-size: 30px; }
    .card small { font-size: 17px; color: #475569; margin-top: 4px; }
    ol { list-style: none; display: grid; grid-template-columns: repeat(4, 52px); justify-content: space-between; row-gap: 14px; margin-top: auto; }
    li { aspect-ratio: 1; border-radius: 50%; border: 2px dashed rgb(15 23 42 / 0.3); }
    li.on { border: 0; background: #0f766e; box-shadow: inset 0 0 0 6px #00f5d4; }
  </style></head><body><div class="wrap">
    <div><div class="brand">${MONOGRAM('#00f5d4')}<span>${esc(SITE.product)}</span></div>
      <h1>${t(c.home.heroTitle)}</h1><p>${t(c.meta.tagline)}</p></div>
    <div class="card"><b>${esc(c.home.mock.business)}</b><small>${esc(c.home.mock.progress)}</small><ol>${stamps}</ol></div>
  </div></body></html>`;
}

const logoHtml = `<!doctype html><html><head><style>* { margin: 0; } body { width: 512px; height: 512px; display: grid; place-items: center; background: #0f172a; } svg { width: 360px; height: 360px; }</style></head><body>${MONOGRAM('#00f5d4')}</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  mkdirSync(join(out, 'og'), { recursive: true });
  for (const l of LOCALES) {
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.setContent(ogHtml(l), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(out, 'og', `${l}.png`), type: 'png' });
    console.log(`wrote public/og/${l}.png`);
  }
  await page.setViewportSize({ width: 512, height: 512 });
  await page.setContent(logoHtml);
  await page.screenshot({ path: join(out, 'logo.png'), type: 'png' });
  console.log('wrote public/logo.png');
} finally {
  await browser.close();
}
