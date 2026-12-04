import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { headersForPath, SITE_THEME_SCRIPT } from '../../../scripts/security-headers.mjs';

/**
 * Checks on the BUILT site (P15.9): internal links resolve, JavaScript on Home ≤ 50 KB gzip and no code
 * from the other apps, every page has lang/dir, canonical and hreflang, JSON-LD parses, nothing sets a
 * cookie. CI runs it after `npm run build` (REQUIRE_DIST=1); without a build it is skipped locally.
 */
const dist = join(import.meta.dirname, '..', 'dist');
const built = existsSync(join(dist, 'fr', 'index.html'));
if (process.env.REQUIRE_DIST && !built) throw new Error('site not built');
const d = built ? describe : describe.skip;

function pages(dir = dist): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? pages(p) : n.endsWith('.html') ? [p] : [];
  });
}
const exists = (url: string) => {
  const path = url.split(/[?#]/)[0]!;
  const file = path.endsWith('/') ? join(dist, path, 'index.html') : join(dist, path);
  return existsSync(file);
};

d('built site', () => {
  const all = built ? pages() : [];

  it('every internal link and asset resolves', () => {
    const broken: string[] = [];
    for (const f of all) {
      const html = readFileSync(f, 'utf8');
      for (const m of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) if (!exists(m[1]!)) broken.push(`${relative(dist, f)} → ${m[1]}`);
    }
    expect(broken).toEqual([]);
  });

  it('JavaScript loaded by Home is ≤ 50 KB gzip and contains no code of the other apps', () => {
    const html = readFileSync(join(dist, 'fr', 'index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script type="module" src="\/([^"]+)"/g)].map((m) => m[1]!);
    expect(scripts.length).toBe(1);
    const src = readFileSync(join(dist, scripts[0]!));
    // Static imports of the entry are loaded too; dynamic ones (Sentry when configured) are not.
    const staticImports = [...src.toString().matchAll(/^import\s*["'][^"']+["']|from\s*["']\.\/([^"']+)["']/gm)].map((m) => m[1]).filter(Boolean) as string[];
    const total = [src, ...staticImports.map((i) => readFileSync(join(dist, 'assets', i)))].reduce((n, b) => n + gzipSync(b).length, 0);
    expect(total).toBeLessThanOrEqual(50 * 1024);
    expect(src.toString()).not.toMatch(/react-dom|__lpShowQr|useTranslation/);
  });

  it('every page has lang/dir, a canonical URL and hreflang alternates; JSON-LD parses', () => {
    for (const f of all.filter((x) => relative(dist, x) !== 'index.html')) {
      const html = readFileSync(f, 'utf8');
      const rel = relative(dist, f);
      expect(html, rel).toMatch(/<html lang="(fr|ar|en)" dir="(ltr|rtl)"/);
      if (/^ar[\\/]/.test(rel)) expect(html, rel).toContain('dir="rtl"');
      expect(html, rel).toContain('rel="canonical"');
      for (const l of ['fr', 'ar', 'en', 'x-default']) expect(html, rel).toContain(`hrefLang="${l}"`);
      for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) expect(() => JSON.parse(m[1]!), rel).not.toThrow();
    }
  });

  it('the only inline script is the theme script, and the CSP allows it by hash', () => {
    const csp = headersForPath('site', { api: 'http://localhost:3000' }, '/')['Content-Security-Policy']!;
    const hash = `'sha256-${createHash('sha256').update(SITE_THEME_SCRIPT).digest('base64')}'`;
    expect(csp).toContain(hash);
    expect(csp).not.toContain('unsafe-inline');
    for (const f of all.filter((x) => relative(dist, x) !== 'index.html')) {
      const inline = [...readFileSync(f, 'utf8').matchAll(/<script>(.*?)<\/script>/g)].map((m) => m[1]);
      expect(inline, relative(dist, f)).toEqual([SITE_THEME_SCRIPT]);
    }
  });

  it('nothing sets a cookie, and Home has Organization, SoftwareApplication and FAQPage data', () => {
    const js = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(dist, 'assets', f), 'utf8'));
    expect(js.filter((s) => /document\.cookie\s*=/.test(s))).toEqual([]);
    const home = readFileSync(join(dist, 'en', 'index.html'), 'utf8');
    for (const t of ['Organization', 'SoftwareApplication', 'FAQPage']) expect(home).toContain(`"@type":"${t}"`);
    expect(readFileSync(join(dist, 'sitemap.xml'), 'utf8')).toContain('hreflang="x-default"');
  });
});
