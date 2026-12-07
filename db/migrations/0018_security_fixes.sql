-- Security audit remediation (run-1):
-- 1. Scope Apple PassKit push tokens per registration row instead of overwriting shared wallet_devices.push_token across tenants.
alter table wallet_registrations add column if not exists push_token text check (length(push_token) <= 256);
grant update (push_token) on wallet_registrations to lp_app;

-- 2. Allow lp_app to purge expired / anonymized idempotency_keys rows.
grant delete on idempotency_keys to lp_app;

-- 3. Maintenance cleanup for expired rate_limit_counters, idempotency_keys, and expired customer_exports object keys.
grant delete on rate_limit_counters, idempotency_keys to lp_maintenance;
grant select, update (object_key, status) on customer_exports to lp_maintenance;
create or replace function purge_expired_ops_rows()
returns table (export_object_key text)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  delete from public.rate_limit_counters where expires_at < now();
  delete from public.idempotency_keys where expires_at < now();
  return query
    update public.customer_exports
       set object_key = null, status = case when status = 'ready' then 'expired' else status end
     where object_key is not null and expires_at is not null and expires_at <= now()
     returning object_key;
end $$;
grant create on schema public to lp_maintenance;
alter function purge_expired_ops_rows() owner to lp_maintenance;
revoke create on schema public from lp_maintenance;
revoke all on function purge_expired_ops_rows() from public;
grant execute on function purge_expired_ops_rows() to lp_app;
