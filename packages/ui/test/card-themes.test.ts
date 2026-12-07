import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CARD_THEMES } from '@lp/contracts';
import { CARD_THEME_SPECS, cardBodyColors, LoyaltyCardShell, resolveCardTheme, ThemePreviewThumb } from '../src/card-themes.js';

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const GENERAL_IDS = ['kraft-punch', 'zellige', 'awning', 'chalkboard', 'bauhaus', 'riso', 'receipt', 'deco-arch', 'terrazzo'];
const IDS = CARD_THEME_SPECS.map((t) => t.id);

const shell = (colors: Parameters<typeof resolveCardTheme>[0], progress = { earned: 3, required: 8, label: '3 / 8' }) =>
  renderToStaticMarkup(
    createElement(LoyaltyCardShell, {
      businessName: 'Salon Yasmine',
      categoryName: 'Barber',
      iconKey: 'scissors',
      colors: colors ?? null,
      memberCodeLabel: 'Member code',
      memberCode: 'PK-4082',
      progress,
    }),
  );

describe('card themes', () => {
  it('ui and contracts theme lists are identical', () => {
    expect(CARD_THEME_SPECS).toEqual(CARD_THEMES.map((t) => ({ ...t })));
  });

  it('General themes keep their ADR 0020 ids and map to their own layout', () => {
    const general = CARD_THEME_SPECS.filter((t) => t.category === 'general');
    expect(general.map((t) => t.id)).toEqual(GENERAL_IDS);
    expect(general.map((t) => t.layout)).toEqual(['kraft', 'tile-band', 'awning', 'chalkboard', 'bauhaus', 'riso', 'receipt', 'deco-arch', 'terrazzo']);
  });

  it('an unknown saved theme id falls back to the default theme', () => {
    expect(resolveCardTheme({ themeId: 'no-such-theme' }).id).toBe('receipt');
  });

  it('resolves a theme id saved before the redesign to its replacement', () => {
    expect(resolveCardTheme({ themeId: 'arctic-minimal' }).id).toBe('receipt');
    expect(resolveCardTheme({ themeId: 'midnight-gold' }).id).toBe('deco-arch');
  });

  it('keeps a business’s own colours when its saved theme is a legacy one', () => {
    const t = resolveCardTheme({ themeId: 'midnight-gold', primaryColor: '#11151E', foregroundColor: '#FAF9F5', labelColor: '#F5B841' });
    expect(t.primaryColor).toBe('#11151E');
    expect(t.stampShape).toBe('fan');
  });

  it('falls back to the receipt theme when nothing is saved', () => {
    expect(resolveCardTheme(null).id).toBe('receipt');
  });

  const customPalettes = [
    { primaryColor: '#11151E', foregroundColor: '#FAF9F5', labelColor: '#F5B841' },
    { primaryColor: '#FFFFFF', foregroundColor: '#000000', labelColor: '#1D4ED8' },
    { primaryColor: '#B4232C', foregroundColor: '#FFFFFF', labelColor: '#FFFFFF' },
    { primaryColor: '#6EE7B7', foregroundColor: '#022C22', labelColor: '#022C22' },
    { primaryColor: '#B3261E', foregroundColor: '#FFFFFF', labelColor: '#FFFFFF' },
  ];

  it.each(IDS)('keeps body text and accent readable (≥ 4.5:1) on %s, for its own and custom colours', (id) => {
    const preset = CARD_THEME_SPECS.find((t) => t.id === id)!;
    for (const colors of [preset, ...customPalettes]) {
      const body = cardBodyColors(resolveCardTheme({ themeId: id, ...colors }));
      expect(contrast(body.background, body.ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(body.background, body.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(IDS)('renders the %s card with its own layout marker', (id) => {
    const html = shell({ themeId: id });
    expect(html).toContain(`data-card-theme="${id}"`);
    expect(html).toContain('PK-4082');
  });

  it.each(IDS)('draws no text in the %s artwork', (id) => {
    const html = renderToStaticMarkup(
      createElement(LoyaltyCardShell, { businessName: 'N', iconKey: 'scissors', colors: { themeId: id }, memberCodeLabel: 'L', memberCode: 'C', progress: { earned: 3, required: 8, label: 'P' } }),
    );
    expect(html.replace(/<[^>]+>/g, '')).toBe('NLCP');
  });

  it('draws chalkboard progress as tally groups of five', () => {
    const html = shell({ themeId: 'chalkboard' }, { earned: 7, required: 10, label: '7 / 10' });
    expect(html.match(/data-tally-group/g)).toHaveLength(2);
  });

  it('marks the saved theme’s thumbnail as current', () => {
    const theme = CARD_THEME_SPECS[0]!;
    const html = renderToStaticMarkup(createElement(ThemePreviewThumb, { theme, selected: false, onClick: () => {}, currentLabel: 'Current' }));
    expect(html).toContain('Current');
    expect(renderToStaticMarkup(createElement(ThemePreviewThumb, { theme, selected: false, onClick: () => {} }))).not.toContain('Current');
  });

  it('renders a preview thumbnail for every theme', () => {
    for (const theme of CARD_THEME_SPECS) {
      const html = renderToStaticMarkup(createElement(ThemePreviewThumb, { theme, selected: false, onClick: () => {} }));
      expect(html).toContain(`data-card-theme="${theme.id}"`);
    }
  });
});
