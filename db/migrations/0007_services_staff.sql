-- 0007_services_staff (plan §9.3 services/roster/attributes, §10.5 idempotency) — Phase 4.
-- Services and the staff roster are generic: duration and staff are optional (§13.8, §13.10).
-- idempotency_keys moves here from §9.8 because the category change (P4) is the first IK endpoint.

-- ── Staff roster [MS]: people who perform services; login is optional (DEC-31) ──
create table staff_members (
  id            uuid primary key,
  tenant_id     uuid not null references tenants(id),
  display_name  text not null check (length(display_name) between 1 and 80),
  title         text check (length(title) <= 60),
  membership_id uuid,
  status        text not null default 'active' check (status in ('active','inactive')),
  display_order int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, membership_id) references tenant_memberships (tenant_id, id)
);
select enable_tenant_rls('staff_members'); select attach_updated_at('staff_members');
create unique index staff_members_membership on staff_members (tenant_id, membership_id) where membership_id is not null;

-- ── Services [MS] ──
create table services (
  id                 uuid primary key,
  tenant_id          uuid not null references tenants(id),
  name               text not null check (length(name) between 1 and 80),
  description        text check (length(description) <= 500),
  price_type         text not null default 'fixed' check (price_type in ('fixed','from','variable','free')),
  price_minor        bigint check (price_minor >= 0),
  duration_minutes   int check (duration_minutes between 1 and 1440),
  status             text not null default 'active' check (status in ('active','archived')),
  display_order      int not null default 0,
  source_template_id uuid references category_service_templates(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name),
  check ((price_type in ('fixed','from')) = (price_minor is not null)),
  check (price_type <> 'free' or price_minor is null)
);
select enable_tenant_rls('services'); select attach_updated_at('services');
create index services_order on services (tenant_id, status, display_order);

create table service_staff (
  tenant_id       uuid not null,
  service_id      uuid not null,
  staff_member_id uuid not null,
  created_at      timestamptz not null default now(),
  primary key (service_id, staff_member_id),
  foreign key (tenant_id, service_id)      references services (tenant_id, id),
  foreign key (tenant_id, staff_member_id) references staff_members (tenant_id, id)
);
select enable_tenant_rls('service_staff');
create index service_staff_member on service_staff (tenant_id, staff_member_id);

-- ── Typed category attributes on services [MS] ──
create table service_attribute_values (
  tenant_id     uuid not null,
  service_id    uuid not null,
  definition_id uuid not null references service_attribute_definitions(id),
  value_text    text check (length(value_text) <= 200),
  value_integer bigint,
  value_decimal numeric(14,3),
  value_boolean boolean,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (service_id, definition_id),
  foreign key (tenant_id, service_id) references services (tenant_id, id),
  check (num_nonnulls(value_text, value_integer, value_decimal, value_boolean) = 1)
);
select enable_tenant_rls('service_attribute_values'); select attach_updated_at('service_attribute_values');
create index service_attribute_values_definition on service_attribute_values (tenant_id, definition_id);
-- The service layer checks that the definition belongs to the tenant's current category, that the data
-- type matches the populated column and that enum values are allowed. Values of a former category are
-- kept but hidden (DEC-26, §14.6).

grant select, insert, update on staff_members, services to lp_app;
grant select, insert, delete on service_staff to lp_app;
grant select, insert, update, delete on service_attribute_values to lp_app;
grant select on staff_members, services, service_staff, service_attribute_values to lp_platform;

-- ── Idempotency (§10.5) ──
create table idempotency_keys (
  tenant_id       uuid  not null references tenants(id),
  key             text  not null check (key ~ '^[A-Za-z0-9_-]{16,64}$'),
  membership_id   uuid  not null,
  endpoint        text  not null,
  request_hash    bytea not null,
  response_status int,
  response_body   jsonb,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '48 hours',
  primary key (tenant_id, key),
  foreign key (tenant_id, membership_id) references tenant_memberships (tenant_id, id),
  check ((response_status is null) = (response_body is null))
);
select enable_tenant_rls('idempotency_keys');
create index idempotency_expiry on idempotency_keys (expires_at);
grant select, insert, update on idempotency_keys to lp_app;
grant select on idempotency_keys to lp_platform;
