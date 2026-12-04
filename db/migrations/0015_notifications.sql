-- 0015_notifications (plan §9.12 `notifications`, §5.5, §8, §16) — Phase 12.
-- Customer messages are communications: sent only with consent, tenant setting and entitlement.
-- Suppressed messages are recorded with their reason. Wallet updates never pass through here.

create table notifications (
  id                  uuid primary key,
  tenant_id           uuid not null,
  customer_id         uuid,
  recipient_user_id   uuid references users(id),
  recipient_type      text not null check (recipient_type in ('customer','staff','owner')),
  channel             text not null check (channel in ('email','sms','whatsapp')),
  template_key        text not null,
  locale              text not null check (locale in ('fr','ar','en')),
  dedupe_key          text not null,                -- e.g. 'reward_expiring:{rewardId}'
  status              text not null default 'queued' check (status in ('queued','suppressed','sent','failed')),
  -- [P12] + 'obsolete': the reward was used, expired or cancelled (or no review is pending) before sending.
  suppression_reason  text check (suppression_reason in ('no_consent','tenant_disabled','not_entitled','quiet_hours_expired','no_address','obsolete')),
  destination_hash    bytea,                        -- hash of email/phone used (no plaintext)
  provider_message_id text,
  error               text,
  scheduled_for       timestamptz not null default now(),
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, dedupe_key, channel),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  check ((recipient_type = 'customer') = (customer_id is not null)),
  check ((status = 'suppressed') = (suppression_reason is not null)),
  check ((status = 'sent') = (sent_at is not null))
);
select enable_tenant_rls('notifications'); select attach_updated_at('notifications');
create index notifications_recent   on notifications (tenant_id, created_at desc);
create index notifications_customer on notifications (tenant_id, customer_id, created_at desc) where customer_id is not null;
create index notifications_retention on notifications (created_at);

grant select, insert, update on notifications to lp_app;
grant select on notifications to lp_platform;

-- [P12] Analytics (§17): pending-review age and review latency, override direction.
create index visits_reviewed on visits (tenant_id, reviewed_at desc) where reviewed_at is not null;
create index visits_amount   on visits (tenant_id, occurred_at desc) where amount_minor is not null or eligible_amount_minor is not null;

-- ═════════════════════ Cron fan-out (§16, §11.13): tenant ids only ═════════════════════
grant select (id, settings, status) on tenants to lp_resolver;
grant select (tenant_id, status, expires_at) on rewards to lp_resolver;
grant select (tenant_id, review_status, occurred_at) on visits to lp_resolver;

-- 'reward_expiring': tenants with an available reward expiring within p_days whose settings turn on at
-- least one channel for it. 'review_digest': tenants with a visit pending review for 7 days or more.
create function notification_tenants(p_kind text, p_days int default 7)
returns table (tenant_id uuid)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id from public.tenants t
   where t.status in ('trial','active','past_due')
     and case p_kind
       when 'reward_expiring' then
         exists (select 1 from public.rewards r where r.tenant_id = t.id and r.status = 'available'
                   and r.expires_at is not null and r.expires_at > now() and r.expires_at <= now() + make_interval(days => p_days))
         and coalesce((t.settings #>> '{notifications,rewardExpiring,email}')::boolean, false)
       when 'review_digest' then
         exists (select 1 from public.visits v where v.tenant_id = t.id and v.review_status = 'pending'
                   and v.occurred_at <= now() - interval '7 days')
       else false end;
$$;
grant create on schema public to lp_resolver;
alter function notification_tenants(text, int) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function notification_tenants(text, int) from public;
grant execute on function notification_tenants(text, int) to lp_app;

-- ═════════════════════ Retention (§8): content cleared after 90 days, row deleted after 1 year ═════════════════════
grant select, update (destination_hash, provider_message_id, error), delete on notifications to lp_maintenance;
create function purge_notification_rows()
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare v_cleared int; v_deleted int;
begin
  update public.notifications set destination_hash = null, provider_message_id = null, error = null
   where created_at < now() - interval '90 days'
     and (destination_hash is not null or provider_message_id is not null or error is not null);
  get diagnostics v_cleared = row_count;
  delete from public.notifications where created_at < now() - interval '1 year';
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('cleared', v_cleared, 'deleted', v_deleted);
end;
$$;

-- ═════════════════════ Tenant purge now also removes notifications (§8) ═════════════════════
drop function purge_tenant_operational_data(uuid, uuid, uuid);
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
    d_notif    as (delete from public.notifications where tenant_id = p_tenant returning 1),
    d_wlogs    as (delete from public.wallet_update_logs where tenant_id = p_tenant returning 1),
    d_wregs    as (delete from public.wallet_registrations where tenant_id = p_tenant returning 1),
    d_wpasses  as (delete from public.wallet_passes where tenant_id = p_tenant returning 1),
    d_wobjects as (delete from public.wallet_provider_objects where tenant_id = p_tenant returning 1),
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
    'branches', (select count(*) from d_branches), 'walletPasses', (select count(*) from d_wpasses),
    'notifications', (select count(*) from d_notif),
    'other', (select count(*) from d_vsvc) + (select count(*) from d_cycles) + (select count(*) from d_recalc)
           + (select count(*) from d_pvs) + (select count(*) from d_versions) + (select count(*) from d_programs)
           + (select count(*) from d_consent) + (select count(*) from d_creds) + (select count(*) from d_exports)
           + (select count(*) from d_attrs) + (select count(*) from d_sstaff) + (select count(*) from d_staff)
           + (select count(*) from d_caps) + (select count(*) from d_mbr) + (select count(*) from d_inv)
           + (select count(*) from d_idem) + (select count(*) from d_wlogs) + (select count(*) from d_wregs)
           + (select count(*) from d_wobjects))
  into v_counts;

  delete from public.wallet_devices d where not exists (select 1 from public.wallet_registrations r where r.device_id = d.id);

  update public.tenants
     set purged_at = now(), phone_e164 = null, contact_email = null, website_url = null, address = null,
         branding = '{}'::jsonb, settings = '{}'::jsonb
   where id = p_tenant;
  update public.platform_approvals set status = 'executed', executed_at = now(), executed_by = p_executed_by where id = p_approval;
  return v_counts;
end;
$$;

grant create on schema public to lp_maintenance;
alter function purge_tenant_operational_data(uuid, uuid, uuid) owner to lp_maintenance;
alter function purge_notification_rows() owner to lp_maintenance;
revoke create on schema public from lp_maintenance;
revoke all on function purge_tenant_operational_data(uuid, uuid, uuid) from public;
revoke all on function purge_notification_rows() from public;
grant execute on function purge_tenant_operational_data(uuid, uuid, uuid) to lp_platform;
grant execute on function purge_notification_rows() to lp_app;
