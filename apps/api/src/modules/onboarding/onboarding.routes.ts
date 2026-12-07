import { Router, type Request } from 'express';
import type { Kysely } from 'kysely';
import { clientIp, requireSession, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requireRole, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import { CreateTenantBody, SlugQuery, StartTrialBody } from './onboarding.schemas.js';
import * as service from './onboarding.service.js';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });

/** /api/v1/onboarding — before any tenant exists. */
export function onboardingRouter(db: Kysely<Database>): Router {
  const r = Router();
  r.use(requireSession);

  r.get('/slug-availability', async (req, res) => {
    res.json(await service.slugAvailable(db, parseWith(SlugQuery, req.query).slug));
  });

  r.post('/tenants', async (req, res) => {
    sendOutcome(res, await service.createTenant(db, req.session!.userId, parseWith(CreateTenantBody, req.body), meta(req)));
  });

  return r;
}

/** /api/v1/t/:slug/onboarding — owner only (plan §19.4). */
export function tenantOnboardingRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });
  r.use(requireRole('owner'));

  r.get('/', requireStatus('member'), async (req, res) => {
    sendOutcome(res, await service.onboardingStatus(db, tenantOf(req), req.session!.userId));
  });

  r.delete('/', requireStatus('onboarding'), async (req, res) => {
    sendOutcome(res, await service.abandonBusiness(db, tenantOf(req), req.session!.userId, meta(req)));
  });

  r.post('/start-trial', requireStatus('onboarding'), async (req, res) => {
    sendOutcome(res, await service.startTrial(db, tenantOf(req), req.session!.userId, parseWith(StartTrialBody, req.body), meta(req)));
  });

  return r;
}
