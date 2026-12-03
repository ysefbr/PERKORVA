-- 0014_wallet (plan §9.10 `0010_wallet.sql`, §5.5, §5.6, §8, §18) — Phase 11.
-- Wallet passes are an optional channel: the card works without them, and the loyalty engine only
-- signals "this customer changed" inside its transaction (§18.1).

create table wallet_provider_objects (
  id                uuid primary key,
  tenant_id         uuid not null references tenants(id),
  provider          text not null check (provider in ('apple','google')),
  object_type       text not null check (object_type in ('loyalty_class')),
  external_id       text not null unique,                  -- '{issuerId}.tenant_{tenantHex}'
  content_hash      bytea,
  content_version   bigint not null default 1,
  delivered_version bigint not null default 0,
  review_status     text,                                  -- as reported by provider
  last_synced_at    timestamptz,
  last_error        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, provider, object_type)
);
select enable_tenant_rls('wallet_provider_objects'); select attach_updated_at('wallet_provider_objects');

create table wallet_passes (
  id                   uuid primary key,
  tenant_id            uuid not null,
  customer_id          uuid not null,
  provider             text not null check (provider in ('apple','google')),
  serial_number        text not null unique,               -- random UUID string; never customer id
  auth_token_hash      bytea,                              -- Apple: HMAC(TOKEN_PEPPER, 'apple_auth:' || token)
  auth_key_version     smallint,
  external_object_id   text unique,                        -- Google object id
  content_version      bigint not null default 1,
  delivered_version    bigint not null default 0,
  content_hash         bytea,
  last_updated_at      timestamptz not null default now(), -- Apple passesUpdatedSince / Last-Modified
  sync_lease_until     timestamptz,                        -- per-pass provider-call lease (§18.7)
  consecutive_failures int  not null default 0 check (consecutive_failures >= 0),
  last_error           text,
  status               text not null default 'active' check (status in ('active','revoked')),
  revoked_at           timestamptz,
  revoked_reason       text check (revoked_reason in ('customer_deactivated','customer_anonymized','tenant_archived','reissued')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  check ((provider = 'apple')  = (auth_token_hash is not null and auth_key_version is not null)),
  check ((provider = 'google') = (external_object_id is not null)),
  check (delivered_version <= content_version),
  check ((status = 'revoked') = (revoked_at is not null and revoked_reason is not null))
);
select enable_tenant_rls('wallet_passes'); select attach_updated_at('wallet_passes');
create unique index wallet_pass_one_active on wallet_passes (tenant_id, customer_id, provider) where status = 'active';
create index wallet_pass_customer on wallet_passes (tenant_id, customer_id);
create index wallet_pass_undelivered on wallet_passes (tenant_id, last_updated_at) where delivered_version < content_version;

-- A revoked pass is never re-activated (§18.8); a reactivated customer gets a new row and serial.
create function wallet_pass_guard() returns trigger language plpgsql as $$
begin
  if old.status = 'revoked' and new.status <> 'revoked' then
    raise exception 'a revoked wallet pass cannot be re-activated' using errcode = '23514';
  end if;
  if new.serial_number <> old.serial_number or new.provider <> old.provider or new.customer_id <> old.customer_id then
    raise exception 'wallet pass identity is immutable' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger wallet_passes_guard before update on wallet_passes for each row execute function wallet_pass_guard();

create table wallet_devices (
  id                   uuid primary key,
  device_library_id    text not null unique check (length(device_library_id) <= 128),
  push_token           text not null check (length(push_token) <= 256),
  last_registration_at timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
select attach_updated_at('wallet_devices');

create table wallet_registrations (
  tenant_id  uuid not null,
  pass_id    uuid not null,
  device_id  uuid not null references wallet_devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pass_id, device_id),
  foreign key (tenant_id, pass_id) references wallet_passes (tenant_id, id)
);
select enable_tenant_rls('wallet_registrations');
create index wallet_registrations_device on wallet_registrations (device_id);

create table wallet_update_logs (
  id                 uuid primary key,
  tenant_id          uuid not null,
  pass_id            uuid,
  provider_object_id uuid,
  provider           text not null check (provider in ('apple','google')),
  operation          text not null check (operation in ('create','push','patch','insert','class_sync','invalidate')),
  trigger            text not null,                       -- job name
  content_version    bigint not null,
  outcome            text not null check (outcome in ('success','skipped_stale','retry','failed','dead_letter')),
  http_status        int,
  error              text,
  duration_ms        int,
  created_at         timestamptz not null default now(),
  foreign key (tenant_id, pass_id) references wallet_passes (tenant_id, id),
  foreign key (tenant_id, provider_object_id) references wallet_provider_objects (tenant_id, id),
  check ((pass_id is null) <> (provider_object_id is null))
);
select enable_tenant_rls('wallet_update_logs'); select make_append_only('wallet_update_logs');
create index wallet_logs_pass on wallet_update_logs (tenant_id, pass_id, created_at desc);
create index wallet_logs_recent on wallet_update_logs (created_at desc, provider);

-- [P11] Provider health shared by every process (§18.8, §18.12): the worker's certificate check and
-- credential failures write it; the API hides the "Add" buttons unless it is 'ok'; admin reads it.
create table wallet_provider_health (
  provider               text primary key check (provider in ('apple','google')),
  status                 text not null check (status in ('ok','degraded','certificate_expired','not_configured')),
  certificate_expires_at timestamptz,
  issuer_status          text,
  detail                 text check (length(detail) <= 500),
  checked_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
select attach_updated_at('wallet_provider_health');

-- ═════════════════════ Grants (§5.5) ═════════════════════
grant select, insert, update on wallet_provider_objects, wallet_passes to lp_app;
grant select, insert, delete on wallet_registrations to lp_app;
grant select, insert on wallet_update_logs to lp_app;
grant select, insert, update, delete on wallet_devices to lp_app;
grant select, insert, update on wallet_provider_health to lp_app;
grant select on wallet_provider_objects, wallet_passes, wallet_registrations, wallet_update_logs,
  wallet_devices, wallet_provider_health to lp_platform;

-- ═════════════════════ Resolvers (§5.6) ═════════════════════
grant select (id, tenant_id, customer_id, provider, serial_number, auth_token_hash, auth_key_version, status, last_updated_at)
  on wallet_passes to lp_resolver;
grant select (id, device_library_id) on wallet_devices to lp_resolver;
grant select (pass_id, device_id) on wallet_registrations to lp_resolver;
grant select (id, tenant_id, customer_id, kind, status, revoked_reason) on customer_credentials to lp_resolver;

-- PassKit endpoints and provider callbacks: serial → pass identity and token hash (no personal data).
create function resolve_wallet_pass(p_provider text, p_serial text)
returns table (tenant_id uuid, pass_id uuid, customer_id uuid, status text, auth_token_hash bytea, auth_key_version smallint)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select p.tenant_id, p.id, p.customer_id, p.status, p.auth_token_hash, p.auth_key_version
    from public.wallet_passes p
   where p.provider = p_provider and p.serial_number = p_serial;
$$;

-- Apple "serials changed" (§18.9): one device can hold passes of many businesses, so this reads across
-- tenants and returns only serials and timestamps.
create function apple_serials_for_device(p_device text, p_pass_type text, p_since timestamptz)
returns table (serial_number text, last_updated_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select p.serial_number, p.last_updated_at
    from public.wallet_devices d
    join public.wallet_registrations r on r.device_id = d.id
    join public.wallet_passes p on p.id = r.pass_id
   where d.device_library_id = p_device and p.provider = 'apple' and p_pass_type is not null
     and (p_since is null or p.last_updated_at > p_since);
$$;

-- Apple download tickets carry the card-link credential id (§4.4), not its token.
create function resolve_card_credential(p_credential uuid)
returns table (tenant_id uuid, customer_id uuid, credential_id uuid, credential_status text,
               revoked_reason text, customer_status text, tenant_status text)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select c.tenant_id, c.customer_id, c.id, c.status, c.revoked_reason, cu.status, t.status
  from public.customer_credentials c
  join public.customers cu on cu.tenant_id = c.tenant_id and cu.id = c.customer_id
  join public.tenants   t  on t.id = c.tenant_id
  where c.id = p_credential and c.kind = 'card_link';
$$;

-- Nightly reconciliation fan-out (§18.12): ids of tenants that have passes, nothing else.
create function tenants_with_wallet_passes()
returns table (tenant_id uuid)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select distinct p.tenant_id from public.wallet_passes p;
$$;

grant create on schema public to lp_resolver;
alter function tenants_with_wallet_passes() owner to lp_resolver;
alter function resolve_wallet_pass(text, text) owner to lp_resolver;
alter function apple_serials_for_device(text, text, timestamptz) owner to lp_resolver;
alter function resolve_card_credential(uuid) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function resolve_wallet_pass(text, text) from public;
revoke all on function apple_serials_for_device(text, text, timestamptz) from public;
revoke all on function resolve_card_credential(uuid) from public;
revoke all on function tenants_with_wallet_passes() from public;
grant execute on function tenants_with_wallet_passes() to lp_app;
grant execute on function resolve_wallet_pass(text, text) to lp_app;
grant execute on function apple_serials_for_device(text, text, timestamptz) to lp_app;
grant execute on function resolve_card_credential(uuid) to lp_app;

-- ═════════════════════ Device cleanup and retention (§18.11, §8) ═════════════════════
grant select, delete on wallet_devices to lp_maintenance;
grant select, delete on wallet_registrations, wallet_update_logs to lp_maintenance;

-- A device with no registration left (in any tenant) is deleted. Devices are global; registrations are
-- tenant-scoped, so only a definer can see that none is left.
create function delete_wallet_device_if_orphaned(p_device uuid)
returns boolean
language sql volatile security definer
set search_path = pg_catalog, public, pg_temp
as $$
  with d as (
    delete from public.wallet_devices w
     where w.id = p_device and not exists (select 1 from public.wallet_registrations r where r.device_id = w.id)
    returning 1)
  select exists (select 1 from d);
$$;

-- Nightly: update logs older than 90 days; devices idle for 18 months (with their registrations);
-- devices with no registrations.
create function purge_wallet_rows()
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare v_logs int; v_stale int; v_orphans int;
begin
  delete from public.wallet_update_logs where created_at < now() - interval '90 days';
  get diagnostics v_logs = row_count;
  delete from public.wallet_registrations r using public.wallet_devices d
   where d.id = r.device_id and d.last_registration_at < now() - interval '18 months';
  delete from public.wallet_devices d where d.last_registration_at < now() - interval '18 months';
  get diagnostics v_stale = row_count;
  delete from public.wallet_devices d where not exists (select 1 from public.wallet_registrations r where r.device_id = d.id);
  get diagnostics v_orphans = row_count;
  return jsonb_build_object('logs', v_logs, 'staleDevices', v_stale, 'orphanDevices', v_orphans);
end;
$$;

-- ═════════════════════ Tenant purge now also removes wallet data (§8) ═════════════════════
grant select, delete on wallet_passes, wallet_provider_objects to lp_maintenance;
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
    'other', (select count(*) from d_vsvc) + (select count(*) from d_cycles) + (select count(*) from d_recalc)
           + (select count(*) from d_pvs) + (select count(*) from d_versions) + (select count(*) from d_programs)
           + (select count(*) from d_consent) + (select count(*) from d_creds) + (select count(*) from d_exports)
           + (select count(*) from d_attrs) + (select count(*) from d_sstaff) + (select count(*) from d_staff)
           + (select count(*) from d_caps) + (select count(*) from d_mbr) + (select count(*) from d_inv)
           + (select count(*) from d_idem) + (select count(*) from d_wlogs) + (select count(*) from d_wregs)
           + (select count(*) from d_wobjects))
  into v_counts;

  -- Devices left without registrations are global rows holding push tokens only.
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
alter function delete_wallet_device_if_orphaned(uuid) owner to lp_maintenance;
alter function purge_wallet_rows() owner to lp_maintenance;
revoke create on schema public from lp_maintenance;
revoke all on function purge_tenant_operational_data(uuid, uuid, uuid) from public;
revoke all on function delete_wallet_device_if_orphaned(uuid) from public;
revoke all on function purge_wallet_rows() from public;
grant execute on function purge_tenant_operational_data(uuid, uuid, uuid) to lp_platform;
grant execute on function delete_wallet_device_if_orphaned(uuid) to lp_app;
grant execute on function purge_wallet_rows() to lp_app;
