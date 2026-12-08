/** Owner billing actions around the Trial plan (ADR 0023). Pure so it can be unit-tested. */
export const TRIAL_PLAN = 'trial';

export interface SubState {
  status: string;
  planCode: string | undefined;
  openInvoices: number;
}

/**
 * choosePlan: pick a paid plan and pay (checkout). changePlan: switch between paid plans.
 * The Trial plan is never changed into another trial: the owner chooses a plan and pays, during the
 * trial or after it ended (overdue or suspended), as long as no invoice is waiting to be paid.
 */
export function billingActions(s: SubState | null): { choosePlan: boolean; changePlan: boolean } {
  if (!s) return { choosePlan: true, changePlan: false };
  const nothingOpen = s.openInvoices === 0;
  if (s.planCode === TRIAL_PLAN) return { choosePlan: nothingOpen && ['trialing', 'past_due', 'suspended'].includes(s.status), changePlan: false };
  return {
    choosePlan: nothingOpen && ['trialing', 'incomplete', 'cancelled', 'expired'].includes(s.status),
    changePlan: ['trialing', 'active', 'incomplete'].includes(s.status),
  };
}

/**
 * The plan preselected in the subscribe dialog. On the Trial plan: the plan chosen on the website (sign-up
 * hint, P15.3), else Pro (what the trial included). Otherwise the current plan.
 */
export function defaultPlanChoice(current: string | undefined, hinted?: string | null): string {
  if (current && current !== TRIAL_PLAN) return current;
  return hinted && hinted !== TRIAL_PLAN ? hinted : 'pro';
}
