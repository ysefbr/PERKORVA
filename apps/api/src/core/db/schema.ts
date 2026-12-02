import type { ColumnType, Generated } from 'kysely';

/**
 * Kysely typing of the database (plan §9). Tables are added as their migrations land.
 * Nullable<T>: selectable as T | null, optional on insert.
 */
type Nullable<T> = ColumnType<T | null, T | null | undefined, T | null>;
type Timestamp = ColumnType<Date, Date | string, Date | string>;
type DefaultTimestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type WithDefault<T> = ColumnType<T, T | undefined, T>;

export interface UsersTable {
  id: string;
  email: string;
  email_verified_at: Nullable<Date>;
  password_hash: string;
  full_name: string;
  locale: WithDefault<'fr' | 'ar' | 'en'>;
  mfa_totp_secret_enc: Nullable<Buffer>;
  mfa_key_version: Nullable<number>;
  mfa_enabled_at: Nullable<Date>;
  mfa_recovery_code_hashes: WithDefault<string[]>;
  status: WithDefault<'active' | 'locked' | 'disabled'>;
  failed_login_count: WithDefault<number>;
  locked_until: Nullable<Date>;
  password_changed_at: DefaultTimestamp;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type SessionScope = 'tenant_app' | 'platform';

export interface SessionsTable {
  id: string;
  token_hash: Buffer;
  csrf_token_hash: Buffer;
  user_id: string;
  scope: SessionScope;
  mfa_verified_at: Nullable<Date>;
  reauthenticated_at: Nullable<Date>;
  ip: Nullable<string>;
  user_agent: Nullable<string>;
  created_at: Generated<Date>;
  last_seen_at: DefaultTimestamp;
  idle_expires_at: Timestamp;
  expires_at: Timestamp;
  revoked_at: Nullable<Date>;
  revoked_reason: Nullable<'logout' | 'password_reset' | 'mfa_reset' | 'admin' | 'user_disabled' | 'rotation'>;
}

export interface AuthTokensTable {
  id: string;
  user_id: string;
  purpose: 'email_verify' | 'password_reset' | 'mfa_reset';
  token_hash: Buffer;
  expires_at: Timestamp;
  consumed_at: Nullable<Date>;
  created_at: Generated<Date>;
}

export type PlatformRole = 'super_admin' | 'support' | 'billing_admin';

export interface PlatformRoleAssignmentsTable {
  id: string;
  user_id: string;
  role: PlatformRole;
  granted_by: Nullable<string>;
  created_at: Generated<Date>;
  revoked_at: Nullable<Date>;
  revoked_by: Nullable<string>;
}

export type AuthEventType =
  | 'login_success'
  | 'login_failure'
  | 'lockout'
  | 'logout'
  | 'mfa_success'
  | 'mfa_failure'
  | 'password_reset_requested'
  | 'password_reset'
  | 'mfa_enabled'
  | 'mfa_disabled'
  | 'mfa_reset';

export interface AuthEventsTable {
  id: string;
  user_id: Nullable<string>;
  email_hash: Nullable<Buffer>;
  event: AuthEventType;
  surface: SessionScope;
  ip: Nullable<string>;
  user_agent: Nullable<string>;
  created_at: Generated<Date>;
}

export interface RateLimitCountersTable {
  bucket_key: string;
  window_start: Timestamp;
  count: number;
  expires_at: Timestamp;
}

export interface AuditLogsTable {
  id: string;
  tenant_id: Nullable<string>;
  actor_type: 'user' | 'platform' | 'system' | 'customer';
  actor_user_id: Nullable<string>;
  actor_membership_id: Nullable<string>;
  action: string;
  target_type: Nullable<string>;
  target_id: Nullable<string>;
  reason: Nullable<string>;
  metadata: WithDefault<Record<string, unknown>>;
  ip: Nullable<string>;
  user_agent: Nullable<string>;
  request_id: Nullable<string>;
  created_at: Generated<Date>;
}

export interface Database {
  users: UsersTable;
  sessions: SessionsTable;
  auth_tokens: AuthTokensTable;
  platform_role_assignments: PlatformRoleAssignmentsTable;
  auth_events: AuthEventsTable;
  rate_limit_counters: RateLimitCountersTable;
  audit_logs: AuditLogsTable;
}
