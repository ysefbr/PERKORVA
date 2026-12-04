import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SITE_THEME_SCRIPT } from '../../../scripts/security-headers.mjs';
import { INDEXABLE, SITE } from '../src/env.js';
import { LOCALES, type Locale } from '../src/content/schema.js';
import { Business, Contact, Customers, Features, Home, HowItWorks, Legal, NotFound, Pricing, slugOf, type PageContext } from '../src/pages/site.js';
import type { Snapshot } from '../src/snapshot/types.js';

/**
 * Pre-render (plan §P15.2): every route × locale → dist/{locale}/{path}/index.html, plus 404.html, the
 * root page (/ → /fr/ when the host cannot redirect by Accept-Language), sitemap.xml and robots.txt.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const snapshot = JSON.parse(readFileSync(join(root, 'src', 'snapshot', 'snapshot.json'), 'utf8')) as Snapshot;
if (snapshot.source !== 'api' && SITE.env === 'production') throw new Error('prerender: a production build needs the API snapshot');

const manifest = JSON.parse(readFileSync(join(dist, '.vite', 'manifest.json'), 'utf8')) as Record<string, { file: string; css?: string[] }>;
// The main font file of each script is preloaded (the Arabic one on Arabic pages): it is on the LCP path.
const font = (prefix: string) => `assets/${readdirSync(join(dist, 'assets')).find((f) => f.startsWith(prefix) && f.endsWith('.woff2'))!}`;
const assets = {
  js: manifest['src/client/islands.ts']!.file,
  css: manifest['src/styles.css']!.file,
  fonts: { latin: font('bricolage-grotesque-latin-wght-'), arabic: font('noto-kufi-arabic-arabic-wght-') },
};

/** The escaped `x-jsonld` meta attributes become JSON-LD script blocks (`<` escaped inside). */
const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const finish = (html: string) =>
  '<!doctype html>' +
  html
    .replace('<meta name="x-theme-script" content=""/>', `<script>${SITE_THEME_SCRIPT}</script>`)
    .replace(/<meta name="x-jsonld" content="([^"]*)"\/>/g, (_, c: string) => `<script type="application/ld+json">${decode(c).replace(/</g, '\\u003c')}</script>`);

interface Route {
  path: string;
  page: (ctx: PageContext) => ReactElement;
}
const routes: Route[] = [
  { path: '', page: (ctx) => <Home ctx={ctx} /> },
  { path: 'features', page: (ctx) => <Features ctx={ctx} /> },
  { path: 'how-it-works', page: (ctx) => <HowItWorks ctx={ctx} /> },
  { path: 'pricing', page: (ctx) => <Pricing ctx={ctx} /> },
  { path: 'customers', page: (ctx) => <Customers ctx={ctx} /> },
  { path: 'contact', page: (ctx) => <Contact ctx={ctx} /> },
  ...(['terms', 'privacy', 'dpa', 'imprint'] as const).map((doc) => ({ path: `legal/${doc}`, page: (ctx: PageContext) => <Legal ctx={ctx} doc={doc} /> })),
  // One page per active category, from the data (an admin-created category gets one on the next build).
  ...snapshot.categories.fr.map((cat) => ({
    path: `businesses/${slugOf(cat.code)}`,
    page: (ctx: PageContext) => <Business ctx={ctx} category={snapshot.categories[ctx.locale].find((x) => x.code === cat.code) ?? cat} />,
  })),
];

const write = (rel: string, html: string) => {
  const file = join(dist, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
};

const urls: string[] = [];
for (const locale of LOCALES) {
  for (const r of routes) {
    const ctx: PageContext = { locale, path: r.path, snapshot, assets };
    write(join(locale, r.path, 'index.html'), finish(renderToStaticMarkup(r.page(ctx))));
    urls.push(r.path);
  }
  write(join(locale, '404', 'index.html'), finish(renderToStaticMarkup(<NotFound ctx={{ locale, path: '404', snapshot, assets }} />)));
}
// The host serves /404.html for unknown paths: French, with the language links in the header.
write('404.html', finish(renderToStaticMarkup(<NotFound ctx={{ locale: 'fr', path: '404', snapshot, assets }} />)));
// Fallback for "/" (the Vercel config redirects by Accept-Language before this is reached).
write(
  'index.html',
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/fr/"><link rel="canonical" href="${SITE.url}/fr/">${INDEXABLE ? '' : '<meta name="robots" content="noindex, nofollow">'}<title>${SITE.product}</title></head><body><a href="/fr/">Français</a> · <a href="/ar/">العربية</a> · <a href="/en/">English</a></body></html>`,
);

// The PERKORVA mark (DEC-24); also stops the browser's /favicon.ico 404.
write('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#1f55c4"/><circle cx="16.00" cy="6.50" r="1.9" fill="#fff"/><circle cx="22.72" cy="9.28" r="1.9" fill="#fff"/><circle cx="25.50" cy="16.00" r="1.9" fill="#fff"/><circle cx="22.72" cy="22.72" r="1.9" fill="#fff"/><circle cx="16.00" cy="25.50" r="1.9" fill="#fff"/><circle cx="9.28" cy="22.72" r="1.9" fill="#fff"/><circle cx="6.50" cy="16.00" r="1.4" fill="#fff" fill-opacity="0.45"/><circle cx="9.28" cy="9.28" r="1.4" fill="#fff" fill-opacity="0.45"/><path d="M12.2 16.3l2.6 2.6 5-5.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>\n');

// sitemap.xml with hreflang alternates (P15.6); robots.txt per environment.
const loc = (l: Locale, p: string) => `${SITE.url}/${l}/${p ? `${p}/` : ''}`;
const unique = [...new Set(urls)];
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...unique.flatMap((p) =>
    LOCALES.map(
      (l) =>
        `<url><loc>${loc(l, p)}</loc>${LOCALES.map((x) => `<xhtml:link rel="alternate" hreflang="${x}" href="${loc(x, p)}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${loc('fr', p)}"/></url>`,
    ),
  ),
  '</urlset>',
].join('\n');
write('sitemap.xml', sitemap + '\n');
write('robots.txt', INDEXABLE ? `User-agent: *\nAllow: /\nSitemap: ${SITE.url}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
console.log(`prerender: ${unique.length} routes × ${LOCALES.length} locales (${snapshot.source} snapshot, ${INDEXABLE ? 'indexable' : 'noindex'})`);
