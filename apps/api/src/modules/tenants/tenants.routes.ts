import { Router } from 'express';
import type { Kysely } from 'kysely';
import { clientIp, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import type { ObjectStore } from '../../core/storage/object-store.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import { removeTenantLogo, UploadLogoBody, uploadTenantLogo } from './logo.js';
import { LocaleQuery, UpdateTenantBody } from './tenants.schemas.js';
import * as service from './tenants.service.js';

/** Mounted at /api/v1/t/:slug after requireSession + resolveTenant. */
export function tenantProfileRouter(db: Kysely<Database>, store?: ObjectStore): Router {
  const r = Router();

  r.get('/', requireStatus('member'), async (req, res) => {
    const { locale } = parseWith(LocaleQuery, req.query);
    sendOutcome(res, await service.getTenant(db, tenantOf(req), req.session!.userId, locale));
  });

  r.patch('/', requirePermission('tenant:update'), requireStatus('configure'), async (req, res) => {
    const body = parseWith(UpdateTenantBody, req.body);
    sendOutcome(res, await service.updateTenant(db, tenantOf(req), req.session!.userId, body, { ip: clientIp(req), userAgent: userAgent(req) }));
  });

  if (store) {
    r.put('/logo', requirePermission('tenant:update'), requireStatus('configure'), async (req, res) => {
      const { dataBase64 } = parseWith(UploadLogoBody, req.body);
      sendOutcome(res, await uploadTenantLogo(db, store, tenantOf(req), req.session!.userId, dataBase64, { ip: clientIp(req), userAgent: userAgent(req) }));
    });

    r.delete('/logo', requirePermission('tenant:update'), requireStatus('configure'), async (req, res) => {
      sendOutcome(res, await removeTenantLogo(db, store, tenantOf(req), req.session!.userId, { ip: clientIp(req), userAgent: userAgent(req) }));
    });
  }

  return r;
}
