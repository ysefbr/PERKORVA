-- 0011_public_join (plan §13.1, §19.9) — Phase 7.
-- Public self sign-up (`card.DOMAIN/j/{slug}`) starts from a slug, without a session. This resolver
-- returns only the tenant id and status for a non-archived slug; everything else is then read under
-- that tenant's RLS context (tenants.tenant_self policy), like resolve_card_link (§5.6).
grant select (id, slug, status) on tenants to lp_resolver;

create function resolve_public_tenant(p_slug text)
returns table (tenant_id uuid, tenant_status text)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.status from public.tenants t where t.slug = p_slug and t.status <> 'archived';
$$;

grant create on schema public to lp_resolver;
alter function resolve_public_tenant(text) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function resolve_public_tenant(text) from public;
grant execute on function resolve_public_tenant(text) to lp_app;
