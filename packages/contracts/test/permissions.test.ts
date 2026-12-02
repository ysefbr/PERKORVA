import { describe, expect, it } from 'vitest';
import { permissionsFor, ROLE_PERMISSIONS, STATUS_POLICIES, TENANT_PERMISSIONS } from '../src/permissions.js';

describe('permission registry (plan §6.2)', () => {
  it('owner holds every tenant permission', () => {
    expect(ROLE_PERMISSIONS.owner.size).toBe(TENANT_PERMISSIONS.length);
  });

  it('staff cannot override amounts, review, manage loyalty, billing or the category', () => {
    for (const p of ['visits:amount_override', 'visits:review', 'loyalty:manage', 'billing:manage', 'tenant:category', 'branches:manage'] as const) {
      expect(ROLE_PERMISSIONS.staff.has(p)).toBe(false);
    }
    expect(ROLE_PERMISSIONS.staff.has('visits:create')).toBe(true);
  });

  it('managers get amount override and review (DEC-35/36) but not billing, roles or category', () => {
    const m = ROLE_PERMISSIONS.manager;
    expect(m.has('visits:amount_override')).toBe(true);
    expect(m.has('visits:review')).toBe(true);
    for (const p of ['billing:manage', 'staff:roles', 'tenant:category', 'tenant:update', 'branches:manage', 'loyalty:manage'] as const) {
      expect(m.has(p)).toBe(false);
    }
  });

  it('only grantable permissions can be added, and only to managers', () => {
    expect(permissionsFor('manager', ['loyalty:manage', 'billing:manage']).has('loyalty:manage')).toBe(true);
    expect(permissionsFor('manager', ['billing:manage']).has('billing:manage')).toBe(false);
    expect(permissionsFor('staff', ['loyalty:manage']).has('loyalty:manage')).toBe(false);
  });

  it('status policies match §14.3', () => {
    expect(STATUS_POLICIES.operate).toEqual(['trial', 'active', 'past_due']);
    expect(STATUS_POLICIES.redeem).toContain('suspended');
    expect(STATUS_POLICIES.onboarding).toEqual(['pending']);
  });
});
