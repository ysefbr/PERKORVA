import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resources } from '../src/i18n.js';

/**
 * Forbidden-terms check (§28 P7, §11.17, §21.1). Customer-facing strings never speak of a points
 * balance, a catalogue or spending points (threshold rewards only), and never use industry terms
 * (the card is identical for every category; business-specific words come from the API).
 * Applied to the card's strings, the dashboard's strings and the built card bundle when present.
 */
const THRESHOLD_ONLY = [/\bbalance\b/i, /\bsolde\b/i, /رصيد/, /\bcatalog(ue)?\b/i, /كتالوج/, /spend your points/i, /dépensez vos points/i, /اصرف نقاط/];
const INDUSTRY = [/\bbarber/i, /\bhaircut/i, /\bcoiffure\b/i, /\bcar ?wash\b/i, /\blavage\b/i, /\bspa\b/i, /\bmassage\b/i, /\bmanucure\b/i, /\bfitness\b/i, /\bgym\b/i, /حلاق/, /غسيل/];

function strings(obj: unknown, path = ''): [string, string][] {
  if (typeof obj === 'string') return [[path, obj]];
  if (obj && typeof obj === 'object') return Object.entries(obj).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

const hits = (pairs: [string, string][], patterns: RegExp[]) => pairs.filter(([, s]) => patterns.some((p) => p.test(s))).map(([k, s]) => `${k}: ${s}`);

describe('forbidden terms', () => {
  it('card strings (fr, ar, en)', () => {
    const all = strings(resources);
    expect(hits(all, THRESHOLD_ONLY)).toEqual([]);
    expect(hits(all, INDUSTRY)).toEqual([]);
  });

  it('dashboard strings (fr, ar, en)', async () => {
    const dir = join(import.meta.dirname, '../../web/src/locales');
    for (const lang of ['fr', 'ar', 'en']) {
      const mod = (await import(join(dir, `${lang}.ts`))) as Record<string, unknown>;
      const all = strings(mod[lang], lang);
      expect(hits(all, THRESHOLD_ONLY)).toEqual([]);
      expect(hits(all, INDUSTRY)).toEqual([]);
    }
  });

  it('built card bundle (when built)', () => {
    const dir = join(import.meta.dirname, '../dist/assets');
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect(THRESHOLD_ONLY.filter((p) => p.test(src)).map(String), f).toEqual([]);
    }
  });
});
