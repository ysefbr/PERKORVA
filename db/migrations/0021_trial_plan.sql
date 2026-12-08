-- 0021_trial_plan (ADR 0023): every new business starts on the Trial plan. It is never sold (not public,
-- refused by checkout and change-plan), has Pro's limits and features, and lasts trial_days (editable in
-- admin like any plan). At the end the owner chooses a paid plan from Billing.
insert into plans (code, name, description, price_monthly_minor, price_annual_minor, trial_days, is_public, sort_order)
values ('trial', 'Trial', 'Free trial given to every new business', 0, null, 14, false, 0)
on conflict (code) do nothing;

insert into plan_entitlements (plan_id, key, value)
select (select id from plans where code = 'trial'), e.key, e.value
  from plan_entitlements e join plans p on p.id = e.plan_id
 where p.code = 'pro'
on conflict (plan_id, key) do nothing;

-- The Trial plan has nothing to invoice before it ends: the "choose a plan" notice is sent once.
alter table subscriptions add column trial_notified_at timestamptz;
