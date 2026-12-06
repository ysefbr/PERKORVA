import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { headersForPath } from '../../../scripts/security-headers.mjs';

/**
 * Local preview of the built site with the production behaviour of vercel.json (plan §P15.2, §P15.7):
 * security headers, `/` → `/{locale}/` by Accept-Language, trailing slashes, 404.html with status 404, and
 * gzip for text assets (as the Vercel edge compresses them, so Lighthouse measures realistic transfer sizes).
 * Used by `npm run preview` and the browser tests. Never used in production (Vercel serves the files).
 */
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const port = Number(process.env.PORT ?? 5292);
const api = process.env.VITE_API_URL ?? 'http://localhost:3000';
const headers = headersForPath('site', { api, noindex: process.env.VITE_APP_ENV !== 'production' }, '/');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml', '.txt': 'text/plain', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

createServer((req, res) => {
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  const url = new URL(req.url ?? '/', 'http://localhost');
  let path = decodeURIComponent(url.pathname);
  if (path === '/') {
    const lang = (req.headers['accept-language'] ?? '').toLowerCase();
    const l = lang.startsWith('ar') ? 'ar' : lang.startsWith('en') ? 'en' : 'fr';
    res.writeHead(307, { Location: `/${l}/`, Vary: 'Accept-Language' }).end();
    return;
  }
  if (!extname(path) && !path.endsWith('/')) {
    res.writeHead(308, { Location: `${path}/${url.search}` }).end();
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(dist, path));
  const found = file.startsWith(dist) && existsSync(file) && statSync(file).isFile();
  const target = found ? file : join(dist, '404.html');
  // During a rebuild (npm run dev) dist/ is briefly empty: answer 503 instead of failing.
  if (!existsSync(target)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '1' }).end('Rebuilding the site, reload in a moment.\n');
    return;
  }
  const type = TYPES[extname(target)] ?? 'application/octet-stream';
  const gzip = /^(text\/|application\/(json|xml)|image\/svg)/.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  res.writeHead(found ? 200 : 404, { 'Content-Type': type, Vary: 'Accept-Encoding', ...(gzip ? { 'Content-Encoding': 'gzip' } : {}) });
  const stream = createReadStream(target).on('error', () => res.destroy());
  if (gzip) stream.pipe(createGzip()).pipe(res);
  else stream.pipe(res);
}).listen(port, () => console.log(`site preview on http://localhost:${port}`));
