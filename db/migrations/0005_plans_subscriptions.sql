-- 0005_plans_subscriptions (plan §9.5): plans, entitlements, trial subscriptions, platform settings.
-- Invoices and payments arrive in P9.

create table plans (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name                text not null,
  description         text,
  status              text not null default 'active' check (status in ('active','retired')),
  currency            char(3) not null default 'TND' check (currency ~ '^[A-Z]{3}$'),
  price_monthly_minor bigint check (price_monthly_minor >= 0),
  price_annual_minor  bigint check (price_annual_minor  >= 0),
  trial_days          int not null default 14 check (trial_days between 0 and 90),
  is_public           boolean not null default true,
  sort_order          int not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (price_monthly_minor is not null or price_annual_minor is not null)
);
select attach_updated_at('plans');

create table plan_entitlements (
  plan_id    uuid not null references plans(id),
  key        text not null,
  value      jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, key)
);
select attach_updated_at('plan_entitlements');

create table subscriptions (
  id                    uuid primary key,
  tenant_id             uuid not null references tenants(id),
  plan_id               uuid not null references plans(id),
  status                text not null check (status in ('trialing','active','past_due','suspended','cancelled','expired')),
  billing_interval      text not null check (billing_interval in ('month','year')),
  price_minor           bigint not null check (price_minor >= 0),
  currency              char(3) not null,
  trial_ends_at         timestamptz,
  current_period_start  timestamptz not null,
  current_period_end    timestamptz not null,
  cancel_at_period_end  boolean not null default false,
  cancelled_at          timestamptz,
  grace_ends_at         timestamptz,
  pending_plan_id       uuid references plans(id),
  pending_interval      text check (pending_interval in ('month','year')),
  entitlement_overrides jsonb not null default '{}'::jsonb,
  overrides_expire_at   timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, id),
  check (current_period_end > current_period_start),
  check (status <> 'trialing' or trial_ends_at is not null),
  check (status <> 'past_due' or grace_ends_at is not null),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((pending_plan_id is null) = (pending_interval is null))
);
select enable_tenant_rls('subscriptions'); select attach_updated_at('subscriptions');
create unique index subscriptions_one_live on subscriptions (tenant_id)
  where status in ('trialing','active','past_due','suspended');
create index subscriptions_period_end on subscriptions (current_period_end) where status in ('trialing','active','past_due');

create table trial_grants (
  id         uuid primary key,
  email_hash bytea not null unique,
  phone_hash bytea unique,
  tenant_id  uuid not null references tenants(id),
  created_at timestamptz not null default now()
);

create table platform_settings (
  key        text primary key check (key ~ '^[a-z0-9_.]+$'),
  value      jsonb not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

grant select on plans, plan_entitlements, platform_settings to lp_app;
grant select, insert, update on plans, plan_entitlements, platform_settings to lp_platform;
grant select, insert, update on subscriptions to lp_app, lp_platform;
grant select, insert on trial_grants to lp_app, lp_platform;

-- ── Seed: example plans (data, not decided pricing — DEC-11). Amounts in TND millimes. ──
insert into plans (code, name, price_monthly_minor, price_annual_minor, trial_days, sort_order) values
  ('starter',  'Starter',  29000,  290000, 14, 1),
  ('pro',      'Pro',      59000,  590000, 14, 2),
  ('business', 'Business', 99000,  990000, 14, 3);

insert into plan_entitlements (plan_id, key, value)
select p.id, e.key, e.value
from plans p
join (values
  ('starter',  'customers_limit',    '500'::jsonb),
  ('starter',  'seats_limit',        '2'),
  ('starter',  'branches_limit',     '1'),
  ('starter',  'services_limit',     '30'),
  ('starter',  'custom_branding',    'false'),
  ('starter',  'earning_models',     '["per_visit"]'),
  ('starter',  'apple_wallet',       'false'),
  ('starter',  'google_wallet',      'false'),
  ('starter',  'analytics_advanced', 'false'),
  ('starter',  'notifications',      'false'),
  ('starter',  'export',             'true'),
  ('pro',      'customers_limit',    '2000'),
  ('pro',      'seats_limit',        '6'),
  ('pro',      'branches_limit',     '2'),
  ('pro',      'services_limit',     '100'),
  ('pro',      'custom_branding',    'true'),
  ('pro',      'earning_models',     '["per_visit","per_service","per_amount"]'),
  ('pro',      'apple_wallet',       'true'),
  ('pro',      'google_wallet',      'true'),
  ('pro',      'analytics_advanced', 'true'),
  ('pro',      'notifications',      'true'),
  ('pro',      'export',             'true'),
  ('business', 'customers_limit',    'null'),
  ('business', 'seats_limit',        '15'),
  ('business', 'branches_limit',     '5'),
  ('business', 'services_limit',     '300'),
  ('business', 'custom_branding',    'true'),
  ('business', 'earning_models',     '["per_visit","per_service","per_amount"]'),
  ('business', 'apple_wallet',       'true'),
  ('business', 'google_wallet',      'true'),
  ('business', 'analytics_advanced', 'true'),
  ('business', 'notifications',      'true'),
  ('business', 'export',             'true')
) as e(plan_code, key, value) on e.plan_code = p.code;

insert into platform_settings (key, value) values
  ('billing.grace_days',                    '7'),
  ('lifecycle.suspended_to_cancelled_days', '30'),
  ('lifecycle.cancelled_readonly_days',     '30'),
  ('lifecycle.archive_to_purge_days',       '90'),
  ('wallet.apple.enabled',                  'false'),
  ('wallet.google.enabled',                 'false'),
  ('loyalty.per_amount.enabled',            'false');
