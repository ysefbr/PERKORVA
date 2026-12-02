-- 0004_categories_tenancy (plan §9.3, V2.1). Services, staff roster and attribute values arrive in P4;
-- uploads arrive with object storage. Numbered 0004 here (ADR 0004).

-- ── Localized display text for platform reference data: {"fr": …, "ar": …, "en": …}, "fr" required ──
create function is_localized_text(j jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(j) = 'object' and j ? 'fr'
     and not exists (select 1 from jsonb_object_keys(j) k where k not in ('fr','ar','en'))
$$;
grant execute on function is_localized_text(jsonb) to lp_app, lp_platform;

-- ═════════════════════ Business categories (global, platform-managed) ═════════════════════
create table business_categories (
  id                          uuid primary key default gen_random_uuid(),
  code                        text not null unique check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name                        jsonb not null check (is_localized_text(name)),
  description                 jsonb check (description is null or is_localized_text(description)),
  icon_key                    text not null check (icon_key ~ '^[a-z0-9-]{1,40}$'),
  status                      text not null default 'active' check (status in ('active','hidden','retired')),
  default_unit_label_singular jsonb not null check (is_localized_text(default_unit_label_singular)),
  default_unit_label_plural   jsonb not null check (is_localized_text(default_unit_label_plural)),
  capabilities                text[] not null default '{}'
                              check (capabilities <@ array['service_attributes','appointments','vehicles',
                                                           'prepaid_packages','product_sales']::text[]),
  sort_order                  int not null default 0,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);
select attach_updated_at('business_categories');

create table category_service_templates (
  id                       uuid primary key default gen_random_uuid(),
  category_id              uuid not null references business_categories(id),
  name                     jsonb not null check (is_localized_text(name)),
  description              jsonb check (description is null or is_localized_text(description)),
  price_type               text not null default 'fixed' check (price_type in ('fixed','from','variable','free')),
  default_price_minor      bigint check (default_price_minor >= 0),
  default_duration_minutes int check (default_duration_minutes between 1 and 1440),
  loyalty_eligible         boolean not null default true,
  loyalty_points           int check (loyalty_points between 1 and 1000),
  sort_order               int not null default 0,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check ((price_type in ('fixed','from')) = (default_price_minor is not null))
);
select attach_updated_at('category_service_templates');
create index category_service_templates_cat on category_service_templates (category_id, sort_order);

create table category_loyalty_templates (
  id                            uuid primary key default gen_random_uuid(),
  category_id                   uuid not null references business_categories(id),
  code                          text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  is_default                    boolean not null default false,
  name                          jsonb not null check (is_localized_text(name)),
  earning_model                 text not null check (earning_model in ('per_visit','per_service','per_amount')),
  points_per_visit              int check (points_per_visit between 1 and 1000),
  amount_unit_minor             bigint check (amount_unit_minor >= 1),
  points_per_amount_unit        int check (points_per_amount_unit between 1 and 1000),
  max_points_per_visit          int check (max_points_per_visit between 1 and 100000),
  amount_review_threshold_minor bigint check (amount_review_threshold_minor >= 1),
  required_points               int not null check (required_points between 1 and 10000),
  reward_type                   text not null check (reward_type in ('free_service','discount_percent','discount_amount','custom')),
  reward_name                   jsonb not null check (is_localized_text(reward_name)),
  reward_service_template_id    uuid references category_service_templates(id),
  reward_discount_bp            int check (reward_discount_bp between 1 and 10000),
  reward_amount_minor           bigint check (reward_amount_minor >= 1),
  reward_validity_days          int check (reward_validity_days between 1 and 730),
  min_minutes_between_visits    int not null default 0 check (min_minutes_between_visits between 0 and 10080),
  unit_label_singular           jsonb check (unit_label_singular is null or is_localized_text(unit_label_singular)),
  unit_label_plural             jsonb check (unit_label_plural is null or is_localized_text(unit_label_plural)),
  sort_order                    int not null default 0,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  unique (category_id, code),
  constraint template_earning_fields check (case earning_model
    when 'per_visit'   then points_per_visit is not null and amount_unit_minor is null
                        and points_per_amount_unit is null and max_points_per_visit is null
                        and amount_review_threshold_minor is null
    when 'per_service' then points_per_visit is null and amount_unit_minor is null
                        and points_per_amount_unit is null and amount_review_threshold_minor is null
    when 'per_amount'  then points_per_visit is null and amount_unit_minor is not null
                        and points_per_amount_unit is not null and max_points_per_visit is not null
  end),
  constraint template_cap_bound check (max_points_per_visit is null or max_points_per_visit <= required_points * 10),
  constraint template_reward_fields check (case reward_type
    when 'free_service'     then reward_discount_bp is null and reward_amount_minor is null
    when 'discount_percent' then reward_service_template_id is null and reward_discount_bp is not null and reward_amount_minor is null
    when 'discount_amount'  then reward_service_template_id is null and reward_discount_bp is null and reward_amount_minor is not null
    when 'custom'           then reward_service_template_id is null and reward_discount_bp is null and reward_amount_minor is null
  end)
);
select attach_updated_at('category_loyalty_templates');
create unique index category_loyalty_one_default on category_loyalty_templates (category_id) where is_default;

create table service_attribute_definitions (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references business_categories(id),
  key          text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label        jsonb not null check (is_localized_text(label)),
  help_text    jsonb check (help_text is null or is_localized_text(help_text)),
  data_type    text not null check (data_type in ('text','integer','decimal','boolean','enum')),
  enum_options jsonb,
  is_required  boolean not null default false,
  status       text not null default 'active' check (status in ('active','retired')),
  sort_order   int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (category_id, key),
  unique (category_id, id),
  check ((data_type = 'enum') = (enum_options is not null and jsonb_typeof(enum_options) = 'array'))
);
select attach_updated_at('service_attribute_definitions');

grant select on business_categories, category_service_templates, category_loyalty_templates,
                service_attribute_definitions to lp_app;
grant select, insert, update on business_categories, category_service_templates, category_loyalty_templates,
                                service_attribute_definitions to lp_platform;

-- ═════════════════════ Tenants ═════════════════════
create table tenants (
  id                uuid primary key,
  category_id       uuid not null references business_categories(id),
  slug              citext not null unique check (slug ~ '^[a-z0-9](-?[a-z0-9]){2,39}$'),
  name              text not null check (length(name) between 2 and 80),
  legal_name        text check (length(legal_name) <= 160),
  tax_identifier    text check (length(tax_identifier) <= 40),
  billing_email     citext,
  contact_email     citext,
  status            text not null default 'pending'
                    check (status in ('pending','trial','active','past_due','suspended','cancelled','archived')),
  status_changed_at timestamptz not null default now(),
  trial_ends_at     timestamptz,
  grace_ends_at     timestamptz,
  cancelled_at      timestamptz,
  archived_at       timestamptz,
  purged_at         timestamptz,
  country_code      char(2) not null default 'TN',
  currency          char(3) not null default 'TND' check (currency ~ '^[A-Z]{3}$'),
  timezone          text not null default 'Africa/Tunis',
  locale            text not null default 'fr' check (locale in ('fr','ar','en')),
  phone_e164        text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  website_url       text check (website_url ~ '^https://'),
  address           jsonb,
  branding          jsonb not null default '{}'::jsonb,
  settings          jsonb not null default '{}'::jsonb,
  onboarding_step   text not null default 'category'
                    check (onboarding_step in ('category','business_details','services','plan','loyalty','staff','activate','done')),
  created_by        uuid not null references users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (status <> 'trial'     or trial_ends_at is not null),
  check (status <> 'past_due'  or grace_ends_at is not null),
  check (status <> 'cancelled' or cancelled_at is not null),
  check (status <> 'archived'  or archived_at  is not null),
  check (purged_at is null or status = 'archived')
);
alter table tenants enable row level security;
alter table tenants force row level security;
create policy tenant_self on tenants for all to lp_app
  using (id = app_current_tenant()) with check (id = app_current_tenant());
select attach_updated_at('tenants');
create index tenants_status   on tenants (status);
create index tenants_category on tenants (category_id);
grant select, insert, update on tenants to lp_app;
grant select, update on tenants to lp_platform;

create table tenant_capability_overrides (
  tenant_id  uuid not null references tenants(id),
  capability text not null check (capability in ('service_attributes','appointments','vehicles','prepaid_packages','product_sales')),
  enabled    boolean not null,
  reason     text not null check (length(reason) >= 5),
  set_by     uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, capability)
);
select enable_tenant_rls('tenant_capability_overrides'); select attach_updated_at('tenant_capability_overrides');
grant select on tenant_capability_overrides to lp_app;
grant select, insert, update, delete on tenant_capability_overrides to lp_platform;

create table tenant_category_history (
  id                 uuid primary key,
  tenant_id          uuid not null references tenants(id),
  from_category_id   uuid not null references business_categories(id),
  to_category_id     uuid not null references business_categories(id),
  changed_by_user_id uuid not null references users(id),
  actor_type         text not null check (actor_type in ('user','platform')),
  reason             text check (length(reason) <= 500),
  impact             jsonb not null,
  preview_hash       bytea not null,
  created_at         timestamptz not null default now(),
  unique (tenant_id, id),
  check (from_category_id <> to_category_id)
);
select enable_tenant_rls('tenant_category_history'); select make_append_only('tenant_category_history');
create index tenant_category_history_tenant on tenant_category_history (tenant_id, created_at desc);
grant select, insert on tenant_category_history to lp_app, lp_platform;

-- ═════════════════════ Memberships, locations, invitations ═════════════════════
create table tenant_memberships (
  id                uuid primary key,
  tenant_id         uuid not null references tenants(id),
  user_id           uuid not null references users(id),
  role              text not null check (role in ('owner','manager','staff')),
  status            text not null default 'active' check (status in ('active','suspended','removed')),
  extra_permissions text[] not null default '{}'
                    check (extra_permissions <@ array['loyalty:manage','loyalty:adjust','customers:export']::text[]),
  display_name      text check (length(display_name) <= 80),
  invited_by        uuid,
  removed_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, user_id),
  check ((status = 'removed') = (removed_at is not null)),
  check (role = 'manager' or cardinality(extra_permissions) = 0),
  foreign key (tenant_id, invited_by) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('tenant_memberships'); select attach_updated_at('tenant_memberships');
create index memberships_user on tenant_memberships (user_id) where status = 'active';
grant select, insert, update on tenant_memberships to lp_app;
grant select, update on tenant_memberships to lp_platform;

create table branches (
  id            uuid primary key,
  tenant_id     uuid not null references tenants(id),
  name          text not null check (length(name) between 1 and 80),
  address       jsonb,
  phone_e164    text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  latitude      numeric(9,6) check (latitude  between -90  and 90),
  longitude     numeric(9,6) check (longitude between -180 and 180),
  opening_hours jsonb,
  status        text not null default 'active' check (status in ('active','closed')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  check ((latitude is null) = (longitude is null))
);
select enable_tenant_rls('branches'); select attach_updated_at('branches');
grant select, insert, update on branches to lp_app;
grant select on branches to lp_platform;

create table membership_branches (
  tenant_id     uuid not null,
  membership_id uuid not null,
  branch_id     uuid not null,
  created_at    timestamptz not null default now(),
  primary key (membership_id, branch_id),
  foreign key (tenant_id, membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, branch_id)     references branches (tenant_id, id)
);
select enable_tenant_rls('membership_branches');
create index membership_branches_branch on membership_branches (tenant_id, branch_id);
grant select, insert, delete on membership_branches to lp_app;
grant select on membership_branches to lp_platform;

create table invitations (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  email                    citext not null,
  role                     text not null check (role in ('owner','manager','staff')),
  branch_ids               uuid[] not null default '{}',
  create_staff_profile     boolean not null default true,
  token_hash               bytea not null unique,
  status                   text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by_membership_id uuid not null,
  expires_at               timestamptz not null,
  accepted_at              timestamptz,
  accepted_user_id         uuid references users(id),
  revoked_at               timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, invited_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'accepted') = (accepted_at is not null and accepted_user_id is not null)),
  check ((status = 'revoked') = (revoked_at is not null))
);
select enable_tenant_rls('invitations'); select attach_updated_at('invitations');
create unique index invitations_pending_email on invitations (tenant_id, email) where status = 'pending';
grant select, insert, update on invitations to lp_app;
grant select on invitations to lp_platform;

-- Member profile view (plan §5.5): RLS of tenant_memberships applies through security_invoker.
create view v_member_profiles with (security_invoker = on) as
  select m.tenant_id, m.id as membership_id, m.user_id, m.role, m.status, m.extra_permissions,
         coalesce(m.display_name, u.full_name) as display_name, u.email
  from tenant_memberships m join users u on u.id = m.user_id;
grant select on v_member_profiles to lp_app, lp_platform;

-- ═════════════════════ Resolvers (plan §5.6): narrow, owned by lp_resolver ═════════════════════
grant select (id, slug, name, status, category_id) on tenants to lp_resolver;
grant select (id, tenant_id, user_id, role, status, extra_permissions) on tenant_memberships to lp_resolver;
grant select (tenant_id, membership_id, branch_id) on membership_branches to lp_resolver;
grant select (id, code) on business_categories to lp_resolver;
grant select (id, tenant_id, email, role, status, expires_at, token_hash) on invitations to lp_resolver;

create function resolve_memberships_for_user(p_user uuid)
returns table (tenant_id uuid, slug text, tenant_name text, tenant_status text, category_code text,
               membership_id uuid, role text)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.slug::text, t.name, t.status, c.code, m.id, m.role
  from public.tenant_memberships m
  join public.tenants t on t.id = m.tenant_id
  join public.business_categories c on c.id = t.category_id
  where m.user_id = p_user and m.status = 'active' and t.status <> 'archived'
  order by t.name
$$;

create function resolve_membership(p_user uuid, p_slug text)
returns table (tenant_id uuid, tenant_status text, category_id uuid, membership_id uuid, role text,
               extra_permissions text[], branch_ids uuid[])
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.status, t.category_id, m.id, m.role, m.extra_permissions,
         coalesce((select array_agg(mb.branch_id) from public.membership_branches mb
                   where mb.tenant_id = m.tenant_id and mb.membership_id = m.id), '{}')
  from public.tenants t
  join public.tenant_memberships m on m.tenant_id = t.id
  where t.slug = p_slug::public.citext and m.user_id = p_user and m.status = 'active' and t.status <> 'archived'
$$;

create function is_slug_available(p_slug text) returns boolean
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$ select not exists (select 1 from public.tenants t where t.slug = p_slug::public.citext) $$;

create function resolve_invitation(p_hash bytea)
returns table (tenant_id uuid, invitation_id uuid, email text, role text, status text, expires_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select i.tenant_id, i.id, i.email::text, i.role, i.status, i.expires_at
  from public.invitations i where i.token_hash = p_hash
$$;

-- ALTER … OWNER requires the new owner to hold CREATE on the schema at that moment only.
grant create on schema public to lp_resolver;
do $$
declare f text;
begin
  foreach f in array array['resolve_memberships_for_user(uuid)', 'resolve_membership(uuid, text)',
                           'is_slug_available(text)', 'resolve_invitation(bytea)'] loop
    execute format('alter function %s owner to lp_resolver', f);
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to lp_app', f);
  end loop;
end $$;

revoke create on schema public from lp_resolver;
