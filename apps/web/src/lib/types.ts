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
