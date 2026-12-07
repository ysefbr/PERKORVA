# Onboarding fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Remove the onboarding dead ends found in the 2026-12-08 analysis (problems 1–4, 6, 7) and add a
Back button to the setup wizard.

**Architecture:** Server: the onboarding status reports whether a trial is available and whether a payment
is waiting; "plan" counts as done only once the business left `pending`; an owner can delete a business
that never started; onboarding services cannot be submitted twice; a payment that activates a pending
business moves setup to the loyalty step. Dashboard: a pure flow module (next/previous step), Back links,
a subscribe path on the plan step, billing reachable while pending, clearer limit message, hint fix.

**Tech Stack:** Express, Kysely, Postgres (RLS), React 19, react-router 7, vitest.

**Spec:** the analysis in the conversation of 2026-12-08 (no separate spec file); owner request: "fix them and
add a go back button". Problem 5 (trial clock) is a product decision and out of scope.

## Global Constraints
- No new tenant status; "delete" = `pending → archived` (an allowed transition), only without a subscription.
- fr/ar/en strings; no trade words (forbidden-terms test). Commit on main, never push.

## Review Focus
- A pending business with a manual-transfer invoice must not loop between resume and loyalty.
- Deleting a business must be impossible once a payment was started (subscription row exists).
- Back from Details must not lead to the business-creation form (that would create a second business).
- Back targets must respect status: after the trial starts, services/plan are locked.
- Billing reachable while pending, but other dashboard pages still route a pending owner to setup.

### Task 1: Onboarding status and plan semantics (API)
Files: `apps/api/src/modules/onboarding/onboarding.service.ts`, `apps/api/src/modules/billing/activation.ts`,
test `apps/api/test/db/onboarding.test.ts`.
Produces: `GET /t/{slug}/onboarding` → `{ step, status, trialAvailable: boolean, paymentPending: boolean, checklist }`;
`business_details` optional; `plan.done = status !== 'pending'`; settlePayment from `pending` sets
`onboarding_step = 'loyalty'` unless `done`.
- [ ] Tests: fresh business → trialAvailable true, details optional; second business of the same owner →
  trialAvailable false; pending + gateway checkout → plan not done, paymentPending true; paid → active,
  step `loyalty`, plan done. RED, implement, GREEN, commit.

### Task 2: Delete a business that never started; no double services (API)
Files: `onboarding.routes.ts`, `onboarding.service.ts`, `services.service.ts`, same test file.
Produces: `DELETE /t/{slug}/onboarding` (owner · onboarding) → 200 `{ archived: true }`; 409
`INVALID_TRANSITION {reason:'payment_started'}` when a subscription exists. `POST …/onboarding/services` →
409 `INVALID_TRANSITION {reason:'services_exist'}` when active services exist.
- [ ] Tests: delete frees the pending slot and hides the business; refused after checkout; second services
  submit refused. RED, implement, GREEN, commit.

### Task 3: Dashboard flow, Back button and screens
Files: `apps/web/src/onboarding/flow.ts` (+ `apps/web/test/flow.test.ts`, vitest added to `@lp/web`),
`TenantOnboarding.tsx`, `OnboardingSteps.tsx`, `NewBusiness.tsx`, `Stepper.tsx`, `app/Shell.tsx`,
`features/billing/Billing.tsx`, locales.
Produces: `nextStep(s: OnboardingState): TenantStep`, `prevStep(step: Step, status: TenantStatus): Step | null`.
- [ ] Flow tests (resume order without details; payment pending stays on plan; back targets per status). RED → GREEN.
- [ ] Screens: Back link on each step; plan step subscribe path + payment-waiting state; Shell lets pending
  owners open billing; Billing opens the subscribe dialog from `?plan=&interval=`; pending-limit message;
  delete-business dialog on pending steps; services step hides the form once done; category hint cleared
  on "Change"/creation instead of during render.
- [ ] Lint, typecheck, all tests; browser check fr + ar; commit.
