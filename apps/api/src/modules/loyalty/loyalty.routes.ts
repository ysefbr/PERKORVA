import { Router, type Request } from 'express';
import type { Kysely } from 'kysely';
import { ProgramRulesInput } from '@lp/contracts';
import { clientIp, hasRecentReauth, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, ProblemError, sendOutcome } from '../../core/http/problem.js';
import { requireIdempotencyKey } from '../../core/idempotency/idempotency.js';
import { requirePermission, requireRole, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import {
  AdjustmentBody,
  CancelBody,
  IdParam,
  LocaleQuery,
  PartialRefundBody,
  PreviewBody,
  RedeemBody,
  ReviewBody,
  RewardsQuery,
  VisitBody,
  VisitsQuery,
  VoidBody,
} from './loyalty.schemas.js';
import * as program from './program.service.js';
import * as rewards from './rewards.service.js';
import * as visits from './visits.service.js';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });
const locale = (req: Request) => LocaleQuery.parse(req.query).locale;
const KEY = /^[A-Za-z0-9_-]{16,64}$/;

/** Optional Idempotency-Key (PUT /loyalty/program): validated when present. */
function optionalKey(req: Request): string | undefined {
  const k = req.header('idempotency-key');
  if (k === undefined) return undefined;
  if (!KEY.test(k)) throw new ProblemError('VALIDATION_FAILED', undefined, {}, [{ path: 'Idempotency-Key', code: 'invalid_format', message: '16–64 characters [A-Za-z0-9_-] required' }]);
  return k;
}

/** Mounted at /api/v1/t/:slug (plan §19.6). */
export function loyaltyRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });
  const user = (req: Request) => req.session!.userId;

  // ── Program (B-12) ──
  r.get('/loyalty/program', requirePermission('loyalty:read'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await program.getProgram(db, tenantOf(req), user(req), locale(req)));
  });
  r.get('/loyalty/program/versions', requirePermission('loyalty:read'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await program.listVersions(db, tenantOf(req), user(req), locale(req)));
  });
  r.get('/loyalty/templates', requirePermission('loyalty:read'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await program.listTemplates(db, tenantOf(req), user(req), locale(req)));
  });
  r.put('/loyalty/program', requirePermission('loyalty:manage'), requireStatus('operate'), async (req, res) => {
    const key = optionalKey(req);
    sendOutcome(res, await program.updateProgram(db, tenantOf(req), user(req), parseWith(ProgramRulesInput, req.body), key, locale(req), meta(req)));
  });
  r.post('/loyalty/program/preview', requirePermission('loyalty:manage'), requireStatus('member'), async (req, res) => {
    const body = parseWith(PreviewBody, req.body);
    sendOutcome(res, await program.previewProgram(db, tenantOf(req), user(req), body.rules, body.sample, locale(req)));
  });
  r.post('/loyalty/program/activate', requirePermission('loyalty:manage'), requireStatus('operate'), async (req, res) => {
    sendOutcome(res, await program.setProgramStatus(db, tenantOf(req), user(req), 'active', meta(req)));
  });
  r.post('/loyalty/program/pause', requirePermission('loyalty:manage'), requireStatus('operate'), async (req, res) => {
    sendOutcome(res, await program.setProgramStatus(db, tenantOf(req), user(req), 'paused', meta(req)));
  });
  // §14.1 step 9: activate the program and finish onboarding.
  r.post('/onboarding/activate-program', requireRole('owner'), requireStatus('operate'), async (req, res) => {
    sendOutcome(res, await program.setProgramStatus(db, tenantOf(req), user(req), 'active', meta(req), { finishOnboarding: true }));
  });

  // ── Visits (T1, T3, review, partial refund) ──
  r.post('/visits/quote', requirePermission('visits:create'), requireStatus('operate'), async (req, res) => {
    sendOutcome(res, await visits.quoteVisit(db, tenantOf(req), user(req), parseWith(VisitBody, req.body)));
  });
  r.post('/visits', requirePermission('visits:create'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    sendOutcome(res, await visits.recordVisit(db, tenantOf(req), user(req), req.idempotencyKey!, parseWith(VisitBody, req.body), locale(req), meta(req)));
  });
  r.get('/visits', requirePermission('visits:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await visits.listVisits(db, tenantOf(req), user(req), parseWith(VisitsQuery, req.query)));
  });
  r.get('/visits/:id', requirePermission('visits:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await visits.getVisit(db, tenantOf(req), user(req), parseWith(IdParam, req.params).id));
  });
  r.get('/visits/:id/void-preview', requirePermission('visits:void'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await visits.voidPreview(db, tenantOf(req), user(req), parseWith(IdParam, req.params).id));
  });
  r.post('/visits/:id/void', requirePermission('visits:void'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await visits.voidVisit(db, tenantOf(req), user(req), id, req.idempotencyKey!, parseWith(VoidBody, req.body), locale(req), meta(req)));
  });
  r.post('/visits/:id/review', requirePermission('visits:review'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await visits.reviewVisit(db, tenantOf(req), user(req), id, req.idempotencyKey!, parseWith(ReviewBody, req.body).note, meta(req)));
  });
  r.post('/visits/:id/partial-refund', requirePermission('loyalty:adjust'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await visits.partialRefund(db, tenantOf(req), user(req), id, req.idempotencyKey!, parseWith(PartialRefundBody, req.body), locale(req), meta(req)));
  });

  // ── Rewards (T2, T5) ──
  r.get('/rewards', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    const q = parseWith(RewardsQuery, req.query);
    sendOutcome(res, await rewards.listRewards(db, tenantOf(req), user(req), q, q.locale));
  });
  r.post('/rewards/:id/redeem', requirePermission('rewards:redeem'), requireStatus('redeem'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await rewards.redeemReward(db, tenantOf(req), user(req), id, req.idempotencyKey!, parseWith(RedeemBody, req.body), locale(req), meta(req)));
  });
  r.post('/rewards/:id/cancel', requirePermission('rewards:cancel'), requireStatus('redeem'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await rewards.cancelReward(db, tenantOf(req), user(req), id, req.idempotencyKey!, parseWith(CancelBody, req.body).reason, locale(req), meta(req)));
  });

  // ── Adjustments (T4), cycles and the profile's loyalty tabs ──
  r.post('/customers/:id/loyalty-adjustments', requirePermission('loyalty:adjust'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await rewards.adjustPoints(db, tenantOf(req), user(req), id, req.idempotencyKey!, parseWith(AdjustmentBody, req.body), hasRecentReauth(req), locale(req), meta(req)));
  });
  r.get('/customers/:id/loyalty', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await rewards.customerLoyalty(db, tenantOf(req), user(req), parseWith(IdParam, req.params).id, locale(req)));
  });
  r.get('/cycles/:id', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await rewards.getCycle(db, tenantOf(req), user(req), parseWith(IdParam, req.params).id, locale(req)));
  });

  return r;
}
