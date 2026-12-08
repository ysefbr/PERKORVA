import { describe, expect, it } from 'vitest';
import { billingActions, defaultPlanChoice } from '../src/features/billing/plan.js';

describe('billingActions (ADR 0023)', () => {
  it('during the Trial plan: choose a plan, no plan change', () => {
    expect(billingActions({ status: 'trialing', planCode: 'trial', openInvoices: 0 })).toEqual({ choosePlan: true, changePlan: false });
  });
  it('after the Trial plan ended (overdue or suspended) with nothing to pay: still choose a plan', () => {
    expect(billingActions({ status: 'past_due', planCode: 'trial', openInvoices: 0 })).toEqual({ choosePlan: true, changePlan: false });
    expect(billingActions({ status: 'suspended', planCode: 'trial', openInvoices: 0 })).toEqual({ choosePlan: true, changePlan: false });
  });
  it('an open invoice is paid first', () => {
    expect(billingActions({ status: 'past_due', planCode: 'trial', openInvoices: 1 }).choosePlan).toBe(false);
    expect(billingActions({ status: 'trialing', planCode: 'pro', openInvoices: 1 }).choosePlan).toBe(false);
  });
  it('a paid plan keeps the usual rules', () => {
    expect(billingActions({ status: 'active', planCode: 'pro', openInvoices: 0 })).toEqual({ choosePlan: false, changePlan: true });
    expect(billingActions({ status: 'past_due', planCode: 'pro', openInvoices: 0 })).toEqual({ choosePlan: false, changePlan: false });
    expect(billingActions({ status: 'cancelled', planCode: 'pro', openInvoices: 0 }).choosePlan).toBe(true);
    expect(billingActions(null)).toEqual({ choosePlan: true, changePlan: false });
  });
});

describe('defaultPlanChoice', () => {
  it('offers Pro (what the trial included) instead of the Trial plan, otherwise keeps the current plan', () => {
    expect(defaultPlanChoice('trial')).toBe('pro');
    expect(defaultPlanChoice(undefined)).toBe('pro');
    expect(defaultPlanChoice('starter')).toBe('starter');
  });
  it('prefers the plan chosen on the website (sign-up hint) while on the Trial plan', () => {
    expect(defaultPlanChoice('trial', 'starter')).toBe('starter');
    expect(defaultPlanChoice('trial', 'trial')).toBe('pro');
    expect(defaultPlanChoice('business', 'starter')).toBe('business');
  });
});
