import { Router } from 'express';
import type { Kysely } from 'kysely';
import { clientIp, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import { LocaleQuery, UpdateTenantBody } from './tenants.schemas.js';
import * as service from './tenants.service.js';

/** Mounted at /api/v1/t/:slug after requireSession + resolveTenant. */
export function tenantProfileRouter(db: Kysely<Database>): Router {
  const r = Router();

  r.get('/', requireStatus('member'), async (req, res) => {
    const { locale } = parseWith(LocaleQuery, req.query);
    sendOutcome(res, await service.getTenant(db, tenantOf(req), req.session!.userId, locale));
  });

  r.patch('/', requirePermission('tenant:update'), requireStatus('configure'), async (req, res) => {
    const body = parseWith(UpdateTenantBody, req.body);
    sendOutcome(res, await service.updateTenant(db, tenantOf(req), req.session!.userId, body, { ip: clientIp(req), userAgent: userAgent(req) }));
  });

  return r;
}
