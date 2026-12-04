import type { RequestHandler } from 'express';
import { sql, type Kysely } from 'kysely';
import {
  permissionsFor,
  SLUG,
  STATUS_POLICIES,
  type StatusPolicy,
  type TenantPermission,
  type TenantRole,
  type TenantStatus,
} from '@lp/contracts';
import type { Database } from '../db/schema.js';
import type { TenantTxContext } from '../db/tenant-tx.js';
import { ProblemError } from '../http/problem.js';

/** The tenant a request acts on, derived ONLY from the session user's membership (plan §5.2). */
export interface TenantContext {
  tenantId: string;
  slug: string;
  status: TenantStatus;
  categoryId: string;
  membershipId: string;
  role: TenantRole;
  permissions: ReadonlySet<TenantPermission>;
  /** Empty = all branches (owners, managers, unrestricted staff). */
  branchIds: readonly string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      tenant?: TenantContext;
    }
  }
}

interface MembershipRow {
  tenant_id: string;
  tenant_status: TenantStatus;
  category_id: string;
  membership_id: string;
  role: TenantRole;
  extra_permissions: string[];
  branch_ids: string[];
}

/**
 * Resolves `/t/:slug` through the SECURITY DEFINER resolver (§5.6). A missing tenant, a tenant the
 * user is not an active member of, and an archived tenant all answer the same 404, so slugs of
 * other businesses cannot be probed. Must run after requireSession.
 */
export function resolveTenant(db: Kysely<Database>): RequestHandler {
  return async (req, _res, next) => {
    const session = req.session;
    if (!session) return next(new ProblemError('UNAUTHENTICATED'));
    const slug = String(req.params.slug ?? '').toLowerCase();
    if (!SLUG.test(slug)) return next(new ProblemError('TENANT_NOT_FOUND'));
    const { rows } = await sql<MembershipRow>`select * from resolve_membership(${session.userId}::uuid, ${slug})`.execute(db);
    const m = rows[0];
    if (!m) return next(new ProblemError('TENANT_NOT_FOUND'));
    req.tenant = {
      tenantId: m.tenant_id,
      slug,
      status: m.tenant_status,
      categoryId: m.category_id,
      membershipId: m.membership_id,
      role: m.role,
      permissions: permissionsFor(m.role, m.extra_permissions),
      branchIds: m.branch_ids,
    };
    next();
  };
}

export function tenantOf(req: Express.Request): TenantContext {
  if (!req.tenant) throw new Error('tenant context missing: resolveTenant not mounted');
  return req.tenant;
}

/** Transaction context for withTenantTx — tenant and actor come from the server, never the client. */
export function txContext(req: Express.Request): TenantTxContext {
  const t = tenantOf(req);
  return { tenantId: t.tenantId, userId: req.session!.userId, actorType: 'user' };
}

/** Route-level permission check (§6.4 rule 1). Services re-check resource-level rules. */
/** The handler carries `permissions`, so the RBAC matrix test can read every route's requirement (§26.5). */
export function requirePermission(...needed: TenantPermission[]): RequestHandler & { permissions: readonly TenantPermission[] } {
  const handler: RequestHandler = (req, _res, next) => {
    const t = tenantOf(req);
    const missing = needed.filter((p) => !t.permissions.has(p));
    if (missing.length > 0) return next(new ProblemError('FORBIDDEN', undefined, { missing }));
    next();
  };
  return Object.assign(handler, { permissions: needed });
}

export function requireRole(...roles: TenantRole[]): RequestHandler & { roles: readonly TenantRole[] } {
  const handler: RequestHandler = (req, _res, next) => {
    if (!roles.includes(tenantOf(req).role)) return next(new ProblemError('FORBIDDEN'));
    next();
  };
  return Object.assign(handler, { roles });
}

export const statusAllows = (policy: StatusPolicy, status: TenantStatus): boolean =>
  (STATUS_POLICIES[policy] as readonly TenantStatus[]).includes(status);

/**
 * Early status check from the resolved context (§14.3). Writes that depend on the status re-check it
 * under the L1 tenant lock inside their transaction (lockTenant), because the status can change
 * between this check and the write.
 */
export function requireStatus(policy: StatusPolicy): RequestHandler {
  return (req, _res, next) => {
    const { status } = tenantOf(req);
    if (!statusAllows(policy, status)) return next(new ProblemError('TENANT_STATUS_BLOCKED', undefined, { tenantStatus: status, policy }));
    next();
  };
}
