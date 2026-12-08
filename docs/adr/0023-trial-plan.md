# ADR 0023: Every new business starts on a Trial plan; no plan step in setup

- Status: accepted
- Date: 2026-12-08
- Context: the owner asked to keep setup short: a dedicated "Trial" plan in the database that every new
  business gets by default, with the paid plan (Starter, Pro, Business) chosen after the trial; billing
  removed from onboarding. Before this, the setup plan step made the owner pick a plan and start a trial of it,
  and an invoice for that plan was issued automatically before the trial ended.

| # | Topic | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Trial plan | Migration 0021 adds plan `trial` ("Trial"): not public, 0 TND monthly, `trial_days` 14, entitlements copied from Pro. Editable in admin like any plan (length, limits). Checkout and change-plan only accept public plans, so it can never be bought or switched to | Owners try every feature; the admin keeps control of the trial without a deploy |
| 2 | Starting the trial | `POST /t/{slug}/onboarding/start-trial` takes no body (a plan in it is `400`) and always uses the Trial plan. The one-trial-per-email-and-phone rule (`trial_grants`) is unchanged | One trial for everyone; abuse rule kept |
| 3 | Setup | No plan step: saving the services starts the trial and opens the loyalty step. The plan page only opens when no trial is left (plan cards → subscribe from Billing) or when starting the trial failed (retry button). The progress bar no longer shows "Plan" | Owner decision 2026-12-08: keep setup short |
| 4 | Before the trial ends | `billing.trial_ending` sends one "choose a plan" email (`subscriptions.trial_notified_at`), and issues no invoice for the Trial plan. Choosing a paid plan during the trial (Billing → "Choose a plan") issues its invoice; paying starts the paid period at payment | Nothing to invoice until the owner chooses |
| 5 | After the trial ends | Unchanged lifecycle: overdue with the grace period, then suspended. While on the Trial plan with nothing open, Billing keeps "Choose a plan", and checkout issues the chosen plan's first invoice also when overdue or suspended; paying activates the account | An overdue trial business always has a way to pay |
| 6 | Existing trials | Businesses already trialing a paid plan keep it (old behaviour: invoice before the end). Tests still create "trial on Pro" by changing plan during the trial | No data migration needed |
