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
  /** Last accepted TOTP time step (replay protection); bigint as string. */
  mfa_last_totp_step: ColumnType<string | null, string | null | undefined, string | null>;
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

export type SubscriptionStatus = 'incomplete' | 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';

export interface SubscriptionsTable {
  id: string;
  tenant_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  billing_interval: 'month' | 'year';
  price_minor: string | number;
  currency: string;
  trial_ends_at: Nullable<Date>;
  current_period_start: Timestamp;
  current_period_end: Timestamp;
  cancel_at_period_end: WithDefault<boolean>;
  cancelled_at: Nullable<Date>;
  trial_notified_at: Nullable<Date>;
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

// ───────────── Phase 6: loyalty (0009, 0010) ─────────────
/** bigint columns arrive as strings from pg; writes accept numbers (integer millimes). */
type NullableInt8 = ColumnType<string | null, string | number | null | undefined, string | number | null>;

export type EarningModel = 'per_visit' | 'per_service' | 'per_amount';
export type RewardType = 'free_service' | 'discount_percent' | 'discount_amount' | 'custom';

export interface LoyaltyProgramsTable {
  id: string;
  tenant_id: string;
  status: WithDefault<'draft' | 'active' | 'paused'>;
  current_version_id: Nullable<string>;
  activated_at: Nullable<Date>;
  paused_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface LoyaltyProgramVersionsTable {
  id: string;
  tenant_id: string;
  program_id: string;
  version_no: number;
  source_template_id: Nullable<string>;
  earning_model: EarningModel;
  points_per_visit: Nullable<number>;
  amount_unit_minor: NullableInt8;
  points_per_amount_unit: Nullable<number>;
  max_points_per_visit: Nullable<number>;
  amount_review_threshold_minor: NullableInt8;
  all_services_eligible: WithDefault<boolean>;
  required_points: number;
  unit_label_singular: string;
  unit_label_plural: string;
  reward_type: RewardType;
  reward_name: string;
  reward_description: Nullable<string>;
  reward_service_id: Nullable<string>;
  reward_discount_bp: Nullable<number>;
  reward_amount_minor: NullableInt8;
  reward_validity_days: Nullable<number>;
  min_minutes_between_visits: WithDefault<number>;
  created_by_membership_id: string;
  created_at: Generated<Date>;
}

export interface LoyaltyProgramVersionServicesTable {
  tenant_id: string;
  program_version_id: string;
  service_id: string;
  points: Nullable<number>;
  created_at: Generated<Date>;
}

export interface LoyaltyRecalculationsTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  program_id: string;
  trigger_type: 'visit_void';
  trigger_visit_id: string;
  actor_membership_id: string;
  cycles_superseded: number;
  rewards_cancelled: number;
  rewards_issued: number;
  created_at: Generated<Date>;
}

export interface LoyaltyCyclesTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  program_id: string;
  program_version_id: string;
  sequence_no: number;
  required_points: number;
  earned_points: WithDefault<number>;
  status: WithDefault<'active' | 'completed' | 'superseded'>;
  started_at: Timestamp;
  completed_at: Nullable<Date>;
  superseded_at: Nullable<Date>;
  superseded_by_recalculation_id: Nullable<string>;
  replaces_cycle_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type ReviewFlag = 'above_review_threshold' | 'amount_increased' | 'capped' | 'cooldown_overridden';
export type AmountSource = 'suggested' | 'entered_no_suggestion' | 'override';
export type VoidEffect = 'no_points' | 'reversed' | 'recalculated' | 'written_off_settled';

export interface VisitsTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  branch_id: string;
  recorded_by_membership_id: string;
  performed_by_staff_member_id: Nullable<string>;
  program_id: Nullable<string>;
  program_version_id: Nullable<string>;
  points: number;
  points_capped: WithDefault<boolean>;
  amount_minor: NullableInt8;
  eligible_amount_minor: NullableInt8;
  suggested_eligible_amount_minor: NullableInt8;
  amount_source: Nullable<AmountSource>;
  amount_override_reason: Nullable<string>;
  review_flags: WithDefault<ReviewFlag[]>;
  review_status: WithDefault<'not_required' | 'pending' | 'accepted' | 'voided'>;
  reviewed_by_membership_id: Nullable<string>;
  reviewed_at: Nullable<Date>;
  review_note: Nullable<string>;
  currency: Nullable<string>;
  source: 'qr_scan' | 'manual_search';
  occurred_at: Timestamp;
  status: WithDefault<'confirmed' | 'voided'>;
  void_effect: Nullable<VoidEffect>;
  voided_at: Nullable<Date>;
  voided_by_membership_id: Nullable<string>;
  void_reason: Nullable<string>;
  cooldown_overridden: WithDefault<boolean>;
  cooldown_override_reason: Nullable<string>;
  note: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface VisitServicesTable {
  tenant_id: string;
  visit_id: string;
  service_id: string;
  quantity: WithDefault<number>;
  unit_price_minor: NullableInt8;
  eligible: boolean;
  points: WithDefault<number>;
  created_at: Generated<Date>;
}

export type LedgerEntryType = 'visit_earn' | 'visit_reversal' | 'manual_adjustment' | 'recalc_reversal' | 'recalc_rebook';
export type AdjustmentKind = 'goodwill' | 'correction' | 'migration' | 'partial_refund';

export interface LoyaltyLedgerEntriesTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  program_id: string;
  cycle_id: string;
  entry_type: LedgerEntryType;
  points: number;
  visit_id: Nullable<string>;
  origin_entry_id: Nullable<string>;
  source_adjustment_id: Nullable<string>;
  adjustment_group_id: Nullable<string>;
  adjustment_kind: Nullable<AdjustmentKind>;
  related_visit_id: Nullable<string>;
  refund_amount_minor: NullableInt8;
  recalculation_id: Nullable<string>;
  reason: Nullable<string>;
  actor_type: 'user' | 'system';
  actor_membership_id: Nullable<string>;
  effective_at: Timestamp;
  created_at: Generated<Date>;
}

export type RewardStatus = 'available' | 'redeemed' | 'expired' | 'cancelled';

export interface RewardsTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  program_id: string;
  cycle_id: string;
  program_version_id: string;
  reward_type: RewardType;
  name: string;
  description: Nullable<string>;
  service_id: Nullable<string>;
  discount_bp: Nullable<number>;
  amount_minor: NullableInt8;
  currency: Nullable<string>;
  status: WithDefault<RewardStatus>;
  issued_at: Timestamp;
  expires_at: Nullable<Date>;
  issued_by_recalculation_id: Nullable<string>;
  redeemed_at: Nullable<Date>;
  redeemed_by_membership_id: Nullable<string>;
  redeemed_branch_id: Nullable<string>;
  redeemed_value_minor: NullableInt8;
  redemption_note: Nullable<string>;
  expired_at: Nullable<Date>;
  cancelled_at: Nullable<Date>;
  cancel_kind: Nullable<'staff' | 'recalculation'>;
  cancel_reason: Nullable<string>;
  cancelled_by_membership_id: Nullable<string>;
  cancelled_by_recalculation_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

type Money = ColumnType<string, string | number, string | number>;
type MoneyDefault = ColumnType<string, string | number | undefined, string | number>;

export interface InvoiceNumberSeriesTable {
  series_key: string;
  document_type: 'invoice' | 'credit_note';
  year: number;
  prefix: string;
  next_number: ColumnType<string, string | number | undefined, string | number>;
  updated_at: Generated<Date>;
}

export interface InvoicesTable {
  id: string;
  tenant_id: string;
  subscription_id: string;
  document_type: WithDefault<'invoice' | 'credit_note'>;
  corrects_invoice_id: Nullable<string>;
  number: Nullable<string>;
  status: WithDefault<'draft' | 'issued' | 'paid' | 'void' | 'uncollectible'>;
  currency: string;
  subtotal_minor: Money;
  tax_minor: Money;
  stamp_duty_minor: MoneyDefault;
  total_minor: Money;
  amount_paid_minor: MoneyDefault;
  amount_credited_minor: MoneyDefault;
  period_start: Nullable<Date>;
  period_end: Nullable<Date>;
  issued_at: Nullable<Date>;
  due_at: Nullable<Date>;
  paid_at: Nullable<Date>;
  voided_at: Nullable<Date>;
  void_reason: Nullable<string>;
  billing_snapshot: unknown;
  pdf_object_key: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export type InvoiceLineKind = 'subscription' | 'proration_charge' | 'proration_credit' | 'adjustment' | 'refund';

export interface InvoiceLinesTable {
  id: string;
  tenant_id: string;
  invoice_id: string;
  line_no: number;
  kind: InvoiceLineKind;
  description: string;
  quantity: WithDefault<number>;
  unit_price_minor: Money;
  tax_rate_bp: number;
  tax_minor: Money;
  line_total_minor: Money;
  period_start: Nullable<Date>;
  period_end: Nullable<Date>;
  created_at: Generated<Date>;
}

export type PaymentMethod = 'manual_transfer' | 'manual_cash' | 'manual_cheque' | 'gateway';
export type PaymentStatusDb = 'pending' | 'succeeded' | 'failed' | 'needs_review' | 'refunded' | 'partially_refunded';

export interface PaymentsTable {
  id: string;
  tenant_id: string;
  invoice_id: string;
  method: PaymentMethod;
  provider: Nullable<string>;
  provider_payment_ref: Nullable<string>;
  manual_reference: Nullable<string>;
  amount_minor: Money;
  currency: string;
  status: WithDefault<PaymentStatusDb>;
  refunded_minor: MoneyDefault;
  received_at: Nullable<Date>;
  succeeded_at: Nullable<Date>;
  failure_reason: Nullable<string>;
  recorded_by_user_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RefundsTable {
  id: string;
  tenant_id: string;
  payment_id: string;
  credit_note_id: string;
  amount_minor: Money;
  method: 'provider' | 'manual_transfer' | 'manual_cash';
  provider_refund_ref: Nullable<string>;
  status: WithDefault<'pending' | 'succeeded' | 'failed'>;
  reason: string;
  created_by_user_id: string;
  completed_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** Owner-reported bank transfers awaiting an admin (ADR 0022). `paid_on` is read with to_char (YYYY-MM-DD). */
export interface PaymentReportsTable {
  id: string;
  tenant_id: string;
  invoice_id: string;
  amount_minor: Money;
  currency: string;
  paid_on: ColumnType<Date, string, string>;
  reference: string;
  status: WithDefault<'waiting' | 'confirmed' | 'rejected'>;
  reported_by_user_id: string;
  reported_at: Generated<Date>;
  reviewed_by_user_id: Nullable<string>;
  reviewed_at: Nullable<Date>;
  reject_reason: Nullable<string>;
  payment_id: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PaymentEventsTable {
  id: string;
  provider: string;
  dedupe_key: string;
  received_at: Generated<Date>;
  http_method: string;
  headers: unknown;
  payload: unknown;
  provider_ref: Nullable<string>;
  verification: WithDefault<'pending' | 'verified' | 'rejected' | 'unmatched'>;
  payment_id: Nullable<string>;
  tenant_id: Nullable<string>;
  processing_attempts: WithDefault<number>;
  processed_at: Nullable<Date>;
  error: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UsageRecordsTable {
  tenant_id: string;
  metric: 'customers' | 'seats' | 'branches' | 'services' | 'visits' | 'points_earned' | 'wallet_passes';
  value: number;
  recorded_on: string;
  created_at: Generated<Date>;
}

export interface PlatformApprovalsTable {
  id: string;
  action: 'tenant_purge';
  target_tenant_id: string;
  reason: string;
  requested_by: string;
  approved_by: Nullable<string>;
  rejected_by: Nullable<string>;
  status: WithDefault<'pending' | 'approved' | 'rejected' | 'expired' | 'executed'>;
  expires_at: Timestamp;
  decided_at: Nullable<Date>;
  executed_at: Nullable<Date>;
  executed_by: Nullable<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PlatformDailyMetricsTable {
  metric_date: string;
  metric: string;
  dims_key: WithDefault<string>;
  value: ColumnType<string, string | number, string | number>;
  created_at: Generated<Date>;
}

/** bigint counters (content versions) arrive as strings; writes accept numbers or SQL expressions. */
type Int8 = ColumnType<string, string | number | undefined, string | number>;

export interface WalletProviderObjectsTable {
  id: string;
  tenant_id: string;
  provider: 'apple' | 'google';
  object_type: 'loyalty_class';
  external_id: string;
  content_hash: Buffer | null;
  content_version: Int8;
  delivered_version: Int8;
  review_status: string | null;
  last_synced_at: Date | null;
  last_error: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WalletPassesTable {
  id: string;
  tenant_id: string;
  customer_id: string;
  provider: 'apple' | 'google';
  serial_number: string;
  auth_token_hash: Buffer | null;
  auth_key_version: number | null;
  /** Key rotation hand-over (0017): the new token's hash until the device first uses it. */
  pending_auth_token_hash: Nullable<Buffer>;
  pending_auth_key_version: Nullable<number>;
  external_object_id: string | null;
  content_version: Int8;
  delivered_version: Int8;
  content_hash: Buffer | null;
  last_updated_at: Generated<Date>;
  sync_lease_until: Date | null;
  consecutive_failures: WithDefault<number>;
  last_error: string | null;
  status: WithDefault<'active' | 'revoked'>;
  revoked_at: Date | null;
  revoked_reason: 'customer_deactivated' | 'customer_anonymized' | 'tenant_archived' | 'reissued' | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WalletDevicesTable {
  id: string;
  device_library_id: string;
  push_token: string;
  last_registration_at: Generated<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WalletRegistrationsTable {
  tenant_id: string;
  pass_id: string;
  device_id: string;
  push_token: string | null;
  created_at: Generated<Date>;
}

export interface WalletUpdateLogsTable {
  id: string;
  tenant_id: string;
  pass_id: string | null;
  provider_object_id: string | null;
  provider: 'apple' | 'google';
  operation: 'create' | 'push' | 'patch' | 'insert' | 'class_sync' | 'invalidate';
  trigger: string;
  content_version: ColumnType<string, string | number, never>;
  outcome: 'success' | 'skipped_stale' | 'retry' | 'failed' | 'dead_letter';
  http_status: number | null;
  error: string | null;
  duration_ms: number | null;
  created_at: Generated<Date>;
}

export interface WalletProviderHealthTable {
  provider: 'apple' | 'google';
  status: 'ok' | 'degraded' | 'certificate_expired' | 'not_configured';
  certificate_expires_at: Date | null;
  issuer_status: string | null;
  detail: string | null;
  checked_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface NotificationsTable {
  id: string;
  tenant_id: string;
  customer_id: string | null;
  recipient_user_id: string | null;
  recipient_type: 'customer' | 'staff' | 'owner';
  channel: 'email' | 'sms' | 'whatsapp';
  template_key: string;
  locale: 'fr' | 'ar' | 'en';
  dedupe_key: string;
  status: WithDefault<'queued' | 'suppressed' | 'sent' | 'failed'>;
  suppression_reason: 'no_consent' | 'tenant_disabled' | 'not_entitled' | 'quiet_hours_expired' | 'no_address' | 'obsolete' | null;
  destination_hash: Buffer | null;
  provider_message_id: string | null;
  error: string | null;
  scheduled_for: WithDefault<Date>;
  sent_at: Date | null;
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
  loyalty_programs: LoyaltyProgramsTable;
  loyalty_program_versions: LoyaltyProgramVersionsTable;
  loyalty_program_version_services: LoyaltyProgramVersionServicesTable;
  loyalty_recalculations: LoyaltyRecalculationsTable;
  loyalty_cycles: LoyaltyCyclesTable;
  visits: VisitsTable;
  visit_services: VisitServicesTable;
  loyalty_ledger_entries: LoyaltyLedgerEntriesTable;
  rewards: RewardsTable;
  invoice_number_series: InvoiceNumberSeriesTable;
  invoices: InvoicesTable;
  invoice_lines: InvoiceLinesTable;
  payments: PaymentsTable;
  refunds: RefundsTable;
  payment_reports: PaymentReportsTable;
  payment_events: PaymentEventsTable;
  usage_records: UsageRecordsTable;
  platform_approvals: PlatformApprovalsTable;
  platform_daily_metrics: PlatformDailyMetricsTable;
  wallet_provider_objects: WalletProviderObjectsTable;
  wallet_passes: WalletPassesTable;
  wallet_devices: WalletDevicesTable;
  wallet_registrations: WalletRegistrationsTable;
  wallet_update_logs: WalletUpdateLogsTable;
  wallet_provider_health: WalletProviderHealthTable;
  notifications: NotificationsTable;
}
