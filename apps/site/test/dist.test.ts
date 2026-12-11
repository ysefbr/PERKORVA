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
// SITE_DIST: check a build copied elsewhere (e.g. while `npm run dev` keeps rebuilding dist/).
const dist = process.env.SITE_DIST ?? join(import.meta.dirname, '..', 'dist');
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

  it('404 and pending legal pages are noindex and left out of the sitemap; every other page is in it', () => {
    const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
    const locs = new Set([...sitemap.matchAll(/<loc>[^<]*?\/((?:fr|ar|en)\/[^<]*)<\/loc>/g)].map((m) => m[1]!));
    for (const f of all.filter((x) => /^(fr|ar|en)[\\/]/.test(relative(dist, x)))) {
      const rel = relative(dist, f).replace(/\\/g, '/').replace(/index\.html$/, '');
      const html = readFileSync(f, 'utf8');
      const hidden = /^(fr|ar|en)\/(404|legal)\//.test(rel);
      if (hidden) expect(html, rel).toMatch(/<meta name="robots" content="noindex/);
      // Only production builds are indexable; staging marks everything noindex, nofollow.
      if (html.includes('data-env="production"')) expect(locs.has(rel), rel).toBe(!hidden);
    }
  });

  it('every page has a share image per locale (P15.6) and the logo exists', () => {
    expect(existsSync(join(dist, 'logo.png'))).toBe(true);
    for (const f of all.filter((x) => relative(dist, x) !== 'index.html')) {
      const html = readFileSync(f, 'utf8');
      const m = html.match(/<meta property="og:image" content="https?:\/\/[^/]+(\/og\/(fr|ar|en)\.png)"/);
      expect(m, relative(dist, f)).not.toBeNull();
      expect(existsSync(join(dist, m![1]!)), m![1]).toBe(true);
      expect(html).toContain('name="twitter:card" content="summary_large_image"');
    }
  });

  it('one theme-color, light (the theme island switches it for dark)', () => {
    for (const f of all.filter((x) => relative(dist, x) !== 'index.html')) {
      const metas = [...readFileSync(f, 'utf8').matchAll(/<meta name="theme-color"[^>]*>/g)].map((m) => m[0]);
      expect(metas, relative(dist, f)).toEqual(['<meta name="theme-color" content="#f5f5f5"/>']);
    }
  });

  it('the footer links every language to the same page', () => {
    const footer = readFileSync(join(dist, 'en', 'pricing', 'index.html'), 'utf8').split('<footer')[1]!;
    expect(footer).toMatch(/<a[^>]*href="\/fr\/pricing\/"[^>]*hrefLang="fr"/);
    expect(footer).toMatch(/<a[^>]*href="\/ar\/pricing\/"[^>]*hrefLang="ar"/);
    expect(footer).toMatch(/<a[^>]*href="\/en\/pricing\/"[^>]*aria-current="true"/);
  });

  it('no page has a style attribute (CSP style-src self)', () => {
    for (const f of all) expect(readFileSync(f, 'utf8'), relative(dist, f)).not.toMatch(/\sstyle="/);
  });

  const home = (l = 'en') => readFileSync(join(dist, l, 'index.html'), 'utf8');

  it('Home has a pausable marquee whose button is outside the decorative band', () => {
    const html = home();
    const button = html.match(/<button[^>]*data-island="marquee"[^>]*>/)?.[0];
    expect(button).toBeDefined();
    expect(button).toContain('aria-pressed="false"');
    const band = html.slice(html.indexOf('marquee-band'), html.indexOf('data-island="marquee"'));
    expect(band).toContain('</ul></div></div>');
  });

  it('the switch section pairs every benefit with its "before" line', () => {
    const html = home();
    for (const s of ['Why switch', 'Lost in a wallet', 'Stamps anyone can copy', 'No idea who comes back', 'No app', 'Simple at the counter', 'Your data is yours']) expect(html).toContain(s);
  });

  it('the story is a night chapter, with blend strips flattened in dark theme', () => {
    expect(home()).toMatch(/<section[^>]*aria-labelledby="steps"[^>]*class="[^"]*\bnight\b/);
    const css = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dist, 'assets', f), 'utf8')).join('');
    expect(css).toMatch(/html\[data-theme=["']?dark["']?\]\s*\.blend-in/);
  });

  it('Home shows the owner section and no empty quotes section', () => {
    const html = home();
    expect(html).toContain('Everything you need behind the counter');
    expect(html).not.toContain('What businesses say');
    expect(html).toContain('href="/en/contact/"');
  });

  it('Home has a sticky sign-up bar hidden until JavaScript shows it', () => {
    expect(home()).toMatch(/<div[^>]*data-island="sticky-cta"[^>]*\shidden(=""|\s|>)/);
  });

  it('colour swatches are a labelled radiogroup', () => {
    const group = home().match(/<div[^>]*data-island="swatches"[^>]*>([\s\S]*?)<\/div>/);
    expect(group?.[0]).toMatch(/role="radiogroup"/);
    expect(group?.[0]).toMatch(/aria-label="Card colour"/);
    expect(group?.[1]?.match(/role="radio"/g)).toHaveLength(4);
  });

  it('the final CTA is a night chapter', () => {
    expect(home()).toMatch(/<section[^>]*data-cta-band=""[^>]*class="[^"]*\bnight\b/);
  });

  it('category pages are not near-duplicates of each other', () => {
    const dir = join(dist, 'en', 'businesses');
    const text = (slug: string) => readFileSync(join(dir, slug, 'index.html'), 'utf8').split('<main')[1]!.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean);
    const slugs = readdirSync(dir);
    const shingles = (w: string[]) => new Set(w.slice(0, -4).map((_, i) => w.slice(i, i + 5).join(' ')));
    for (const a of slugs)
      for (const b of slugs) {
        if (a >= b) continue;
        const [x, y] = [shingles(text(a)), shingles(text(b))];
        const shared = [...x].filter((s) => y.has(s)).length / Math.min(x.size, y.size);
        expect(shared, `${a} vs ${b}`).toBeLessThan(0.8);
      }
  });
});
