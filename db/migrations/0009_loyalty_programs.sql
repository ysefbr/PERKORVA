-- 0009_loyalty_programs (plan §9.7, file name there: 0007_loyalty_programs) — Phase 6.
-- Each earning model and each reward type owns an EXCLUSIVE set of columns: the other models' and
-- types' columns must be NULL. Enforced by CASE checks and commit-time triggers; the API's Zod
-- schemas (packages/contracts/src/loyalty.ts) encode the same rules and answer 400 first.

create table loyalty_programs (
  id                 uuid primary key,
  tenant_id          uuid not null references tenants(id),
  status             text not null default 'draft' check (status in ('draft','active','paused')),
  current_version_id uuid,
  activated_at       timestamptz,
  paused_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  check (status = 'draft' or current_version_id is not null),
  check ((status = 'paused') = (paused_at is not null))
);
select enable_tenant_rls('loyalty_programs'); select attach_updated_at('loyalty_programs');
-- MVP: one program per tenant; dropping this index later enables multiple programs without migrating history.
create unique index loyalty_one_program_per_tenant on loyalty_programs (tenant_id);

create table loyalty_program_versions (                    -- immutable (append-only trigger)
  id                            uuid primary key,
  tenant_id                     uuid not null,
  program_id                    uuid not null,
  version_no                    int  not null check (version_no >= 1),
  source_template_id            uuid references category_loyalty_templates(id),   -- provenance only
  earning_model                 text not null check (earning_model in ('per_visit','per_service','per_amount')),
  points_per_visit              int    check (points_per_visit between 1 and 1000),
  amount_unit_minor             bigint check (amount_unit_minor >= 1),
  points_per_amount_unit        int    check (points_per_amount_unit between 1 and 1000),
  max_points_per_visit          int    check (max_points_per_visit between 1 and 100000),
  amount_review_threshold_minor bigint check (amount_review_threshold_minor >= 1),
  all_services_eligible         boolean not null default false,
  required_points               int  not null check (required_points between 1 and 10000),
  unit_label_singular           text not null check (length(unit_label_singular) between 1 and 30),
  unit_label_plural             text not null check (length(unit_label_plural) between 1 and 30),
  reward_type                   text not null check (reward_type in ('free_service','discount_percent','discount_amount','custom')),
  reward_name                   text not null check (length(reward_name) between 1 and 80),
  reward_description            text check (length(reward_description) <= 500),
  reward_service_id             uuid,
  reward_discount_bp            int    check (reward_discount_bp between 1 and 10000),
  reward_amount_minor           bigint check (reward_amount_minor >= 1),
  reward_validity_days          int    check (reward_validity_days between 1 and 730),
  min_minutes_between_visits    int  not null default 0 check (min_minutes_between_visits between 0 and 10080),
  created_by_membership_id      uuid not null,
  created_at                    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (program_id, version_no),
  foreign key (tenant_id, program_id) references loyalty_programs (tenant_id, id),
  foreign key (tenant_id, reward_service_id) references services (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  constraint version_earning_fields check (case earning_model
    when 'per_visit'   then points_per_visit is not null
                        and amount_unit_minor is null and points_per_amount_unit is null
                        and max_points_per_visit is null and amount_review_threshold_minor is null
    when 'per_service' then points_per_visit is null
                        and amount_unit_minor is null and points_per_amount_unit is null
                        and amount_review_threshold_minor is null
                        and not all_services_eligible
    when 'per_amount'  then points_per_visit is null
                        and amount_unit_minor is not null and points_per_amount_unit is not null
                        and max_points_per_visit is not null
  end),
  constraint version_cap_bound check (max_points_per_visit is null or max_points_per_visit <= required_points * 10),
  constraint version_reward_fields check (case reward_type
    when 'free_service'     then reward_service_id is not null  and reward_discount_bp is null     and reward_amount_minor is null
    when 'discount_percent' then reward_service_id is null      and reward_discount_bp is not null and reward_amount_minor is null
    when 'discount_amount'  then reward_service_id is null      and reward_discount_bp is null     and reward_amount_minor is not null
    when 'custom'           then reward_service_id is null      and reward_discount_bp is null     and reward_amount_minor is null
  end)
);
select enable_tenant_rls('loyalty_program_versions'); select make_append_only('loyalty_program_versions');

alter table loyalty_programs add foreign key (tenant_id, current_version_id)
  references loyalty_program_versions (tenant_id, id) deferrable initially deferred;

create table loyalty_program_version_services (            -- immutable; eligibility (+ points for per_service)
  tenant_id          uuid not null,
  program_version_id uuid not null,
  service_id         uuid not null,
  points             int check (points between 1 and 1000),   -- NULL except for per_service
  created_at         timestamptz not null default now(),
  primary key (program_version_id, service_id),
  foreign key (tenant_id, program_version_id) references loyalty_program_versions (tenant_id, id),
  foreign key (tenant_id, service_id) references services (tenant_id, id)
);
select enable_tenant_rls('loyalty_program_version_services'); select make_append_only('loyalty_program_version_services');

-- Per row: points required for per_service, forbidden otherwise (the version row is inserted first).
create function version_service_points_match_model() returns trigger language plpgsql as $$
declare v_model text; v_all boolean;
begin
  select earning_model, all_services_eligible into v_model, v_all
    from loyalty_program_versions where tenant_id = new.tenant_id and id = new.program_version_id;
  if v_model is null then
    raise exception 'version % not found', new.program_version_id using errcode = '23503';
  end if;
  if (v_model = 'per_service') <> (new.points is not null) then
    raise exception 'version service points must be % for model %',
      case when v_model = 'per_service' then 'set' else 'NULL' end, v_model using errcode = '23514';
  end if;
  if v_all then
    raise exception 'version % has all_services_eligible; service rows are not allowed', new.program_version_id
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger version_service_points_match_model before insert on loyalty_program_version_services
  for each row execute function version_service_points_match_model();

-- Commit time: every version has an eligibility definition.
create function assert_version_has_eligibility() returns trigger language plpgsql as $$
begin
  if not new.all_services_eligible and not exists
     (select 1 from loyalty_program_version_services s
       where s.tenant_id = new.tenant_id and s.program_version_id = new.id) then
    raise exception 'version % has no eligible services', new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger versions_have_eligibility after insert on loyalty_program_versions
  deferrable initially deferred for each row execute function assert_version_has_eligibility();

-- Commit time: a free_service reward points at an ACTIVE service when the version is created.
create function assert_reward_service_active() returns trigger language plpgsql as $$
begin
  if new.reward_type = 'free_service' and not exists
     (select 1 from services s where s.tenant_id = new.tenant_id and s.id = new.reward_service_id and s.status = 'active') then
    raise exception 'reward service % is not an active service', new.reward_service_id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger versions_reward_service_active after insert on loyalty_program_versions
  deferrable initially deferred for each row execute function assert_reward_service_active();

grant select, insert, update on loyalty_programs to lp_app;
grant select, insert on loyalty_program_versions, loyalty_program_version_services to lp_app;
grant select on loyalty_programs, loyalty_program_versions, loyalty_program_version_services to lp_platform;
