import type { Money, TenantSettingsV2 } from '@lp/contracts';

export interface Membership {
  tenantId: string;
  slug: string;
  tenantName: string;
  tenantStatus: string;
  categoryCode: string;
  membershipId: string;
  role: 'owner' | 'manager' | 'staff';
}

export interface Me {
  user: { id: string; email: string; fullName: string; locale: 'fr' | 'ar' | 'en'; emailVerified: boolean };
  memberships: Membership[];
  csrfToken: string;
}

export interface Category {
  code: string;
  name: string;
  description: string | null;
  iconKey: string;
  capabilities: string[];
}

export interface Address {
  line1?: string;
  line2?: string;
  city: string;
  postalCode?: string;
  governorate?: string;
}

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  legalName: string | null;
  taxIdentifier: string | null;
  contactEmail: string | null;
  status: 'pending' | 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
  trialEndsAt: string | null;
  currency: string;
  timezone: string;
  locale: 'fr' | 'ar' | 'en';
  phone: string | null;
  websiteUrl: string | null;
  address: Address | null;
  branding: { themeId?: string; primaryColor?: string; foregroundColor?: string; labelColor?: string; logoUrl?: string | null };
  onboardingStep: string;
}

export interface TenantDetails {
  tenant: Tenant;
  category: { code: string; name: string; iconKey: string; unitLabel: { singular: string; plural: string } };
  capabilities: string[];
  entitlements: { planCode: string | null; subscriptionStatus: string | null; values: Record<string, unknown> };
  usage: { branches: number; seats: number };
  settings: TenantSettingsV2;
  membership: { id: string; role: Membership['role']; permissions: string[]; branchIds: string[] };
}

export interface Plan {
  code: string;
  name: string;
  description: string | null;
  trialDays: number;
  prices: { month: Money | null; year: Money | null };
  entitlements: Record<string, unknown>;
}

export interface Branch {
  id: string;
  name: string;
  address: Address | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  openingHours: Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', { open: string; close: string }[]>> | null;
  status: 'active' | 'closed';
}

export interface ChecklistItem {
  key: 'category' | 'business' | 'business_details' | 'services' | 'plan' | 'loyalty' | 'team' | 'activate';
  done: boolean;
  optional: boolean;
}

// ───────────── P4: services, team, category change ─────────────

export type PriceType = 'fixed' | 'from' | 'variable' | 'free';
export type AttributeValue = string | number | boolean;

export interface AttributeDefinition {
  id: string;
  key: string;
  label: string | null;
  dataType: 'text' | 'integer' | 'decimal' | 'boolean' | 'enum';
  enumOptions: { value: string; label: string | null }[] | null;
  isRequired: boolean;
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  priceType: PriceType;
  priceMinor: number | null;
  currency: string;
  durationMinutes: number | null;
  status: 'active' | 'archived';
  displayOrder: number;
  sourceTemplateId: string | null;
  staffMemberIds: string[];
  attributes: Record<string, AttributeValue | null>;
  previousCategoryAttributes: { definitionId: string; key: string; label: string | null; value: AttributeValue | null }[];
  missingAttributes: string[];
  detailsIncomplete: boolean;
}

export interface ServiceTemplate {
  id: string;
  name: string | null;
  description: string | null;
  priceType: PriceType;
  defaultPrice: Money | null;
  defaultDurationMinutes: number | null;
}

export interface CategoryTemplates {
  services: ServiceTemplate[];
  serviceAttributes: AttributeDefinition[];
}

export interface Member {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  role: Membership['role'];
  status: 'active' | 'suspended';
  extraPermissions: string[];
  branchIds: string[];
  staffMemberId: string | null;
  isYou: boolean;
}

export interface Invitation {
  id: string;
  email: string;
  role: Membership['role'];
  branchIds: string[];
  createStaffProfile: boolean;
  status: 'pending' | 'expired' | 'accepted' | 'revoked';
  expiresAt: string;
  createdAt: string;
}

export interface StaffMember {
  id: string;
  displayName: string;
  title: string | null;
  membershipId: string | null;
  status: 'active' | 'inactive';
  displayOrder: number;
  serviceIds: string[];
}

export interface InvitationPreview {
  tenantName: string;
  category: { iconKey: string; name: string | null };
  role: Membership['role'];
  email: string;
  accountExists: boolean;
}

interface CategoryRef {
  code: string;
  name: string;
  iconKey: string;
}
interface AttributeImpact {
  key: string;
  label: string | null;
  serviceCount: number;
  required?: boolean;
}
export interface CategoryChangePreview {
  from: CategoryRef;
  to: CategoryRef;
  services: { count: number; unchanged: boolean };
  attributesHidden: AttributeImpact[];
  attributesRestored: AttributeImpact[];
  attributesMissing: AttributeImpact[];
  capabilities: { gained: string[]; lost: string[]; blocking: string[] };
  loyalty: { unchanged: boolean; summary: { status: string; versionNo: number; earningModel: EarningModel; requiredPoints: number; unitLabelPlural: string; rewardText: string } | null };
  previewHash: string;
}

export interface CategoryHistoryItem {
  id: string;
  at: string;
  from: string | null;
  to: string | null;
  reason: string | null;
  actorType: string;
  changedBy: string | null;
}

// ───────────── P5: customers ─────────────

export type CustomerStatus = 'active' | 'deactivated' | 'anonymized';

export interface CustomerListItem {
  id: string;
  firstName: string;
  lastName: string | null;
  phoneMasked: string | null;
  memberCode: string;
  lastVisitAt: string | null;
  status: CustomerStatus;
  progress?: Progress | null;
  availableRewards?: AvailableReward[];
}

export interface Customer extends CustomerListItem {
  phone: string | null;
  email: string | null;
  preferredLocale: 'fr' | 'ar' | 'en' | null;
  source: string;
  homeBranchId: string | null;
  marketingConsent: { granted: boolean; channels: string[]; at: string | null };
  deactivatedAt: string | null;
  deactivationReason: string | null;
  createdAt: string;
}

export interface CredentialState {
  activeSince: string;
  lastUsedAt: string | null;
}

export interface CustomerDetails {
  customer: Customer;
  progress: Progress | null;
  availableRewards: AvailableReward[];
  lastServiceIds: string[];
  credentials: { qr: CredentialState | null; cardLink: CredentialState | null };
}

/** POST /customers and credential rotation: the one-time card link (null on an idempotent replay). */
export interface Handoff {
  cardLinkUrl: string | null;
  handoffQr: { value: string } | null;
  cardLinkRedacted?: boolean;
}

export interface ConsentEvent {
  granted: boolean;
  channels: string[];
  source: 'card' | 'staff' | 'anonymization';
  at: string;
}

export interface QrResolution {
  customer: { id: string; firstName: string; lastName: string | null; memberCode: string; status: CustomerStatus };
  progress: Progress | null;
  availableRewards: AvailableReward[];
  cooldownUntil: string | null;
  lastServiceIds: string[];
}

export interface ExportJob {
  id: string;
  status: 'queued' | 'running' | 'ready' | 'failed' | 'expired';
  rowCount: number | null;
  downloadUrl: string | null;
}

// ───────────── P6: loyalty ─────────────

export type EarningModel = 'per_visit' | 'per_service' | 'per_amount';
export type RewardType = 'free_service' | 'discount_percent' | 'discount_amount' | 'custom';

export type RewardRule =
  | { type: 'free_service'; serviceId: string | null; name: string; description?: string | null }
  | { type: 'discount_percent'; percent: number; name: string; description?: string | null }
  | { type: 'discount_amount'; amountMinor: number; name: string; description?: string | null }
  | { type: 'custom'; name: string; description?: string | null };

/** ProgramRulesInput (§19.6) as the form reads and writes it. */
export interface ProgramRules {
  earningModel: EarningModel;
  pointsPerVisit?: number | null;
  amountUnitMinor?: number | null;
  pointsPerAmountUnit?: number | null;
  maxPointsPerVisit?: number | null;
  amountReviewThresholdMinor?: number | null;
  requiredPoints: number;
  unitLabelSingular: string | null;
  unitLabelPlural: string | null;
  allServicesEligible: boolean;
  eligibleServices: { serviceId: string; points?: number | null }[];
  reward: RewardRule;
  rewardValidityDays: number | null;
  minMinutesBetweenVisits: number;
  sourceTemplateId?: string | null;
}

export interface ProgramVersion extends ProgramRules {
  id: string;
  versionNo: number;
  createdAt: string;
  rewardText: string;
}

export interface LoyaltyProgram {
  id: string;
  status: 'draft' | 'active' | 'paused';
  activatedAt: string | null;
  pausedAt: string | null;
  version: ProgramVersion | null;
}

export interface LoyaltyTemplate {
  id: string;
  code: string;
  isDefault: boolean;
  name: string | null;
  earningModel: EarningModel;
  availableInPlan: boolean;
  rewardText: string;
  rules: ProgramRules;
}

export interface ProgramPreview {
  pointsForSample: number;
  capped: boolean;
  visitsToReward: number | null;
  rewardText: string;
  earningModelAvailable: boolean;
  sample: { serviceIds: string[]; eligibleAmountMinor: number | null };
}

export interface Progress {
  cycleId: string;
  sequenceNo: number;
  earnedPoints: number;
  requiredPoints: number;
  unitLabelSingular: string;
  unitLabelPlural: string;
  rewardText: string;
}

export interface AvailableReward {
  id: string;
  type: RewardType;
  name: string;
  text: string;
  issuedAt: string;
  expiresAt: string | null;
}

export interface RewardDetail {
  id: string;
  cycleId: string;
  type: RewardType;
  text: string;
  status: 'available' | 'redeemed' | 'expired' | 'cancelled';
  issuedAt: string;
  expiresAt: string | null;
  redeemedAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  cancelKind: 'staff' | 'recalculation' | null;
  cancelReason: string | null;
}

export interface CustomerLoyaltyDetail {
  progress: Progress | null;
  cycles: { id: string; sequenceNo: number; status: 'active' | 'completed' | 'superseded'; earnedPoints: number; requiredPoints: number; startedAt: string; completedAt: string | null; supersededAt: string | null; rewardId: string | null }[];
  ledger: { id: string; cycleId: string; type: string; points: number; visitId: string | null; adjustmentKind: string | null; reason: string | null; effectiveAt: string; createdAt: string; recalculationId: string | null }[];
  rewards: RewardDetail[];
}

// ───────────── P8: visits, rewards, analytics, audit ─────────────

export type ReviewFlag = 'above_review_threshold' | 'amount_increased' | 'capped' | 'cooldown_overridden';

export interface Visit {
  id: string;
  customerId: string;
  branchId: string;
  occurredAt: string;
  source: 'qr_scan' | 'manual_search';
  points: number;
  capped: boolean;
  programVersionId: string | null;
  amountMinor: number | null;
  eligibleAmountMinor: number | null;
  suggestedEligibleAmountMinor: number | null;
  amountSource: 'suggested' | 'entered_no_suggestion' | 'override' | null;
  amountOverrideReason: string | null;
  currency: string | null;
  reviewFlags: ReviewFlag[];
  reviewStatus: 'not_required' | 'pending' | 'accepted' | 'voided';
  reviewNote: string | null;
  status: 'confirmed' | 'voided';
  voidEffect: 'no_points' | 'reversed' | 'recalculated' | 'written_off_settled' | null;
  voidedAt: string | null;
  voidReason: string | null;
  recordedByMembershipId: string;
  performedByStaffMemberId: string | null;
  customer: { id: string; name: string | null; memberCode: string } | null;
  services: { serviceId: string; name: string; quantity: number; eligible: boolean }[];
  branchName: string | null;
  performerName: string | null;
  recordedByName: string | null;
}

export interface VisitQuote {
  points: number;
  capped: boolean;
  completesRewards: number;
  cooldownUntil: string | null;
  suggestedEligibleAmountMinor: number | null;
  amountRequired: boolean;
  amountClassification: { source: 'suggested' | 'entered_no_suggestion' | 'override'; increased: boolean; reasonRequired: boolean } | null;
  reviewFlags: ReviewFlag[];
  earningModel: EarningModel;
  programStatus: 'active' | 'paused' | 'draft';
}

export interface RecordedVisit {
  visit: Visit;
  pointsEarned: number;
  capped: boolean;
  reviewStatus: Visit['reviewStatus'];
  progress: Progress | null;
  rewardsIssued: AvailableReward[];
  availableRewards: AvailableReward[];
}

export interface VoidPreview {
  case: 'NC' | 'A' | 'B' | 'C';
  effect: NonNullable<Visit['voidEffect']>;
  progressAfter: { earnedPoints: number; requiredPoints: number } | null;
  rewardsAffected: { cancelled: string[]; issued: number; settled: string[] };
  droppedAdjustments: string[];
  requiresAcknowledgement: boolean;
  allowed: boolean;
}

export interface RewardRow extends RewardDetail {
  customerId: string;
  name: string;
  amountMinor: number | null;
  currency: string | null;
  redeemedValueMinor: number | null;
  redeemedBranchId: string | null;
  customerName: string | null;
  redeemedBranchName: string | null;
  redeemedByName: string | null;
}

export interface Overview {
  unitLabelPlural: string | null;
  unitLabelSingular: string | null;
  /** One point per visit: the points total repeats the visit count, so it is not shown. */
  pointsAreVisits: boolean;
  inactiveDays: number;
  customers: number;
  newCustomers30d: number;
  activeCustomers60d: number;
  visitsToday: number;
  visitsSameDayLastWeek: number;
  visitsMonth: number;
  pointsMonth: number;
  rewardsAvailable: number;
  rewardsRedeemed30d: number;
  rewardsExpiring7d: number;
  pendingReviews: number;
  inactiveCustomers: number;
  writeOffsMonth: number;
  retention90d: number | null;
  advanced: boolean;
}

export interface AuditItem {
  id: string;
  at: string;
  action: string;
  actorType: 'user' | 'platform' | 'system' | 'customer';
  actorMembershipId: string | null;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
}

// ── Billing (B-16, plan §19.8) ──
export interface BillingView {
  tenantStatus: string;
  graceEndsAt: string | null;
  subscription: {
    id: string;
    status: 'incomplete' | 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';
    interval: 'month' | 'year';
    priceMinor: number;
    currency: string;
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    graceEndsAt: string | null;
    pendingChange: { planCode: string; planName: string; interval: 'month' | 'year' } | null;
  } | null;
  plan: { code: string; name: string; prices: { month: number | null; year: number | null }; currency: string } | null;
  entitlements: Record<string, unknown>;
  usage: Record<'customers' | 'seats' | 'branches' | 'services', { current: number; limit: number | null }>;
  earningModels: { allowed: string[]; inUse: string | null };
  openInvoices: { id: string; number: string; kind: string; totalMinor: number; amountDueMinor: number; currency: string; dueAt: string | null; issuedAt: string; report: PaymentReport | null }[];
  recentPayments: { id: string; status: PaymentStatus; method: string; amountMinor: number; currency: string; createdAt: string; succeededAt: string | null; invoiceNumber: string }[];
  gatewayAvailable: boolean;
  invoicesBlocked: boolean;
  specimenInvoices: boolean;
}

/** Latest owner report of an open invoice ("I've paid", ADR 0022), shown while waiting or after a rejection. */
export interface PaymentReport {
  id: string;
  status: 'waiting' | 'confirmed' | 'rejected';
  amountMinor: number;
  paidOn: string;
  reference: string;
  reportedAt: string;
  rejectReason: string | null;
}

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'needs_review' | 'refunded' | 'partially_refunded';

export interface InvoiceRow {
  id: string;
  number: string;
  documentType: 'invoice' | 'credit_note';
  kind: string;
  specimen: boolean;
  status: 'issued' | 'paid' | 'void' | 'uncollectible';
  currency: string;
  totalMinor: number;
  amountPaidMinor: number;
  amountCreditedMinor: number;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string;
  dueAt: string | null;
  correctsNumber: string | null;
  planName: string | null;
}

export interface PaymentRow {
  id: string;
  invoiceNumber: string;
  method: string;
  status: PaymentStatus;
  amountMinor: number;
  refundedMinor: number;
  currency: string;
  reference: string | null;
  createdAt: string;
  succeededAt: string | null;
}

export interface TransferInstructions {
  invoiceId: string;
  invoiceNumber: string;
  amountDueMinor: number;
  currency: string;
  reference: string;
  bankDetails: { bankName: string | null; accountHolder: string | null; rib: string | null; iban: string | null } | null;
}
