-- 0013_platform (plan §8, §9.12, §17, §24) — Phase 10: two-person approvals, the tenant purge,
-- nightly platform metrics. The plan's 0012 file also holds `notifications`, which arrives with P12.

create table platform_approvals (
  id               uuid primary key,
  action           text not null check (action in ('tenant_purge')),
  target_tenant_id uuid not null references tenants(id),
  reason           text not null check (length(reason) >= 10),
  requested_by     uuid not null references users(id),
  approved_by      uuid references users(id),
  rejected_by      uuid references users(id),
  status           text not null default 'pending' check (status in ('pending','approved','rejected','expired','executed')),
  expires_at       timestamptz not null,
  decided_at       timestamptz,
  executed_at      timestamptz,
  executed_by      uuid references users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (approved_by is null or approved_by <> requested_by),
  check (rejected_by is null or rejected_by <> requested_by),
  check ((status in ('approved','executed')) = (approved_by is not null)),
  check ((status = 'rejected') = (rejected_by is not null)),
  check ((status = 'executed') = (executed_at is not null and executed_by is not null)),
  check (status = 'pending' or status = 'expired' or decided_at is not null)
);
select attach_updated_at('platform_approvals');
create unique index platform_approvals_one_open on platform_approvals (action, target_tenant_id) where status in ('pending','approved');

create table platform_daily_metrics (
  metric_date date    not null,
  metric      text    not null,
  dims_key    text    not null default '',
  value       numeric not null,
  created_at  timestamptz not null default now(),
  primary key (metric_date, metric, dims_key)
);

grant select, insert, update on platform_approvals, platform_daily_metrics to lp_platform;

-- Support action "resend invitation" (§19.11): a new token and expiry only (ADR 0013).
grant update (token_hash, expires_at, updated_at) on invitations to lp_platform;

insert into platform_settings (key, value) values
  ('platform.maintenance_banner', 'null'),
  ('trial.default_days', '14')
on conflict (key) do nothing;

-- ═════════════════════ Tenant purge (§8): lp_maintenance owns it, lp_platform executes it ═════════════════════
-- One statement with data-modifying CTEs: non-deferrable foreign keys are checked at the end of the
-- statement, so the reference cycles (programs ↔ versions, self-references) need no ordering.
-- Kept: the tenants row (name, legal name, billing identity), subscriptions, invoices, lines, payments,
-- refunds, usage records, category history and audit logs (accounting and evidence).
grant select, delete on customers, customer_credentials, customer_consent_events, customer_exports,
  loyalty_programs, loyalty_program_versions, loyalty_program_version_services, loyalty_recalculations,
  loyalty_cycles, visits, visit_services, loyalty_ledger_entries, rewards,
  service_attribute_values, service_staff, staff_members, services, tenant_capability_overrides,
  membership_branches, invitations, tenant_memberships, branches, idempotency_keys to lp_maintenance;
grant select, update on tenants, platform_approvals to lp_maintenance;
grant select on platform_settings to lp_maintenance;

create function purge_tenant_operational_data(p_tenant uuid, p_approval uuid, p_executed_by uuid)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_tenant   record;
  v_approval record;
  v_days     int;
  v_counts   jsonb;
begin
  select id, status, archived_at, purged_at into v_tenant from public.tenants where id = p_tenant for update;
  if not found then raise exception 'tenant not found' using errcode = 'P0002'; end if;
  select * into v_approval from public.platform_approvals where id = p_approval for update;
  if not found or v_approval.action <> 'tenant_purge' or v_approval.target_tenant_id <> p_tenant then
    raise exception 'approval does not match' using errcode = '42501';
  end if;
  if v_approval.status <> 'approved' or v_approval.expires_at <= now() then
    raise exception 'approval is not usable (%)', v_approval.status using errcode = '42501';
  end if;
  if p_executed_by is null then raise exception 'executor required' using errcode = '22004'; end if;
  select coalesce((value #>> '{}')::int, 90) into v_days from public.platform_settings where key = 'lifecycle.archive_to_purge_days';
  if v_tenant.status <> 'archived' or v_tenant.archived_at > now() - make_interval(days => coalesce(v_days, 90)) then
    raise exception 'tenant must be archived for % days', coalesce(v_days, 90) using errcode = '55000';
  end if;
  if v_tenant.purged_at is not null then raise exception 'tenant already purged' using errcode = '55000'; end if;

  with
    d_ledger   as (delete from public.loyalty_ledger_entries where tenant_id = p_tenant returning 1),
    d_rewards  as (delete from public.rewards where tenant_id = p_tenant returning 1),
    d_vsvc     as (delete from public.visit_services where tenant_id = p_tenant returning 1),
    d_cycles   as (delete from public.loyalty_cycles where tenant_id = p_tenant returning 1),
    d_recalc   as (delete from public.loyalty_recalculations where tenant_id = p_tenant returning 1),
    d_visits   as (delete from public.visits where tenant_id = p_tenant returning 1),
    d_pvs      as (delete from public.loyalty_program_version_services where tenant_id = p_tenant returning 1),
    d_versions as (delete from public.loyalty_program_versions where tenant_id = p_tenant returning 1),
    d_programs as (delete from public.loyalty_programs where tenant_id = p_tenant returning 1),
    d_consent  as (delete from public.customer_consent_events where tenant_id = p_tenant returning 1),
    d_creds    as (delete from public.customer_credentials where tenant_id = p_tenant returning 1),
    d_exports  as (delete from public.customer_exports where tenant_id = p_tenant returning 1),
    d_customers as (delete from public.customers where tenant_id = p_tenant returning 1),
    d_attrs    as (delete from public.service_attribute_values where tenant_id = p_tenant returning 1),
    d_sstaff   as (delete from public.service_staff where tenant_id = p_tenant returning 1),
    d_services as (delete from public.services where tenant_id = p_tenant returning 1),
    d_staff    as (delete from public.staff_members where tenant_id = p_tenant returning 1),
    d_caps     as (delete from public.tenant_capability_overrides where tenant_id = p_tenant returning 1),
    d_mbr      as (delete from public.membership_branches where tenant_id = p_tenant returning 1),
    d_inv      as (delete from public.invitations where tenant_id = p_tenant returning 1),
    d_idem     as (delete from public.idempotency_keys where tenant_id = p_tenant returning 1),
    d_members  as (delete from public.tenant_memberships where tenant_id = p_tenant returning 1),
    d_branches as (delete from public.branches where tenant_id = p_tenant returning 1)
  select jsonb_build_object(
    'customers', (select count(*) from d_customers), 'visits', (select count(*) from d_visits),
    'ledgerEntries', (select count(*) from d_ledger), 'rewards', (select count(*) from d_rewards),
    'services', (select count(*) from d_services), 'memberships', (select count(*) from d_members),
    'branches', (select count(*) from d_branches),
    'other', (select count(*) from d_vsvc) + (select count(*) from d_cycles) + (select count(*) from d_recalc)
           + (select count(*) from d_pvs) + (select count(*) from d_versions) + (select count(*) from d_programs)
           + (select count(*) from d_consent) + (select count(*) from d_creds) + (select count(*) from d_exports)
           + (select count(*) from d_attrs) + (select count(*) from d_sstaff) + (select count(*) from d_staff)
           + (select count(*) from d_caps) + (select count(*) from d_mbr) + (select count(*) from d_inv)
           + (select count(*) from d_idem))
  into v_counts;

  update public.tenants
     set purged_at = now(), phone_e164 = null, contact_email = null, website_url = null, address = null,
         branding = '{}'::jsonb, settings = '{}'::jsonb
   where id = p_tenant;
  update public.platform_approvals set status = 'executed', executed_at = now(), executed_by = p_executed_by where id = p_approval;
  return v_counts;
end;
$$;

-- ═════════════════════ Nightly platform metrics (§17) ═════════════════════
-- Aggregates only (counts and sums), with a `category=<code>` dimension. Run by the worker (lp_app)
-- through this definer function, so the worker never reads other tenants' rows itself.
grant select on tenants, subscriptions, plans, business_categories, payments, invoices,
  loyalty_programs, loyalty_program_versions, visits, rewards to lp_maintenance;
grant select, insert, update, delete on platform_daily_metrics to lp_maintenance;

create function snapshot_platform_metrics(p_date date)
returns int
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_from timestamptz := (p_date::timestamp at time zone 'Africa/Tunis');
  v_to   timestamptz := ((p_date + 1)::timestamp at time zone 'Africa/Tunis');
  v_rows int;
begin
  delete from public.platform_daily_metrics where metric_date = p_date;
  insert into public.platform_daily_metrics (metric_date, metric, dims_key, value)
  -- tenants by status, overall and per category
  select p_date, 'tenants', 'status=' || t.status, count(*) from public.tenants t group by t.status
  union all
  select p_date, 'tenants', 'category=' || c.code || ',status=' || t.status, count(*)
    from public.tenants t join public.business_categories c on c.id = t.category_id group by c.code, t.status
  -- paid tenants and MRR (yearly prices / 12), overall, per category and per plan
  union all
  select p_date, 'tenants_paid', '', count(*) from public.subscriptions s where s.status in ('active','past_due')
  union all
  select p_date, 'tenants_paid', 'category=' || c.code, count(*)
    from public.subscriptions s join public.tenants t on t.id = s.tenant_id join public.business_categories c on c.id = t.category_id
   where s.status in ('active','past_due') group by c.code
  union all
  select p_date, 'mrr_minor', '', coalesce(sum(case s.billing_interval when 'year' then round(s.price_minor / 12.0) else s.price_minor end), 0)
    from public.subscriptions s where s.status in ('active','past_due')
  union all
  select p_date, 'mrr_minor', 'category=' || c.code, sum(case s.billing_interval when 'year' then round(s.price_minor / 12.0) else s.price_minor end)
    from public.subscriptions s join public.tenants t on t.id = s.tenant_id join public.business_categories c on c.id = t.category_id
   where s.status in ('active','past_due') group by c.code
  union all
  select p_date, 'mrr_minor', 'plan=' || p.code, sum(case s.billing_interval when 'year' then round(s.price_minor / 12.0) else s.price_minor end)
    from public.subscriptions s join public.plans p on p.id = s.plan_id where s.status in ('active','past_due') group by p.code
  -- flows of the day
  union all
  select p_date, 'subscriptions_new', '', count(*)
    from public.payments pm join public.invoices i on i.id = pm.invoice_id
   where pm.succeeded_at >= v_from and pm.succeeded_at < v_to and i.billing_snapshot->>'kind' = 'first_period'
  union all
  select p_date, 'cancellations', '', count(*) from public.subscriptions s where s.cancelled_at >= v_from and s.cancelled_at < v_to
  union all
  select p_date, 'payments_failed', '', count(*) from public.payments pm where pm.status = 'failed' and pm.updated_at >= v_from and pm.updated_at < v_to
  -- loyalty: programs by earning model and reward type, per category; visits of the day per category
  union all
  select p_date, 'programs', 'category=' || c.code || ',model=' || v.earning_model || ',reward=' || v.reward_type, count(*)
    from public.loyalty_programs lp
    join public.loyalty_program_versions v on v.id = lp.current_version_id
    join public.tenants t on t.id = lp.tenant_id
    join public.business_categories c on c.id = t.category_id
   where lp.status = 'active' group by c.code, v.earning_model, v.reward_type
  union all
  select p_date, 'visits', 'category=' || c.code, count(*)
    from public.visits vi join public.tenants t on t.id = vi.tenant_id join public.business_categories c on c.id = t.category_id
   where vi.occurred_at >= v_from and vi.occurred_at < v_to and vi.status = 'confirmed' group by c.code
  union all
  select p_date, 'rewards_redeemed', 'category=' || c.code, count(*)
    from public.rewards r join public.tenants t on t.id = r.tenant_id join public.business_categories c on c.id = t.category_id
   where r.redeemed_at >= v_from and r.redeemed_at < v_to group by c.code;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

grant create on schema public to lp_maintenance;
alter function purge_tenant_operational_data(uuid, uuid, uuid) owner to lp_maintenance;
alter function snapshot_platform_metrics(date) owner to lp_maintenance;
revoke create on schema public from lp_maintenance;
revoke all on function purge_tenant_operational_data(uuid, uuid, uuid) from public;
revoke all on function snapshot_platform_metrics(date) from public;
grant execute on function purge_tenant_operational_data(uuid, uuid, uuid) to lp_platform;
grant execute on function snapshot_platform_metrics(date) to lp_app;
