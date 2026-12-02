import { Router, type Request } from 'express';
import type { Kysely } from 'kysely';
import { clientIp, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requirePermission, requireRole, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import { AttributeValueParam, CreateServiceBody, ListServicesQuery, OnboardingServicesBody, ServiceIdParam, UpdateServiceBody } from './services.schemas.js';
import * as service from './services.service.js';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });

/** /api/v1/t/:slug/services (plan §19.4, B-14). */
export function servicesRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });

  r.get('/', requirePermission('catalog:read'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await service.listServices(db, tenantOf(req), req.session!.userId, parseWith(ListServicesQuery, req.query)));
  });

  r.post('/', requirePermission('services:manage'), requireStatus('operate'), async (req, res) => {
    sendOutcome(res, await service.createService(db, tenantOf(req), req.session!.userId, parseWith(CreateServiceBody, req.body), meta(req)));
  });

  r.patch('/:id', requirePermission('services:manage'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(ServiceIdParam, req.params);
    sendOutcome(res, await service.updateService(db, tenantOf(req), req.session!.userId, id, parseWith(UpdateServiceBody, req.body), meta(req)));
  });

  r.delete('/:id/attribute-values/:definitionId', requirePermission('services:manage'), requireStatus('operate'), async (req, res) => {
    const { id, definitionId } = parseWith(AttributeValueParam, req.params);
    sendOutcome(res, await service.deleteAttributeValue(db, tenantOf(req), req.session!.userId, id, definitionId, meta(req)));
  });

  return r;
}

/** POST /api/v1/t/:slug/onboarding/services — owner · onboarding (plan §14.1 step 5). */
export function onboardingServicesRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });
  r.post('/', requireRole('owner'), requireStatus('onboarding'), async (req, res) => {
    sendOutcome(res, await service.createOnboardingServices(db, tenantOf(req), req.session!.userId, parseWith(OnboardingServicesBody, req.body), meta(req)));
  });
  return r;
}
