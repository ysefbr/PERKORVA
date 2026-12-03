import type { TFunction } from 'i18next';
// The money subpath keeps zod (in the contracts index) out of the card bundle.
import { formatMillimes } from '@lp/contracts/money';
import type { CardData } from './api.js';

/**
 * Card wording (plan §23.1, §11.17): threshold progress only — "5 of 8 washes", "3 more washes to:
 * Free wash" — never a balance, a catalogue or "spend your points". Values come from the API; this
 * file only chooses words.
 */
const unit = (n: number, singular: string, plural: string) => (n === 1 ? singular : plural);

/** "5 of 8 washes" — the ProgressDisplay label. */
export function progressLabel(t: TFunction, p: NonNullable<CardData['progress']>): string {
  return t('card.progressOf', { earned: p.earnedPoints, required: p.requiredPoints, unit: unit(p.requiredPoints, p.unitLabelSingular, p.unitLabelPlural) });
}

/** C-01 progress text by model: what is left and, for spend programs, how points are earned. */
export function remainingText(t: TFunction, locale: string, card: CardData): string | null {
  const p = card.progress;
  const r = card.program.rules;
  if (!p || !card.nextRewardText) return null;
  const base = t('card.remaining', { remaining: p.remaining, unit: unit(p.remaining, p.unitLabelSingular, p.unitLabelPlural), reward: card.nextRewardText });
  if (card.program.earningModel === 'per_amount' && r?.amountUnitMinor && r.pointsPerAmountUnit) {
    return `${base} · ${t('card.earnRate', { points: r.pointsPerAmountUnit, unit: unit(r.pointsPerAmountUnit, r.unitLabelSingular, r.unitLabelPlural), amount: formatMillimes(r.amountUnitMinor, locale, r.currency) })}`;
  }
  return base;
}

/** C-05 program rules in plain words, generated from the current version. */
export function rulesText(t: TFunction, locale: string, card: CardData): string[] {
  const r = card.program.rules;
  if (!r) return [];
  const lines: string[] = [];
  if (card.program.earningModel === 'per_visit' && r.pointsPerVisit) {
    lines.push(t('rules.perVisit', { points: r.pointsPerVisit, unit: unit(r.pointsPerVisit, r.unitLabelSingular, r.unitLabelPlural) }));
  } else if (card.program.earningModel === 'per_service') {
    lines.push(t('rules.perService', { unit: r.unitLabelPlural }));
  } else if (card.program.earningModel === 'per_amount' && r.amountUnitMinor && r.pointsPerAmountUnit) {
    lines.push(t('rules.perAmount', { points: r.pointsPerAmountUnit, unit: unit(r.pointsPerAmountUnit, r.unitLabelSingular, r.unitLabelPlural), amount: formatMillimes(r.amountUnitMinor, locale, r.currency) }));
  }
  lines.push(t('rules.threshold', { required: r.requiredPoints, unit: unit(r.requiredPoints, r.unitLabelSingular, r.unitLabelPlural), reward: r.rewardText }));
  lines.push(r.rewardValidityDays ? t('rules.validity', { days: r.rewardValidityDays }) : t('rules.noExpiry'));
  return lines;
}

export const formatAmount = (minor: number, locale: string, currency: string) => formatMillimes(minor, locale, currency);
