import i18next, { type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { resources } from '../src/i18n.js';
import type { CardData } from '../src/lib/api.js';
import { progressLabel, remainingText, rulesText } from '../src/lib/text.js';
import { match } from '../src/router.js';

/** C-01 progress text by model and C-05 plain-words rules, in fr / ar / en. */
let tr: Record<string, TFunction>;
beforeAll(async () => {
  tr = {};
  for (const lng of ['fr', 'ar', 'en'] as const) {
    const i = i18next.createInstance();
    await i.init({ lng, resources, interpolation: { escapeValue: false } });
    tr[lng] = i.t;
  }
});

const perVisit = {
  program: { status: 'active', earningModel: 'per_visit', rules: { requiredPoints: 8, unitLabelSingular: 'wash', unitLabelPlural: 'washes', rewardText: 'Free Exterior wash', pointsPerVisit: 1, amountUnitMinor: null, pointsPerAmountUnit: null, rewardValidityDays: 60, currency: 'TND' } },
  progress: { earnedPoints: 5, requiredPoints: 8, remaining: 3, unitLabelSingular: 'wash', unitLabelPlural: 'washes' },
  nextRewardText: 'Free Exterior wash',
} as unknown as CardData;

const perAmount = {
  program: { status: 'active', earningModel: 'per_amount', rules: { requiredPoints: 200, unitLabelSingular: 'point', unitLabelPlural: 'points', rewardText: '20.000 TND off', pointsPerVisit: null, amountUnitMinor: 1000, pointsPerAmountUnit: 1, rewardValidityDays: null, currency: 'TND' } },
  progress: { earnedPoints: 140, requiredPoints: 200, remaining: 60, unitLabelSingular: 'point', unitLabelPlural: 'points' },
  nextRewardText: '20.000 TND off',
} as unknown as CardData;

describe('card wording', () => {
  it('per visit: "5 of 8 washes", "3 more washes to: …", rules with validity', () => {
    expect(progressLabel(tr.en!, perVisit.progress!)).toBe('5 of 8 washes');
    expect(remainingText(tr.en!, 'en', perVisit)).toBe('3 more washes to: Free Exterior wash');
    expect(rulesText(tr.en!, 'en', perVisit)).toEqual(['Earn 1 wash per visit.', '8 washes = Free Exterior wash.', 'Rewards valid 60 days.']);
  });
  it('per amount adds the earn rate; rewards without expiry say so', () => {
    expect(remainingText(tr.en!, 'en', perAmount)).toBe('60 more points to: 20.000 TND off · you earn 1 point per 1.000 TND');
    expect(rulesText(tr.en!, 'en', perAmount)).toEqual(['Earn 1 point per 1.000 TND.', '200 points = 20.000 TND off.', 'Rewards don’t expire.']);
  });
  it('French and Arabic use the same values', () => {
    expect(remainingText(tr.fr!, 'fr', perVisit)).toBe('Encore 3 washes avant : Free Exterior wash');
    expect(progressLabel(tr.ar!, perVisit.progress!)).toBe('5 من 8 washes');
  });
});

describe('router', () => {
  it('matches card paths and decodes parameters', () => {
    expect(match('/c/:token', '/c/ct1_x')).toEqual({ token: 'ct1_x' });
    expect(match('/c/:token/:section', '/c/ct1_x/info/')).toEqual({ token: 'ct1_x', section: 'info' });
    expect(match('/c/:token', '/c/ct1_x/info')).toBeNull();
    expect(match('/j/:slug', '/j/salon%20ali')).toEqual({ slug: 'salon ali' });
  });
});
