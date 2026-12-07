import { Router, type Request } from 'express';
import { z } from 'zod';
import { LOCALES, PLATFORM_ROLES, type AppLocale } from '@lp/contracts';
import { hasRecentReauth, requireRecentReauth, requireSession } from '../../core/auth/middleware.js';
import { parseWith, ProblemError, sendOutcome } from '../../core/http/problem.js';
import { requirePlatformPermission as perm } from '../../platform-admin/permissions.js';
import * as approvals from './approvals.service.js';
import * as cats from './categories.service.js';
import { accessReason, actorOf, type PlatformDeps } from './common.js';
import { loyaltyMonitor } from './monitor.service.js';
import * as ops from './ops.service.js';
import * as tenants from './tenants.service.js';
import * as users from './users.service.js';

/** /api/v1/platform administration routes on admin-api (plan §19.11, §24 A-02–A-04, A-09–A-16). */
const Id = z.object({ id: z.uuid() });
const TwoIds = z.object({ id: z.uuid(), sub: z.uuid() });
const locale = (req: Request): AppLocale => z.object({ locale: z.enum(LOCALES).catch('fr') }).loose().parse(req.query).locale;
const Page = z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) });
const reason = z.string().trim().min(5).max(500);
const Checklist = z.strictObject({ identityVerified: z.boolean(), requestFromAccountHolder: z.boolean() });
const roles = z.array(z.enum(PLATFORM_ROLES)).max(3);

export function platformAdminRouter(deps: PlatformDeps): Router {
  const r = Router();
  const db = deps.db;
  r.use(requireSession);

  // A-02 overview and A-16 loyalty monitor
  r.get('/overview', perm(db, 'platform:analytics'), async (req, res) => {
    const { period } = z.object({ period: z.coerce.number().int().min(1).max(365).default(30) }).parse(req.query);
    sendOutcome(res, await ops.overview(deps, req.platformPermissions!, period, locale(req)));
  });
  r.get('/loyalty-monitor', perm(db, 'platform:analytics'), async (req, res) => {
    const q = z.object({ categoryCode: z.string().max(40).optional(), earningModel: z.enum(['per_visit', 'per_service', 'per_amount']).optional() }).parse(req.query);
    sendOutcome(res, await loyaltyMonitor(db, new Date(), { ...q, locale: locale(req) }));
  });

  // A-03 / A-04 tenants
  r.get('/tenants', perm(db, 'platform:tenants:read'), async (req, res) => {
    const q = Page.extend({
      q: z.string().trim().max(100).optional(),
      status: z.enum(['pending', 'trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived']).optional(),
      planCode: z.string().max(40).optional(),
      categoryCode: z.string().max(40).optional(),
      earningModel: z.enum(['per_visit', 'per_service', 'per_amount']).optional(),
      trialEndingWithinDays: z.coerce.number().int().min(0).max(90).optional(),
    }).parse(req.query);
    sendOutcome(res, await tenants.listTenants(deps, q, locale(req), new Date()));
  });
  r.get('/tenants/:id', perm(db, 'platform:tenants:read'), async (req, res) => {
    sendOutcome(res, await tenants.getTenant(deps, parseWith(Id, req.params).id, locale(req), new Date()));
  });
  r.post('/tenants/:id/status', perm(db, 'platform:tenants:status'), requireRecentReauth(), async (req, res) => {
    const body = parseWith(z.strictObject({ status: z.enum(['suspended', 'cancelled', 'archived', 'active', 'past_due', 'trial', 'pending']), reason }), req.body);
    sendOutcome(res, await tenants.changeStatus(deps, actorOf(req), req.platformRoles ?? [], parseWith(Id, req.params).id, body));
  });
  r.get('/tenants/:id/customers', perm(db, 'platform:tenant_data:read'), async (req, res) => {
    const why = accessReason(req);
    sendOutcome(res, await tenants.tenantCustomers(deps, actorOf(req), parseWith(Id, req.params).id, why, Page.extend({ q: z.string().trim().max(80).optional() }).parse(req.query)));
  });
  r.get('/tenants/:id/visits', perm(db, 'platform:tenant_data:read'), async (req, res) => {
    const why = accessReason(req);
    sendOutcome(res, await tenants.tenantVisits(deps, actorOf(req), parseWith(Id, req.params).id, why, Page.parse(req.query)));
  });
  r.get('/tenants/:id/audit', perm(db, 'platform:tenant_data:read'), async (req, res) => {
    const why = accessReason(req);
    sendOutcome(res, await tenants.tenantAudit(deps, actorOf(req), parseWith(Id, req.params).id, why, Page.parse(req.query)));
  });
  r.post('/tenants/:id/customers/:sub/reveal-phone', perm(db, 'platform:tenant_data:read'), async (req, res) => {
    const why = accessReason(req);
    const { id, sub } = parseWith(TwoIds, req.params);
    sendOutcome(res, await tenants.revealPhone(deps, actorOf(req), id, sub, why));
  });
  r.put('/tenants/:id/capabilities/:capability', perm(db, 'platform:categories'), requireRecentReauth(), async (req, res) => {
    const { id, capability } = parseWith(z.object({ id: z.uuid(), capability: z.enum(tenants.CAPABILITIES) }), req.params);
    sendOutcome(res, await tenants.setCapability(deps, actorOf(req), id, capability, parseWith(z.strictObject({ enabled: z.boolean().nullable(), reason }), req.body)));
  });
  r.get('/tenants/:id/category-change/preview', perm(db, 'platform:categories'), async (req, res) => {
    const { to } = z.object({ to: z.string().min(2).max(40) }).parse(req.query);
    sendOutcome(res, await tenants.categoryPreview(deps, actorOf(req), parseWith(Id, req.params).id, to, locale(req)));
  });
  r.post('/tenants/:id/category', perm(db, 'platform:categories'), requireRecentReauth(), async (req, res) => {
    const body = parseWith(z.strictObject({ categoryCode: z.string().min(2).max(40), previewHash: z.string().regex(/^[0-9a-f]{64}$/), reason }), req.body);
    sendOutcome(res, await tenants.categoryConfirm(deps, actorOf(req), parseWith(Id, req.params).id, body, locale(req)));
  });

  // A-14 approvals and purge
  r.get('/approvals', perm(db, 'platform:approvals'), async (req, res) => {
    sendOutcome(res, await approvals.listApprovals(deps, z.object({ status: z.enum(['pending', 'approved', 'rejected', 'expired', 'executed']).optional() }).parse(req.query)));
  });
  r.post('/approvals', perm(db, 'platform:approvals'), async (req, res) => {
    const body = parseWith(z.strictObject({ action: z.literal('tenant_purge'), targetTenantId: z.uuid(), reason: z.string().trim().min(10).max(500) }), req.body);
    sendOutcome(res, await approvals.requestApproval(deps, actorOf(req), body));
  });
  r.post('/approvals/:id/approve', perm(db, 'platform:approvals'), requireRecentReauth(), async (req, res) => sendOutcome(res, await approvals.decide(deps, actorOf(req), parseWith(Id, req.params).id, 'approve')));
  r.post('/approvals/:id/reject', perm(db, 'platform:approvals'), async (req, res) => sendOutcome(res, await approvals.decide(deps, actorOf(req), parseWith(Id, req.params).id, 'reject')));
  r.post('/tenants/:id/purge', perm(db, 'platform:tenants:purge'), requireRecentReauth(), async (req, res) => {
    const { approvalId } = parseWith(z.strictObject({ approvalId: z.uuid() }), req.body);
    sendOutcome(res, await approvals.purgeTenant(deps, actorOf(req), parseWith(Id, req.params).id, approvalId));
  });

  // A-09 platform users
  r.get('/users', perm(db, 'platform:users'), async (_req, res) => sendOutcome(res, await users.listUsers(deps)));
  r.post('/users', perm(db, 'platform:users'), requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await users.grantRoles(deps, actorOf(req), parseWith(z.strictObject({ email: z.email().max(254), roles: roles.min(1), reason }), req.body)));
  });
  r.patch('/users/:id', perm(db, 'platform:users'), requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await users.setRoles(deps, actorOf(req), parseWith(Id, req.params).id, parseWith(z.strictObject({ roles, reason }), req.body)));
  });
  r.post('/users/:id/reset-mfa', perm(db, 'platform:users'), requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await users.resetPlatformUserMfa(deps, actorOf(req), parseWith(Id, req.params).id, parseWith(z.strictObject({ reason }), req.body).reason));
  });

  // A-10 support actions
  r.get('/support/users', perm(db, 'platform:support_actions'), async (req, res) => {
    const { email } = z.object({ email: z.string().trim().min(3).max(254) }).parse(req.query);
    sendOutcome(res, await users.supportLookup(deps, actorOf(req), email));
  });
  r.post('/support/resend-invitation', perm(db, 'platform:support_actions'), async (req, res) => {
    sendOutcome(res, await users.resendInvitation(deps, actorOf(req), parseWith(z.strictObject({ invitationId: z.uuid(), reason, checklist: Checklist }), req.body)));
  });
  r.post('/support/reset-owner-mfa', perm(db, 'platform:support_actions'), async (req, res) => {
    sendOutcome(res, await users.resetOwnerMfa(deps, actorOf(req), parseWith(z.strictObject({ userId: z.uuid(), reason, checklist: Checklist }), req.body)));
  });
  r.post('/support/unlock-user', perm(db, 'platform:support_actions'), async (req, res) => {
    sendOutcome(res, await users.unlockUser(deps, actorOf(req), parseWith(z.strictObject({ userId: z.uuid(), reason, checklist: Checklist }), req.body)));
  });

  // A-11 audit
  r.get('/audit', perm(db, 'platform:audit'), async (req, res) => {
    const q = Page.extend({
      actor: z.string().trim().max(254).optional(),
      tenantId: z.uuid().optional(),
      categoryCode: z.string().max(40).optional(),
      action: z.string().regex(/^[a-z_.]{2,80}$/).optional(),
      actorType: z.enum(['user', 'platform', 'system', 'customer']).optional(),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
    }).parse(req.query);
    sendOutcome(res, await ops.platformAuditLog(deps, req.platformRoles ?? [], q));
  });

  // A-12 wallet health and dead letters
  r.get('/wallet-health', perm(db, 'platform:wallet_health'), async (_req, res) => sendOutcome(res, await ops.walletHealth(deps)));
  r.get('/jobs/dead-letter', perm(db, 'platform:wallet_health'), async (_req, res) => sendOutcome(res, await ops.deadLetters(deps)));
  r.post('/jobs/:id/retry', perm(db, 'platform:wallet_health'), async (req, res) => sendOutcome(res, await ops.retryJob(deps, actorOf(req), parseWith(Id, req.params).id)));

  // A-13 configuration
  r.get('/config', perm(db, 'platform:config'), async (_req, res) => sendOutcome(res, await ops.getConfig(deps)));
  r.put('/config/:key', perm(db, 'platform:config'), requireRecentReauth(), async (req, res) => {
    const { key } = z.object({ key: z.string().regex(/^[a-z0-9_.]{2,80}$/) }).parse(req.params);
    sendOutcome(res, await ops.putConfig(deps, actorOf(req), key, parseWith(z.strictObject({ value: z.unknown(), reason }), req.body)));
  });

  // A-15 categories
  const catPerm = perm(db, 'platform:categories');
  r.get('/categories', catPerm, async (_req, res) => sendOutcome(res, await cats.listCategories(deps)));
  r.get('/categories/:id', catPerm, async (req, res) => sendOutcome(res, await cats.getCategory(deps, parseWith(Id, req.params).id)));
  r.post('/categories', catPerm, async (req, res) => sendOutcome(res, await cats.createCategory(deps, actorOf(req), parseWith(cats.CategoryBody, req.body))));
  r.patch('/categories/:id', catPerm, async (req, res) => {
    const body = parseWith(cats.CategoryPatch, req.body);
    // Retiring needs a TOTP re-auth (§6.4) and a reason.
    if (body.status === 'retired' && (!hasRecentReauth(req) || !body.reason || body.reason.length < 5)) {
      throw new ProblemError(hasRecentReauth(req) ? 'VALIDATION_FAILED' : 'REAUTH_REQUIRED', undefined, {}, hasRecentReauth(req) ? [{ path: 'reason', code: 'required', message: 'a reason is required to retire' }] : undefined);
    }
    sendOutcome(res, await cats.updateCategory(deps, actorOf(req), parseWith(Id, req.params).id, body));
  });
  r.post('/categories/:id/service-templates', catPerm, async (req, res) => sendOutcome(res, await cats.createServiceTemplate(deps, actorOf(req), parseWith(Id, req.params).id, parseWith(cats.ServiceTemplateBody, req.body))));
  r.patch('/categories/:id/service-templates/:sub', catPerm, async (req, res) => {
    const { id, sub } = parseWith(TwoIds, req.params);
    sendOutcome(res, await cats.updateServiceTemplate(deps, actorOf(req), id, sub, parseWith(cats.ServiceTemplateBody, req.body)));
  });
  r.post('/categories/:id/loyalty-templates', catPerm, async (req, res) => sendOutcome(res, await cats.saveLoyaltyTemplate(deps, actorOf(req), parseWith(Id, req.params).id, null, parseWith(cats.LoyaltyTemplateBody, req.body))));
  r.patch('/categories/:id/loyalty-templates/:sub', catPerm, async (req, res) => {
    const { id, sub } = parseWith(TwoIds, req.params);
    sendOutcome(res, await cats.saveLoyaltyTemplate(deps, actorOf(req), id, sub, parseWith(cats.LoyaltyTemplateBody, req.body)));
  });
  r.post('/categories/:id/attributes', catPerm, async (req, res) => sendOutcome(res, await cats.createAttribute(deps, actorOf(req), parseWith(Id, req.params).id, parseWith(cats.AttributeBody, req.body))));
  r.patch('/categories/:id/attributes/:sub', catPerm, async (req, res) => {
    const { id, sub } = parseWith(TwoIds, req.params);
    sendOutcome(res, await cats.updateAttribute(deps, actorOf(req), id, sub, parseWith(cats.AttributePatch, req.body)));
  });
  return r;
}
