import { Router, type Request } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import * as analytics from './analytics.service.js';
import { auditTrail } from './audit.service.js';
import { queryDate } from '../../core/validation/fields.js';

/** Default window: the last 30 days. */
const Range = z.strictObject({
  from: queryDate.default(() => new Date(Date.now() - 30 * 86_400_000)),
  to: queryDate.default(() => new Date()),
  locale: z.string().optional(),
});
const SeriesQuery = Range.extend({ granularity: z.enum(['day', 'week', 'month']).default('day'), branchId: z.uuid().optional() });
const MonthQuery = z.strictObject({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
const AuditQuery = z.strictObject({
  action: z.string().regex(/^[a-z_]+(\.[a-z_.]+)?$/).optional(),
  actorId: z.uuid().optional(),
  targetId: z.uuid().optional(),
  from: queryDate.optional(),
  to: queryDate.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Mounted at /api/v1/t/:slug (plan §19.7). */
export function analyticsRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });
  const user = (req: Request) => req.session!.userId;
  r.get('/analytics/overview', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.overview(db, tenantOf(req), user(req)));
  });
  r.get('/analytics/visits', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.visitSeries(db, tenantOf(req), user(req), parseWith(SeriesQuery, req.query)));
  });
  r.get('/analytics/customers', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.customerStats(db, tenantOf(req), user(req), parseWith(Range, req.query)));
  });
  r.get('/analytics/rewards', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.rewardStats(db, tenantOf(req), user(req), parseWith(Range, req.query)));
  });
  r.get('/analytics/spend', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.spendStats(db, tenantOf(req), user(req), parseWith(Range, req.query)));
  });
  r.get('/analytics/reviews', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.reviewStats(db, tenantOf(req), user(req), parseWith(Range, req.query)));
  });
  r.get('/analytics/staff', requirePermission('analytics:staff'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.staffStats(db, tenantOf(req), user(req), parseWith(Range, req.query)));
  });
  r.get('/analytics/write-offs', requirePermission('analytics:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await analytics.writeOffs(db, tenantOf(req), user(req), parseWith(MonthQuery, req.query).month));
  });
  r.get('/audit', requirePermission('audit:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await auditTrail(db, tenantOf(req), user(req), parseWith(AuditQuery, req.query)));
  });
  return r;
}
