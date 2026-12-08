import { describe, expect, it } from 'vitest';
import { axisLabels, customerCtaKey, unitLabel } from '../src/features/home/display.js';

describe('axisLabels (visits chart, one label a week)', () => {
  it('labels every 7th day and the last day, anchoring the edges so nothing is clipped', () => {
    expect(axisLabels(15)).toEqual([
      { index: 0, anchor: 'start' },
      { index: 7, anchor: 'middle' },
      { index: 14, anchor: 'end' },
    ]);
  });
  it('drops a weekly label too close to the last one (30 days: 28 would collide with 29)', () => {
    expect(axisLabels(30).map((l) => l.index)).toEqual([0, 7, 14, 21, 29]);
  });
  it('one day gets one label; no days get none', () => {
    expect(axisLabels(1)).toEqual([{ index: 0, anchor: 'start' }]);
    expect(axisLabels(0)).toEqual([]);
  });
});

describe('unitLabel', () => {
  it('uses the singular for exactly one, the plural otherwise', () => {
    expect(unitLabel(1, 'wash', 'washes')).toBe('wash');
    expect(unitLabel(0, 'wash', 'washes')).toBe('washes');
    expect(unitLabel(3, 'wash', 'washes')).toBe('washes');
  });
  it('falls back to the plural when there is no singular, and to the fallback when there is neither', () => {
    expect(unitLabel(1, null, 'washes')).toBe('washes');
    expect(unitLabel(2, null, null, 'points')).toBe('points');
  });
});

describe('customerCtaKey', () => {
  it('asks for the first customer only while there are none', () => {
    expect(customerCtaKey(0)).toBe('home.nextCustomer');
    expect(customerCtaKey(4)).toBe('home.addCustomer');
    expect(customerCtaKey(undefined)).toBe('home.addCustomer');
  });
});
