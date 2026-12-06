#!/usr/bin/env node
/**
 * Security headers of the three single-page apps (plan §4.7), from ONE definition used by:
 *  - the Vercel configuration (`vercel.json` per app), generated once the domain is known (DEC-02):
 *      node scripts/security-headers.mjs --domain example.tn [--sentry https://o1.ingest.sentry.io]
 *  - `vite preview` in the browser tests, so the built apps run under the same policy as production.
 *
 * CSP: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://assets.DOMAIN data:;
 * connect-src = own API host + Sentry; frame-ancestors 'none'. Turnstile hosts only on the card's
 * self sign-up page (/j/…). Card: Referrer-Policy no-referrer, camera off. Dashboard: camera for the scanner.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TURNSTILE = 'https://challenges.cloudflare.com';

/**
 * The public website's only inline script: applies a stored light/dark choice before the first paint
 * (a separate file would add a render-blocking request). The CSP allows exactly this text by its hash.
 */
export const SITE_THEME_SCRIPT = "try{var t=localStorage.getItem('perkorva.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}";
const SITE_THEME_HASH = `'sha256-${createHash('sha256').update(SITE_THEME_SCRIPT).digest('base64')}'`;

/**
 * @param {'web' | 'card' | 'admin' | 'site'} app
 * @param {{ api: string; assets?: string; sentry?: string; host?: string; noindex?: boolean }} origins exact origins (scheme://host[:port])
 * @returns {{ source: string; headers: { key: string; value: string }[] }[]}
 */
export function headersFor(app, origins) {
  const csp = (extra = {}) => {
    const d = {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'img-src': ["'self'", 'data:', ...(origins.api ? [origins.api] : []), ...(origins.assets ? [origins.assets] : [])],
      'font-src': ["'self'"],
      'connect-src': ["'self'", origins.api, ...(origins.sentry ? [origins.sentry] : [])],
      'manifest-src': ["'self'"],
      'worker-src': ["'self'"],
      'frame-src': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
    };
    for (const [k, v] of Object.entries(extra)) d[k] = [...(d[k]?.filter((x) => x !== "'none'") ?? []), ...v];
    return Object.entries(d).map(([k, v]) => `${k} ${[...new Set(v)].join(' ')}`).join('; ');
  };
  if (app === 'site') {
    // Public website (P15.7): Turnstile on the contact form, no cookies, HSTS without includeSubDomains or
    // preload until every subdomain serves HTTPS; staging sends X-Robots-Tag noindex.
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Content-Security-Policy', value: csp({ 'script-src': [SITE_THEME_HASH, TURNSTILE], 'frame-src': [TURNSTILE], 'connect-src': [TURNSTILE] }) },
          ...(origins.noindex ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] : []),
        ],
      },
    ];
  }
  const common = [
    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Referrer-Policy', value: app === 'card' ? 'no-referrer' : 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: app === 'web' ? 'camera=(self), microphone=(), geolocation=()' : 'camera=(), microphone=(), geolocation=()' },
  ];
  const rules = [{ source: '/(.*)', headers: [...common, { key: 'Content-Security-Policy', value: csp() }] }];
  if (app === 'card') {
    rules.push({ source: '/j/(.*)', headers: [{ key: 'Content-Security-Policy', value: csp({ 'script-src': [TURNSTILE], 'frame-src': [TURNSTILE], 'connect-src': [TURNSTILE] }) }] });
  }
  return rules;
}

/** Headers for one request path (later rules override earlier ones, as on Vercel). */
export function headersForPath(app, origins, path) {
  const out = {};
  for (const rule of headersFor(app, origins)) {
    const re = new RegExp(`^${rule.source.replace('(.*)', '.*')}$`);
    if (re.test(path)) for (const h of rule.headers) out[h.key] = h.value;
  }
  return out;
}

/** Full vercel.json: headers, SPA fallback; the card's service worker must never be cached. */
export function vercelConfig(app, origins) {
  if (app === 'site') {
    // Static pages (P15.2): www → apex, / → /{locale}/ by Accept-Language (fr by default), 404.html.
    const host = origins.host;
    return {
      $schema: 'https://openapi.vercel.sh/vercel.json',
      trailingSlash: true,
      headers: [...headersFor(app, origins), { source: '/', headers: [{ key: 'Vary', value: 'Accept-Language' }] }],
      redirects: [
        ...(host ? [{ source: '/(.*)', has: [{ type: 'host', value: `www.${host}` }], destination: `https://${host}/$1`, permanent: true }] : []),
        { source: '/', has: [{ type: 'header', key: 'accept-language', value: '(?i)^ar.*' }], destination: '/ar/', permanent: false },
        { source: '/', has: [{ type: 'header', key: 'accept-language', value: '(?i)^en.*' }], destination: '/en/', permanent: false },
        { source: '/', destination: '/fr/', permanent: false },
      ],
    };
  }
  const headers = headersFor(app, origins);
  if (app === 'card') headers.push({ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] });
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: false,
    headers,
    rewrites: [{ source: '/((?!assets/|sw\\.js|manifest|icons/|favicon).*)', destination: '/index.html' }],
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const domain = arg('domain');
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
    console.error('usage: node scripts/security-headers.mjs --domain <domain> [--sentry <https://ingest origin>] [--prefix staging-]');
    process.exit(2);
  }
  const prefix = arg('prefix') ?? '';
  const sentry = arg('sentry');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const assets = `https://${prefix}assets.${domain}`;
  const site = prefix ? `${prefix.replace(/-$/, '')}.${domain}` : domain;
  for (const [app, api] of [['web', `https://${prefix}api.${domain}`], ['card', `https://${prefix}api.${domain}`], ['admin', `https://${prefix}admin-api.${domain}`], ['site', `https://${prefix}api.${domain}`]]) {
    const file = join(root, 'apps', app, 'vercel.json');
    const extra = app === 'site' ? { host: site, noindex: !!prefix } : {};
    writeFileSync(file, JSON.stringify(vercelConfig(app, { api, assets, ...(sentry ? { sentry } : {}), ...extra }), null, 2) + '\n');
    console.log(`wrote ${file}`);
  }
}
