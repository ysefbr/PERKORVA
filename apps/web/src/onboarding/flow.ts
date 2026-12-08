/**
 * Setup wizard order (§14.1, B-02). Pure so it can be unit-tested: where `/t/:slug/onboarding` resumes,
 * and where the Back button leads.
 */
export const STEPS = ['category', 'business', 'details', 'services', 'plan', 'loyalty', 'team', 'finish'] as const;
export type Step = (typeof STEPS)[number];
/**
 * Steps shown in the progress bar. Every business starts on the Trial plan when its services are saved
 * (ADR 0023), so the plan page is not a step: it only opens when no trial is left (pay to start).
 */
export const VISIBLE_STEPS = STEPS.filter((s) => s !== 'plan');
/** Position in the progress bar; the plan page sits between services and loyalty. */
export const stepperIndex = (step: Step): number => (step === 'plan' ? VISIBLE_STEPS.indexOf('services') + 0.5 : VISIBLE_STEPS.indexOf(step));

/** Steps that live under `/t/:slug/onboarding/…` (the business exists). */
export type TenantStep = Exclude<Step, 'category' | 'business'>;

export interface OnboardingState {
  status: string;
  paymentPending?: boolean;
  checklist: { key: string; done: boolean }[];
}

/**
 * First unfinished step. The address step is optional (business creation opens it once), so resuming
 * never sends the owner back to it. While pending: services, then the plan (which also shows a payment
 * that is still being confirmed); after the trial or the first payment: loyalty, team, finish.
 */
export function nextStep(s: OnboardingState): TenantStep {
  const done = (key: string) => s.checklist.some((c) => c.key === key && c.done);
  if (s.status === 'pending') return done('services') ? 'plan' : 'services';
  if (!done('loyalty')) return 'loyalty';
  if (!done('team') && !done('activate')) return 'team';
  return 'finish';
}

/**
 * Where Back leads: the nearest earlier step the owner can still change. Details has none (going back
 * to the business form would create a second business). Once the business left pending, services and
 * plan are locked, so loyalty goes back to details.
 */
export function prevStep(step: Step, status: string): Step | null {
  const pending = status === 'pending';
  switch (step) {
    case 'business':
      return 'category';
    case 'services':
      return 'details';
    case 'plan':
      return 'services';
    case 'loyalty':
      return pending ? 'plan' : 'details';
    case 'team':
      return 'loyalty';
    case 'finish':
      return 'team';
    default:
      return null;
  }
}
