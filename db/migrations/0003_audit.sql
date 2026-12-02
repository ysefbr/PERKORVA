-- 0003_audit (plan §9.4; numbered 0003 here, see ADR 0004). Append-only, partitioned by month,
-- tenant RLS for lp_app; lp_platform (BYPASSRLS) writes platform events, incl. tenant_id NULL.

create table audit_logs (
  id                  uuid not null,
  tenant_id           uuid,
  actor_type          text not null check (actor_type in ('user','platform','system','customer')),
  actor_user_id       uuid,
  actor_membership_id uuid,
  action              text not null check (action ~ '^[a-z_]+\.[a-z_.]+$'),
  target_type         text,
  target_id           uuid,
  reason              text,
  metadata            jsonb not null default '{}'::jsonb,
  ip                  inet,
  user_agent          text,
  request_id          text,
  created_at          timestamptz not null default now(),
  primary key (created_at, id)
) partition by range (created_at);

select enable_tenant_rls('audit_logs');
select make_append_only('audit_logs');
create index audit_tenant_time on audit_logs (tenant_id, created_at desc);
create index audit_target      on audit_logs (tenant_id, target_type, target_id);

grant select, insert on audit_logs to lp_app, lp_platform;

-- Monthly partitions. Attaching a partition requires owning the parent, so this function is owned
-- by lp_owner (SECURITY DEFINER, fixed search_path) and only executable by the worker role (ADR 0004).
-- Partitions are never directly accessible: privileges go through the parent (and its RLS).
create function create_audit_partitions(p_months int) returns int
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  m date;
  part text;
  created int := 0;
begin
  if p_months < 0 or p_months > 24 then
    raise exception 'p_months out of range';
  end if;
  for i in 0..p_months loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := 'audit_logs_' || to_char(m, 'YYYYMM');
    if to_regclass('public.' || part) is null then
      execute format('create table public.%I partition of public.audit_logs for values from (%L) to (%L)',
                     part, m, (m + interval '1 month')::date);
      execute format('revoke all on public.%I from lp_app, lp_platform', part);
      created := created + 1;
    end if;
  end loop;
  return created;
end $$;
revoke all on function create_audit_partitions(int) from public;
grant execute on function create_audit_partitions(int) to lp_app;

select create_audit_partitions(3);
