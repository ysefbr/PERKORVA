import { describe, expect, it } from 'vitest';
import { statusTone } from '../src/lib/status-tone.js';

describe('statusTone', () => {
  it('a business on trial is not the same grey as an archived one', () => {
    expect(statusTone('trial')).toBe('brand');
    expect(statusTone('archived')).toBe('neutral');
    expect(statusTone('trial')).not.toBe(statusTone('archived'));
  });
  it('keeps the subscription and invoice tones', () => {
    expect(statusTone('trialing')).toBe('brand');
    expect(statusTone('active')).toBe('success');
    expect(statusTone('past_due')).toBe('warning');
    expect(statusTone('suspended')).toBe('danger');
  });
});
