/**
 * Permission registry (plan §6). Roles are fixed bundles; managers may additionally receive
 * GRANTABLE permissions from an owner (tenant_memberships.extra_permissions). Identical for every
 * business category.
 */
export const TENANT_ROLES = ['owner', 'manager', 'staff'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export const TENANT_PERMISSIONS = [
  'analytics:read',
  'analytics:staff',
  'catalog:read',
  'customers:read',
  'customers:create',
  'customers:update',
  'customers:deactivate',
  'customers:anonymize',
  'customers:export',
  'customers:rotate_credentials',
  'qr:resolve',
  'visits:create',
  'visits:read',
  'visits:void',
  'visits:void_settled',
  'visits:amount_override',
  'visits:review',
  'rewards:redeem',
  'rewards:cancel',
  'loyalty:read',
  'loyalty:manage',
  'loyalty:adjust',
  'services:manage',
  'branches:manage',
  'tenant:update',
  'tenant:category',
  'staff:read',
  'staff:manage',
  'staff:roles',
  'wallet:resync',
  'audit:read',
  'billing:read',
  'billing:manage',
] as const;
export type TenantPermission = (typeof TENANT_PERMISSIONS)[number];

/** Permissions an owner may grant to a manager (plan §6.1). */
export const GRANTABLE_PERMISSIONS = ['loyalty:manage', 'loyalty:adjust', 'customers:export'] as const satisfies readonly TenantPermission[];

const STAFF: readonly TenantPermission[] = [
  'catalog:read',
  'customers:read',
  'customers:create',
  'customers:update',
  'customers:rotate_credentials',
  'qr:resolve',
  'visits:create',
  'visits:read',
  'visits:void', // own visit within the window only — enforced in the service (§6.4)
  'rewards:redeem',
  'loyalty:read',
];

const MANAGER: readonly TenantPermission[] = [
  ...STAFF,
  'analytics:read',
  'analytics:staff',
  'customers:deactivate',
  'visits:void_settled',
  'visits:amount_override', // DEC-35
  'visits:review', // DEC-36
  'rewards:cancel',
  'services:manage',
  'staff:read',
  'staff:manage', // staff-role members only — enforced in the service
  'wallet:resync',
  'audit:read',
];

const OWNER: readonly TenantPermission[] = TENANT_PERMISSIONS;

export const ROLE_PERMISSIONS: Record<TenantRole, ReadonlySet<TenantPermission>> = {
  owner: new Set(OWNER),
  manager: new Set(MANAGER),
  staff: new Set(STAFF),
};

export function permissionsFor(role: TenantRole, extra: readonly string[] = []): Set<TenantPermission> {
  const set = new Set(ROLE_PERMISSIONS[role]);
  if (role === 'manager') {
    for (const p of extra) if ((GRANTABLE_PERMISSIONS as readonly string[]).includes(p)) set.add(p as TenantPermission);
  }
  return set;
}

export const PLATFORM_ROLES = ['super_admin', 'support', 'billing_admin'] as const;
export type PlatformRoleName = (typeof PLATFORM_ROLES)[number];

/** Platform permission matrix (plan §6.3). */
export const PLATFORM_PERMISSIONS = [
  'platform:analytics',
  'platform:revenue',
  'platform:tenants:read',
  'platform:tenant_data:read',
  'platform:tenants:status',
  'platform:categories',
  'platform:approvals',
  'platform:tenants:purge',
  'platform:plans',
  'platform:billing',
  'platform:support_actions',
  'platform:users',
  'platform:audit',
  'platform:wallet_health',
  'platform:config',
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const PLATFORM_ROLE_PERMISSIONS: Readonly<Record<PlatformRoleName, readonly PlatformPermission[]>> = {
  super_admin: PLATFORM_PERMISSIONS,
  support: ['platform:analytics', 'platform:tenants:read', 'platform:tenant_data:read', 'platform:support_actions', 'platform:audit', 'platform:wallet_health'],
  billing_admin: ['platform:analytics', 'platform:revenue', 'platform:tenants:read', 'platform:tenants:status', 'platform:billing', 'platform:audit'],
};

export function platformPermissionsFor(roles: readonly PlatformRoleName[]): Set<PlatformPermission> {
  const set = new Set<PlatformPermission>();
  for (const r of roles) for (const p of PLATFORM_ROLE_PERMISSIONS[r] ?? []) set.add(p);
  return set;
}

/** Tenant statuses and the policies that gate actions on them (plan §14.3). */
export const TENANT_STATUSES = ['pending', 'trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const STATUS_POLICIES = {
  onboarding: ['pending'],
  operate: ['trial', 'active', 'past_due'],
  redeem: ['trial', 'active', 'past_due', 'suspended'],
  read: ['trial', 'active', 'past_due', 'suspended', 'cancelled'],
  billing: ['pending', 'trial', 'active', 'past_due', 'suspended', 'cancelled'],
  /**
   * ADR 0005: §14.1 step 4 edits the business profile while `pending`, but §19.4 lists PATCH /t/{slug}
   * as `operate`. `configure` = onboarding ∪ operate resolves that for profile/branch edits.
   */
  configure: ['pending', 'trial', 'active', 'past_due'],
  /** ADR 0005: any non-archived status — GET /t/{slug} and the onboarding checklist. */
  member: ['pending', 'trial', 'active', 'past_due', 'suspended', 'cancelled'],
} as const satisfies Record<string, readonly TenantStatus[]>;
export type StatusPolicy = keyof typeof STATUS_POLICIES;

/** Entitlement registry (plan §15.8). Unknown keys are rejected by the platform admin API. */
export const ENTITLEMENT_KEYS = [
  'customers_limit',
  'seats_limit',
  'branches_limit',
  'services_limit',
  'custom_branding',
  'earning_models',
  'apple_wallet',
  'google_wallet',
  'analytics_advanced',
  'notifications',
  'export',
] as const;
export type EntitlementKey = (typeof ENTITLEMENT_KEYS)[number];
export type LimitKey = 'customers_limit' | 'seats_limit' | 'branches_limit' | 'services_limit';
