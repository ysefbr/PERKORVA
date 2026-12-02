-- 0002_identity (plan §9.2). Global identity tables: no RLS; access limited by grants and by the
-- auth module (lint-enforced). Tenant-facing modules read names through v_member_profiles (P3).

create table users (
  id                       uuid primary key,
  email                    citext not null unique,
  email_verified_at        timestamptz,
  password_hash            text not null,
  full_name                text not null check (length(full_name) between 1 and 120),
  locale                   text not null default 'fr' check (locale in ('fr','ar','en')),
  mfa_totp_secret_enc      bytea,
  mfa_key_version          smallint,
  mfa_enabled_at           timestamptz,
  mfa_recovery_code_hashes text[] not null default '{}',
  status                   text not null default 'active' check (status in ('active','locked','disabled')),
  failed_login_count       int  not null default 0 check (failed_login_count >= 0),
  locked_until             timestamptz,
  password_changed_at      timestamptz not null default now(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check ((mfa_enabled_at is null) = (mfa_totp_secret_enc is null)),
  check ((mfa_totp_secret_enc is null) = (mfa_key_version is null))
);
select attach_updated_at('users');

create table sessions (
  id                 uuid primary key,
  token_hash         bytea not null unique,                -- sha256(cookie value)
  csrf_token_hash    bytea not null,                       -- sha256(csrf token)
  user_id            uuid  not null references users(id) on delete cascade,
  scope              text  not null check (scope in ('tenant_app','platform')),
  mfa_verified_at    timestamptz,
  reauthenticated_at timestamptz,
  ip                 inet,
  user_agent         text check (length(user_agent) <= 512),
  created_at         timestamptz not null default now(),
  last_seen_at       timestamptz not null default now(),
  idle_expires_at    timestamptz not null,
  expires_at         timestamptz not null,
  revoked_at         timestamptz,
  revoked_reason     text check (revoked_reason in ('logout','password_reset','mfa_reset','admin','user_disabled','rotation')),
  check (idle_expires_at <= expires_at),
  check (scope <> 'platform' or mfa_verified_at is not null),
  check ((revoked_at is null) = (revoked_reason is null))
);
create index sessions_user_active on sessions (user_id) where revoked_at is null;
create index sessions_expiry      on sessions (expires_at);

create table auth_tokens (
  id          uuid primary key,
  user_id     uuid not null references users(id) on delete cascade,
  purpose     text not null check (purpose in ('email_verify','password_reset','mfa_reset')),
  token_hash  bytea not null unique,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index auth_tokens_user on auth_tokens (user_id, purpose) where consumed_at is null;

-- granted_by is NULL only for the bootstrap super admin created by the CLI (ADR 0004).
create table platform_role_assignments (
  id         uuid primary key,
  user_id    uuid not null references users(id),
  role       text not null check (role in ('super_admin','support','billing_admin')),
  granted_by uuid references users(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  check ((revoked_at is null) = (revoked_by is null)),
  check (granted_by is null or granted_by <> user_id)
);
create unique index platform_roles_active on platform_role_assignments (user_id, role) where revoked_at is null;

create table auth_events (
  id         uuid primary key,
  user_id    uuid references users(id) on delete set null,
  email_hash bytea,
  event      text not null check (event in ('login_success','login_failure','lockout','logout','mfa_success',
              'mfa_failure','password_reset_requested','password_reset','mfa_enabled','mfa_disabled','mfa_reset')),
  surface    text not null check (surface in ('tenant_app','platform')),
  ip         inet,
  user_agent text,
  created_at timestamptz not null default now()
);
select make_append_only('auth_events');
create index auth_events_user on auth_events (user_id, created_at desc);
create index auth_events_ip   on auth_events (ip, created_at desc);

create unlogged table rate_limit_counters (
  bucket_key   text        not null,
  window_start timestamptz not null,
  count        int         not null default 0 check (count >= 0),
  expires_at   timestamptz not null,
  primary key (bucket_key, window_start)
);
create index rate_limit_expiry on rate_limit_counters (expires_at);

-- Grants (plan §5.5)
grant select, insert, update on users, sessions, auth_tokens to lp_app;
grant insert on auth_events to lp_app;
grant select, insert, update, delete on rate_limit_counters to lp_app;
grant select on platform_role_assignments to lp_app;

grant select, update on users to lp_platform;
grant select, insert, update on sessions, auth_tokens to lp_platform;
grant select, insert on auth_events to lp_platform;
grant select, insert, update on platform_role_assignments to lp_platform;
grant select, insert, update, delete on rate_limit_counters to lp_platform;
