-- Apple pass authentication-key rotation (plan §12.4, runbook docs/runbooks/key-rotation.md).
-- Devices authenticate with the token embedded in the pass they hold, so a new token is handed over in two
-- steps: the rotation job stores the NEW token's hash as pending and pushes an update; the device fetches
-- it with its old token and receives the new one; its first request with the new token promotes it.
alter table wallet_passes
  add column pending_auth_token_hash bytea,
  add column pending_auth_key_version smallint,
  add constraint wallet_passes_pending_auth_pair check ((pending_auth_token_hash is null) = (pending_auth_key_version is null)),
  add constraint wallet_passes_pending_auth_apple check (provider = 'apple' or pending_auth_token_hash is null);

grant select (pending_auth_token_hash, pending_auth_key_version) on wallet_passes to lp_resolver;

-- The PassKit lookup returns the pending hash too (return type changes: drop and recreate).
drop function resolve_wallet_pass(text, text);
create function resolve_wallet_pass(p_provider text, p_serial text)
returns table (tenant_id uuid, pass_id uuid, customer_id uuid, status text, auth_token_hash bytea, auth_key_version smallint,
               pending_auth_token_hash bytea, pending_auth_key_version smallint)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select p.tenant_id, p.id, p.customer_id, p.status, p.auth_token_hash, p.auth_key_version, p.pending_auth_token_hash, p.pending_auth_key_version
    from public.wallet_passes p
   where p.provider = p_provider and p.serial_number = p_serial;
$$;

-- Rotation fan-out: tenants with active Apple passes still on another key version (ids only).
create function tenants_with_stale_apple_auth(p_version int)
returns setof uuid
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select distinct p.tenant_id from public.wallet_passes p
   where p.provider = 'apple' and p.status = 'active'
     and p.auth_key_version <> p_version and p.pending_auth_token_hash is null;
$$;

grant create on schema public to lp_resolver;
alter function resolve_wallet_pass(text, text) owner to lp_resolver;
alter function tenants_with_stale_apple_auth(int) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function resolve_wallet_pass(text, text) from public;
revoke all on function tenants_with_stale_apple_auth(int) from public;
grant execute on function resolve_wallet_pass(text, text) to lp_app;
grant execute on function tenants_with_stale_apple_auth(int) to lp_app;
