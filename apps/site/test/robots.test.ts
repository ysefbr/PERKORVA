import { describe, expect, it } from 'vitest';
import { PREVIEW_BOTS, robotsTxt } from '../src/robots.js';

/** Minimal robots.txt reader: the rules of the group that names `ua`, else the `*` group. */
function allowed(txt: string, ua: string, path: string): boolean {
  const groups: { agents: string[]; rules: [string, string][] }[] = [];
  let open = false;
  for (const line of txt.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const [k, ...v] = line.split(':');
    const key = k!.toLowerCase();
    const val = v.join(':').trim();
    if (key === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(val.toLowerCase());
      open = true;
    } else if (key === 'allow' || key === 'disallow') {
      groups.at(-1)!.rules.push([key, val]);
      open = false;
    }
  }
  const g = groups.find((x) => x.agents.some((a) => a !== '*' && ua.toLowerCase().startsWith(a))) ?? groups.find((x) => x.agents.includes('*'));
  const hit = g?.rules.filter(([, p]) => p && path.startsWith(p)).sort((a, b) => b[1].length - a[1].length)[0];
  return !hit || hit[0] === 'allow';
}

describe('robots.txt', () => {
  it('production allows everyone and points to the sitemap', () => {
    const txt = robotsTxt({ indexable: true, siteUrl: 'https://perkorva.tn' });
    expect(allowed(txt, 'Googlebot', '/fr/')).toBe(true);
    expect(txt).toContain('Sitemap: https://perkorva.tn/sitemap.xml');
  });

  it('staging keeps search engines out but lets link-preview bots fetch pages and share images', () => {
    const txt = robotsTxt({ indexable: false, siteUrl: 'https://perkorva-site.vercel.app' });
    for (const ua of ['Googlebot', 'Bingbot', 'GPTBot']) expect(allowed(txt, ua, '/fr/'), ua).toBe(false);
    for (const ua of ['Twitterbot/1.0', 'facebookexternalhit/1.1', 'LinkedInBot/1.0', 'Slackbot-LinkExpanding 1.0', 'Discordbot/2.0', 'WhatsApp/2.23', 'TelegramBot (like TwitterBot)']) {
      expect(allowed(txt, ua, '/fr/'), ua).toBe(true);
      expect(allowed(txt, ua, '/og/fr.png'), ua).toBe(true);
    }
    expect(txt).not.toContain('Sitemap:');
    expect(PREVIEW_BOTS.length).toBeGreaterThan(0);
  });
});
