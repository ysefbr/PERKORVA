import { describe, expect, it } from 'vitest';
import { nextStep, prevStep, stepperIndex, VISIBLE_STEPS, type OnboardingState } from '../src/onboarding/flow.js';

const state = (status: string, done: string[], paymentPending = false): OnboardingState => ({
  status,
  paymentPending,
  checklist: ['category', 'business', 'business_details', 'services', 'plan', 'loyalty', 'team', 'activate'].map((key) => ({ key, done: done.includes(key) })),
});

describe('nextStep (resume)', () => {
  it('skips the optional address step: a new business resumes at services', () => {
    expect(nextStep(state('pending', ['category', 'business']))).toBe('services');
  });
  it('pending with services resumes at the plan, also while a payment is waiting', () => {
    expect(nextStep(state('pending', ['services']))).toBe('plan');
    expect(nextStep(state('pending', ['services'], true))).toBe('plan');
  });
  it('after the trial or payment: loyalty, then team, then finish', () => {
    expect(nextStep(state('trial', ['services', 'plan']))).toBe('loyalty');
    expect(nextStep(state('active', ['services', 'plan', 'loyalty']))).toBe('team');
    expect(nextStep(state('trial', ['services', 'plan', 'loyalty', 'team']))).toBe('finish');
    expect(nextStep(state('trial', ['services', 'plan', 'loyalty', 'activate']))).toBe('finish');
  });
});

describe('prevStep (Back)', () => {
  it('business goes back to the category list; details has nothing before it (the business already exists)', () => {
    expect(prevStep('business', 'pending')).toBe('category');
    expect(prevStep('category', 'pending')).toBeNull();
    expect(prevStep('details', 'pending')).toBeNull();
  });
  it('while pending: services → details, plan → services', () => {
    expect(prevStep('services', 'pending')).toBe('details');
    expect(prevStep('plan', 'pending')).toBe('services');
  });
  it('once the trial started, services and plan are locked: loyalty goes back to details', () => {
    expect(prevStep('loyalty', 'trial')).toBe('details');
    expect(prevStep('team', 'trial')).toBe('loyalty');
    expect(prevStep('finish', 'active')).toBe('team');
  });
});

describe('stepper (ADR 0023: no plan step)', () => {
  it('does not show a plan step; the rare plan page (no trial left) sits between services and loyalty', () => {
    expect(VISIBLE_STEPS).toEqual(['category', 'business', 'details', 'services', 'loyalty', 'team', 'finish']);
    expect(stepperIndex('services')).toBe(3);
    expect(stepperIndex('loyalty')).toBe(4);
    expect(stepperIndex('plan')).toBe(3.5);
  });
});
