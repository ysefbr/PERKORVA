import { describe, expect, it } from 'vitest';
import { shellMode } from '../src/app/shell-mode.js';

const at = (path: string, status: string, role = 'owner') => shellMode(path, 'demo', status, role);

describe('shellMode', () => {
  it('setup pages hide the menu', () => {
    expect(at('/t/demo/onboarding', 'pending')).toEqual({ hideNav: true, toOnboarding: false });
    expect(at('/t/demo/onboarding/loyalty', 'trial')).toEqual({ hideNav: true, toOnboarding: false });
  });
  it('billing keeps the menu for a running business (trial, active, past due)', () => {
    expect(at('/t/demo/billing', 'trial').hideNav).toBe(false);
    expect(at('/t/demo/billing', 'active').hideNav).toBe(false);
    expect(at('/t/demo/billing/invoices', 'past_due').hideNav).toBe(false);
  });
  it('billing during setup (pending) hides the menu and stays reachable', () => {
    expect(at('/t/demo/billing', 'pending')).toEqual({ hideNav: true, toOnboarding: false });
  });
  it('a pending owner anywhere else is sent to setup; staff are not', () => {
    expect(at('/t/demo/customers', 'pending').toOnboarding).toBe(true);
    expect(at('/t/demo/customers', 'pending', 'staff').toOnboarding).toBe(false);
    expect(at('/t/demo', 'active')).toEqual({ hideNav: false, toOnboarding: false });
  });
  it('does not treat a lookalike path as billing', () => {
    expect(at('/t/demo/billingx', 'pending').toOnboarding).toBe(true);
  });
});
