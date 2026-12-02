-- 0001_foundation (plan §9.1, §5.4). Runs as lp_owner inside the migrator's transaction.

create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists btree_gin;

-- ── Tenant context helpers (fail closed: unset or '' → NULL → no row matches) ──
create function app_current_tenant() returns uuid
  language sql stable parallel safe
  as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

create function app_current_user() returns uuid
  language sql stable parallel safe
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

-- Policy expressions run with the querying role's privileges, so the app roles need EXECUTE.
grant execute on function app_current_tenant() to lp_app, lp_platform;
grant execute on function app_current_user()   to lp_app, lp_platform;

-- ── Standard tenant RLS: ENABLE + FORCE + one policy for lp_app ──
create function enable_tenant_rls(t regclass) returns void language plpgsql as $$
begin
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format(
    'create policy tenant_isolation on %s as permissive for all to lp_app
       using (tenant_id = app_current_tenant())
       with check (tenant_id = app_current_tenant())', t);
end $$;

-- ── updated_at maintenance ──
create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create function attach_updated_at(t regclass) returns void language plpgsql as $$
begin
  execute format('create trigger set_updated_at before update on %s
                  for each row execute function set_updated_at()', t);
end $$;

-- ── Append-only guard. Retention deletes run AS lp_maintenance (its SECURITY DEFINER functions or an
--    explicit SET ROLE), which is exempt. Mere membership (lp_owner is a member) is NOT enough. ──
create function reject_mutation() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_user = 'lp_maintenance' then
    return old;
  end if;
  raise exception '% is append-only (% rejected)', tg_table_name, tg_op using errcode = '0A000';
end $$;

create function make_append_only(t regclass) returns void language plpgsql as $$
begin
  execute format('create trigger append_only before update or delete on %s
                  for each row execute function reject_mutation()', t);
end $$;
