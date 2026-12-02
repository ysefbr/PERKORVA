-- 0008_customers (plan §9.6, §5.6 resolve_card_link) — Phase 5.
-- Customer fields are universal; category-specific customer data belongs to future extensions (§13.1).

create table customers (
  id                       uuid primary key,
  tenant_id                uuid not null references tenants(id),
  member_code              text not null check (member_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  first_name               text not null check (length(first_name) between 1 and 60),
  last_name                text check (length(last_name) <= 60),
  phone_e164               text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  email                    citext,
  preferred_locale         text check (preferred_locale in ('fr','ar','en')),
  status                   text not null default 'active' check (status in ('active','deactivated','anonymized')),
  source                   text not null check (source in ('staff','self_signup','import')),
  home_branch_id           uuid,
  marketing_consent_at     timestamptz,
  marketing_channels       text[] not null default '{}'
                           check (marketing_channels <@ array['email','sms','whatsapp']::text[]),
  last_visit_at            timestamptz,
  deactivated_at           timestamptz,
  deactivation_reason      text check (length(deactivation_reason) <= 500),
  anonymized_at            timestamptz,
  created_by_membership_id uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, member_code),
  foreign key (tenant_id, home_branch_id) references branches (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check (marketing_consent_at is not null or cardinality(marketing_channels) = 0),
  check ((status = 'deactivated') = (deactivated_at is not null and anonymized_at is null)),
  check ((status = 'anonymized') = (anonymized_at is not null)),
  check (status <> 'anonymized' or (phone_e164 is null and email is null and last_name is null))
);
select enable_tenant_rls('customers'); select attach_updated_at('customers');
create unique index customers_phone_uq on customers (tenant_id, phone_e164) where phone_e164 is not null;
create index customers_name_search on customers using gin (tenant_id, (first_name || ' ' || coalesce(last_name, '')) gin_trgm_ops);
create index customers_recent      on customers (tenant_id, created_at desc, id desc);
create index customers_inactive    on customers (tenant_id, last_visit_at) where status = 'active';

create table customer_credentials (
  id                       uuid primary key,
  tenant_id                uuid not null,
  customer_id              uuid not null,
  kind                     text not null check (kind in ('card_link','qr')),
  token_hash               bytea not null unique,
  hash_key_version         smallint not null,
  derivation_key_version   smallint,
  token_hint               text not null check (length(token_hint) = 4),
  status                   text not null default 'active' check (status in ('active','revoked')),
  revoked_at               timestamptz,
  revoked_reason           text check (revoked_reason in ('rotated','customer_deactivated','customer_anonymized',
                                                         'key_rotation','tenant_archived')),
  revoked_by_membership_id uuid,
  last_used_at             timestamptz,
  created_by_membership_id uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, revoked_by_membership_id) references tenant_memberships (tenant_id, id),
  foreign key (tenant_id, created_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((kind = 'qr') = (derivation_key_version is not null)),
  check ((status = 'revoked') = (revoked_at is not null and revoked_reason is not null))
);
select enable_tenant_rls('customer_credentials'); select attach_updated_at('customer_credentials');
create unique index credentials_one_active on customer_credentials (tenant_id, customer_id, kind) where status = 'active';

create table customer_consent_events (
  id                  uuid primary key,
  tenant_id           uuid not null,
  customer_id         uuid not null,
  granted             boolean not null,
  channels            text[] not null default '{}' check (channels <@ array['email','sms','whatsapp']::text[]),
  source              text not null check (source in ('card','staff','self_signup','anonymization')),
  actor_membership_id uuid,
  ip                  inet,
  created_at          timestamptz not null default now(),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, actor_membership_id) references tenant_memberships (tenant_id, id),
  check (granted or cardinality(channels) = 0)
);
select enable_tenant_rls('customer_consent_events'); select make_append_only('customer_consent_events');
create index consent_customer on customer_consent_events (tenant_id, customer_id, created_at desc);

create table customer_exports (
  id                         uuid primary key,
  tenant_id                  uuid not null,
  requested_by_membership_id uuid not null,
  filters                    jsonb not null default '{}'::jsonb,
  status                     text not null default 'queued' check (status in ('queued','running','ready','failed','expired')),
  object_key                 text,
  row_count                  int check (row_count >= 0),
  error                      text,
  completed_at               timestamptz,
  expires_at                 timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, requested_by_membership_id) references tenant_memberships (tenant_id, id),
  check ((status = 'ready') = (object_key is not null and completed_at is not null and expires_at is not null))
);
select enable_tenant_rls('customer_exports'); select attach_updated_at('customer_exports');

grant select, insert, update on customers, customer_credentials, customer_exports to lp_app;
grant select, insert on customer_consent_events to lp_app;
grant select on customers, customer_credentials, customer_consent_events, customer_exports to lp_platform;

-- ── resolve_card_link (§5.6): public bearer lookup; returns ids and statuses only, never personal data.
-- Includes revoked rows so the API can answer 410 CARD_LINK_REPLACED / CARD_INACTIVE.
grant select (id, tenant_id, customer_id, kind, token_hash, status, revoked_reason) on customer_credentials to lp_resolver;
grant select (tenant_id, id, status) on customers to lp_resolver;

create function resolve_card_link(p_hash bytea)
returns table (tenant_id uuid, customer_id uuid, credential_id uuid, credential_status text,
               revoked_reason text, customer_status text, tenant_status text)
language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select c.tenant_id, c.customer_id, c.id, c.status, c.revoked_reason, cu.status, t.status
  from public.customer_credentials c
  join public.customers cu on cu.tenant_id = c.tenant_id and cu.id = c.customer_id
  join public.tenants   t  on t.id = c.tenant_id
  where c.token_hash = p_hash and c.kind = 'card_link';
$$;

grant create on schema public to lp_resolver;
alter function resolve_card_link(bytea) owner to lp_resolver;
revoke create on schema public from lp_resolver;
revoke all on function resolve_card_link(bytea) from public;
grant execute on function resolve_card_link(bytea) to lp_app;
