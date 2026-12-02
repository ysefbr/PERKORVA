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


export type Localized = { fr: string; ar?: string; en?: string };
export type TenantStatusName = 'pending' | 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'archived';
export type OnboardingStep = 'category' | 'business_details' | 'services' | 'plan' | 'loyalty' | 'staff' | 'activate' | 'done';

export interface BusinessCategoriesTable {
  id: Generated<string>;
  code: string;
  name: Localized;
  description: Nullable<Localized>;
  icon_key: string;
  status: WithDefault<'active' | 'hidden' | 'retired'>;
  default_unit_label_singular: Localized;
  default_unit_label_plural: Localized;
  capabilities: WithDefault<string[]>;
  sort_order: WithDefault<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CategoryServiceTemplatesTable {
  id: Generated<string>;
  category_id: string;
  name: Localized;
  description: Nullable<Localized>;
  price_type: WithDefault<'fixed' | 'from' | 'variable' | 'free'>;
  default_price_minor: Nullable<string>;
  default_duration_minutes: Nullable<number>;
  loyalty_eligible: WithDefault<boolean>;
  loyalty_points: Nullable<number>;
  sort_order: WithDefault<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CategoryLoyaltyTemplatesTable {
  id: Generated<string>;
  category_id: string;
  code: string;
  is_default: WithDefault<boolean>;
  name: Localized;
  earning_model: 'per_visit' | 'per_service' | 'per_amount';
  points_per_visit: Nullable<number>;
  amount_unit_minor: Nullable<string>;
  points_per_amount_unit: Nullable<number>;
  max_points_per_visit: Nullable<number>;
  amount_review_threshold_minor: Nullable<string>;
  required_points: number;
  reward_type: 'free_service' | 'discount_percent' | 'discount_amount' | 'custom';
  reward_name: Localized;
  reward_service_template_id: Nullable<string>;
  reward_discount_bp: Nullable<number>;
  reward_amount_minor: Nullable<string>;
  reward_validity_days: Nullable<number>;
  min_minutes_between_visits: WithDefault<number>;
  unit_label_singular: Nullable<Localized>;
  unit_label_plural: Nullable<Localized>;
  sort_order: WithDefault<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ServiceAttributeDefinitionsTable {
  id: Generated<string>;
  category_id: string;
  key: string;
  label: Localized;
  help_text: Nullable<Localized>;
  data_type: 'text' | 'integer' | 'decimal' | 'boolean' | 'enum';
  enum_options: Nullable<{ value: string; label: Localized }[]>;
  is_required: WithDefault<boolean>;
  status: WithDefault<'active' | 'retired'>;
  sort_order: WithDefault<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface TenantsTable {
  id: string;
  category_id: string;
  slug: string;
  name: string;
  legal_name: Nullable<string>;
  tax_identifier: Nullable<string>;
  billing_email: Nullable<string>;
  contact_email: Nullable<string>;
  status: WithDefault<TenantStatusName>;
  status_changed_at: DefaultTimestamp;
  trial_ends_at: Nullable<Date>;
  grace_ends_at: Nullable<Date>;
  cancelled_at: Nullable<Date>;
  archived_at: Nullable<Date>;
  purged_at: Nullable<Date>;
  country_code: WithDefault<string>;
  currency: WithDefault<string>;
  timezone: WithDefault<string>;
  locale: WithDefault<'fr' | 'ar' | 'en'>;
  phone_e164: Nullable<string>;
  website_url: Nullable<string>;
  address: Nullable<Record<string, unknown>>;
  branding: WithDefault<Record<string, unknown>>;
  settings: WithDefault<Record<string, unknown>>;
  onboarding_step: WithDefault<OnboardingStep>;
  created_by: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface TenantCapabilityOverridesTable {
  tenant_id: string;
  capability: string;
  enabled: boolean;
  reason: string;
  set_by: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface TenantMembershipsTable {
  id: string;
  tenant_id: string;
  user_id: string;
  role: 'owner' | 'manager' | 'staff';
  status: WithDefault<'active' | 'suspended' | 'removed'>;
  extra_permissions: WithDefault<string[]>;
  display_name: Nullable<string>;
  invited_by: Nullable<string>;
  removed_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface BranchesTable {
  id: string;
  tenant_id: string;
  name: string;
  address: Nullable<Record<string, unknown>>;
  phone_e164: Nullable<string>;
  latitude: Nullable<string>;
  longitude: Nullable<string>;
  opening_hours: Nullable<Record<string, unknown>>;
  status: WithDefault<'active' | 'closed'>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PlansTable {
  id: Generated<string>;
  code: string;
  name: string;
  description: Nullable<string>;
  status: WithDefault<'active' | 'retired'>;
  currency: WithDefault<string>;
  price_monthly_minor: Nullable<string>;
  price_annual_minor: Nullable<string>;
  trial_days: WithDefault<number>;
  is_public: WithDefault<boolean>;
  sort_order: WithDefault<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PlanEntitlementsTable {
  plan_id: string;
  key: string;
  value: unknown;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SubscriptionsTable {
  id: string;
  tenant_id: string;
  plan_id: string;
  status: 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';
  billing_interval: 'month' | 'year';
  price_minor: string | number;
  currency: string;
  trial_ends_at: Nullable<Date>;
  current_period_start: Timestamp;
  current_period_end: Timestamp;
  cancel_at_period_end: WithDefault<boolean>;
  cancelled_at: Nullable<Date>;
  grace_ends_at: Nullable<Date>;
  pending_plan_id: Nullable<string>;
  pending_interval: Nullable<'month' | 'year'>;
  entitlement_overrides: WithDefault<Record<string, unknown>>;
  overrides_expire_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface TrialGrantsTable {
  id: string;
  email_hash: Buffer;
  phone_hash: Nullable<Buffer>;
  tenant_id: string;
  created_at: Generated<Date>;
}

export interface PlatformSettingsTable {
  key: string;
  value: unknown;
  updated_by: Nullable<string>;
  updated_at: Generated<Date>;
}


export interface StaffMembersTable {
  id: string;
  tenant_id: string;
  display_name: string;
  title: Nullable<string>;
  membership_id: Nullable<string>;
  status: WithDefault<'active' | 'inactive'>;
  display_order: WithDefault<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type PriceType = 'fixed' | 'from' | 'variable' | 'free';

export interface ServicesTable {
  id: string;
  tenant_id: string;
  name: string;
  description: Nullable<string>;
  price_type: WithDefault<PriceType>;
  price_minor: Nullable<string | number>;
  duration_minutes: Nullable<number>;
  status: WithDefault<'active' | 'archived'>;
  display_order: WithDefault<number>;
  source_template_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ServiceStaffTable {
  tenant_id: string;
  service_id: string;
  staff_member_id: string;
  created_at: Generated<Date>;
}

export interface ServiceAttributeValuesTable {
  tenant_id: string;
  service_id: string;
  definition_id: string;
  value_text: Nullable<string>;
  value_integer: Nullable<string | number>;
  value_decimal: Nullable<string>;
  value_boolean: Nullable<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface MembershipBranchesTable {
  tenant_id: string;
  membership_id: string;
  branch_id: string;
  created_at: Generated<Date>;
}

export interface InvitationsTable {
  id: string;
  tenant_id: string;
  email: string;
  role: 'owner' | 'manager' | 'staff';
  branch_ids: WithDefault<string[]>;
  create_staff_profile: WithDefault<boolean>;
  token_hash: Buffer;
  status: WithDefault<'pending' | 'accepted' | 'revoked' | 'expired'>;
  invited_by_membership_id: string;
  expires_at: Timestamp;
  accepted_at: Nullable<Date>;
  accepted_user_id: Nullable<string>;
  revoked_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface TenantCategoryHistoryTable {
  id: string;
  tenant_id: string;
  from_category_id: string;
  to_category_id: string;
  changed_by_user_id: string;
  actor_type: 'user' | 'platform';
  reason: Nullable<string>;
  impact: Record<string, unknown>;
  preview_hash: Buffer;
  created_at: Generated<Date>;
}

export interface IdempotencyKeysTable {
  tenant_id: string;
  key: string;
  membership_id: string;
  endpoint: string;
  request_hash: Buffer;
  response_status: Nullable<number>;
  response_body: Nullable<unknown>;
  created_at: Generated<Date>;
  expires_at: Generated<Date>;
}

export interface VMemberProfilesView {
  tenant_id: string;
  membership_id: string;
  user_id: string;
  role: 'owner' | 'manager' | 'staff';
  status: 'active' | 'suspended' | 'removed';
  extra_permissions: string[];
  display_name: string;
  email: string;
}


export interface CustomersTable {
  id: string;
  tenant_id: string;
  member_code: string;
  first_name: string;
  last_name: Nullable<string>;
  phone_e164: Nullable<string>;
  email: Nullable<string>;
  preferred_locale: Nullable<'fr' | 'ar' | 'en'>;
  status: WithDefault<'active' | 'deactivated' | 'anonymized'>;
  source: 'staff' | 'self_signup' | 'import';
  home_branch_id: Nullable<string>;
  marketing_consent_at: Nullable<Date>;
  marketing_channels: WithDefault<string[]>;
  last_visit_at: Nullable<Date>;
  deactivated_at: Nullable<Date>;
  deactivation_reason: Nullable<string>;
  anonymized_at: Nullable<Date>;
  created_by_membership_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CustomerCredentialsTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  kind: 'card_link' | 'qr';
  token_hash: Buffer;
  hash_key_version: number;
  derivation_key_version: Nullable<number>;
  token_hint: string;
  status: WithDefault<'active' | 'revoked'>;
  revoked_at: Nullable<Date>;
  revoked_reason: Nullable<'rotated' | 'customer_deactivated' | 'customer_anonymized' | 'key_rotation' | 'tenant_archived'>;
  revoked_by_membership_id: Nullable<string>;
  last_used_at: Nullable<Date>;
  created_by_membership_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CustomerConsentEventsTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  granted: boolean;
  channels: WithDefault<string[]>;
  source: 'card' | 'staff' | 'self_signup' | 'anonymization';
  actor_membership_id: Nullable<string>;
  ip: Nullable<string>;
  created_at: Generated<Date>;
}

export interface CustomerExportsTable {
  id: string;
  tenant_id: string;
  requested_by_membership_id: string;
  filters: WithDefault<Record<string, unknown>>;
  status: WithDefault<'queued' | 'running' | 'ready' | 'failed' | 'expired'>;
  object_key: Nullable<string>;
  row_count: Nullable<number>;
  error: Nullable<string>;
  completed_at: Nullable<Date>;
  expires_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Database {
  users: UsersTable;
  sessions: SessionsTable;
  auth_tokens: AuthTokensTable;
  platform_role_assignments: PlatformRoleAssignmentsTable;
  auth_events: AuthEventsTable;
  rate_limit_counters: RateLimitCountersTable;
  audit_logs: AuditLogsTable;
  business_categories: BusinessCategoriesTable;
  category_service_templates: CategoryServiceTemplatesTable;
  category_loyalty_templates: CategoryLoyaltyTemplatesTable;
  service_attribute_definitions: ServiceAttributeDefinitionsTable;
  tenants: TenantsTable;
  tenant_capability_overrides: TenantCapabilityOverridesTable;
  tenant_memberships: TenantMembershipsTable;
  branches: BranchesTable;
  plans: PlansTable;
  plan_entitlements: PlanEntitlementsTable;
  subscriptions: SubscriptionsTable;
  trial_grants: TrialGrantsTable;
  platform_settings: PlatformSettingsTable;
  staff_members: StaffMembersTable;
  services: ServicesTable;
  service_staff: ServiceStaffTable;
  service_attribute_values: ServiceAttributeValuesTable;
  membership_branches: MembershipBranchesTable;
  invitations: InvitationsTable;
  tenant_category_history: TenantCategoryHistoryTable;
  idempotency_keys: IdempotencyKeysTable;
  v_member_profiles: VMemberProfilesView;
  customers: CustomersTable;
  customer_credentials: CustomerCredentialsTable;
  customer_consent_events: CustomerConsentEventsTable;
  customer_exports: CustomerExportsTable;
}
