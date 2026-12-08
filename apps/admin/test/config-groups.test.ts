import { describe, expect, it } from 'vitest';
import { groupConfig } from '../src/lib/config-groups.js';

const items = [
  { key: 'wallet.apple.enabled' },
  { key: 'billing.grace_days' },
  { key: 'billing.tax_rules' },
  { key: 'lifecycle.pending_timeout_days' },
  { key: 'trial.default_days' },
];
const help = (key: string) => (key === 'billing.grace_days' ? 'Days of grace after an unpaid invoice' : '');

describe('groupConfig (A-13 configuration)', () => {
  it('groups keys by their first part, groups and keys in alphabetical order', () => {
    expect(groupConfig(items, '', help).map((g) => [g.group, g.items.map((i) => i.key)])).toEqual([
      ['billing', ['billing.grace_days', 'billing.tax_rules']],
      ['lifecycle', ['lifecycle.pending_timeout_days']],
      ['trial', ['trial.default_days']],
      ['wallet', ['wallet.apple.enabled']],
    ]);
  });
  it('search matches the key or its description, ignoring case, and drops empty groups', () => {
    expect(groupConfig(items, 'TAX', help).map((g) => g.items.map((i) => i.key))).toEqual([['billing.tax_rules']]);
    expect(groupConfig(items, 'grace after', help).map((g) => g.items.map((i) => i.key))).toEqual([['billing.grace_days']]);
    expect(groupConfig(items, 'nothing like this', help)).toEqual([]);
  });
});
