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
  branding: { primaryColor?: string; foregroundColor?: string; labelColor?: string };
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
