-- Phase 13 hardening (plan §28 P13, ADR 0016).

-- TOTP replay protection (RFC 6238 §5.2, recommended in P2): the last accepted 30-second time step per
-- user. A code whose step is not newer is refused, so an observed code cannot be used a second time.
alter table users add column mfa_last_totp_step bigint;

-- Key rotation (plan §12.4, runbook docs/runbooks/key-rotation.md): tenants whose active QR credentials
-- are hashed with an older token pepper or derived with an older QR key. Tenant ids only; the per-tenant
-- job then works inside that tenant's RLS context.
grant select (tenant_id, kind, status, hash_key_version, derivation_key_version) on customer_credentials to lp_resolver;
create function tenants_with_stale_credentials(p_pepper_version int, p_qr_version int)
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select distinct tenant_id from customer_credentials
   where kind = 'qr' and status = 'active'
     and (hash_key_version <> p_pepper_version or derivation_key_version is distinct from p_qr_version)
$$;
revoke all on function tenants_with_stale_credentials(int, int) from public;
grant execute on function tenants_with_stale_credentials(int, int) to lp_app;
grant create on schema public to lp_resolver;
alter function tenants_with_stale_credentials(int, int) owner to lp_resolver;
revoke create on schema public from lp_resolver;
