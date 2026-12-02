import { describe, expect, it } from 'vitest';
import { formatMillimes, MAX_MILLIMES, parseMillimes } from '../src/money.js';

describe('parseMillimes (plan §11.16)', () => {
  it.each([
    ['145.500', 145_500],
    ['145.5', 145_500],
    ['145.05', 145_050],
    ['145', 145_000],
    ['0', 0],
    ['0.001', 1],
    ['999999999.999', MAX_MILLIMES],
  ])('parses decimal string %s → %d millimes', (input, expected) => {
    expect(parseMillimes(input)).toEqual({ ok: true, value: expected });
  });

  it('accepts integer millimes unchanged', () => {
    expect(parseMillimes(145_500)).toEqual({ ok: true, value: 145_500 });
    expect(parseMillimes(0)).toEqual({ ok: true, value: 0 });
  });

  it.each(['145.5001', '1e3', '1,5', ' 1', '1 ', '', '.5', '5.', '+5', '0x10', 'abc', '١٤٥'])(
    'rejects malformed string %j',
    (input) => {
      expect(parseMillimes(input)).toEqual({ ok: false, reason: 'format' });
    },
  );

  it('rejects negatives', () => {
    expect(parseMillimes('-1')).toEqual({ ok: false, reason: 'negative' });
    expect(parseMillimes(-1)).toEqual({ ok: false, reason: 'negative' });
  });

  it('rejects non-integer and unsafe numbers (no floats for money)', () => {
    expect(parseMillimes(145.5)).toEqual({ ok: false, reason: 'not_integer' });
    expect(parseMillimes(Number.MAX_SAFE_INTEGER + 1)).toEqual({ ok: false, reason: 'not_integer' });
    expect(parseMillimes(Number.NaN)).toEqual({ ok: false, reason: 'not_integer' });
  });

  it('rejects amounts above the maximum', () => {
    expect(parseMillimes(MAX_MILLIMES + 1)).toEqual({ ok: false, reason: 'too_large' });
  });

  it('never produces float artefacts (0.1 + 0.2 style)', () => {
    expect(parseMillimes('0.3')).toEqual({ ok: true, value: 300 });
    expect(parseMillimes('1.005')).toEqual({ ok: true, value: 1005 });
  });
});

describe('formatMillimes', () => {
  it('formats with 3 decimals using locale separators', () => {
    expect(formatMillimes(145_500, 'en')).toBe('145.500 TND');
    expect(formatMillimes(1_234_567_005, 'en')).toBe('1,234,567.005 TND');
    expect(formatMillimes(5, 'en')).toBe('0.005 TND');
  });

  it('uses the French decimal comma', () => {
    expect(formatMillimes(145_500, 'fr')).toMatch(/^145,500 TND$/);
  });

  it('rejects non-integers', () => {
    expect(() => formatMillimes(1.5, 'en')).toThrow(RangeError);
  });
});
