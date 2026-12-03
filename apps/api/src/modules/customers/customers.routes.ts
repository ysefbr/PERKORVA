import { Router, type Request } from 'express';
import { clientIp, requireRecentReauth, userAgent } from '../../core/auth/middleware.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requireIdempotencyKey } from '../../core/idempotency/idempotency.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import {
  AnonymizeBody,
  CreateCustomerBody,
  ExportBody,
  IdParam,
  LocaleQuery,
  ListCustomersQuery,
  OptionalReasonBody,
  QrResolveBody,
  ReasonBody,
  RotateBody,
  UpdateCustomerBody,
} from './customers.schemas.js';
import * as customers from './customers.service.js';
import type { CustomerDeps } from './customers.service.js';
import * as exportsService from './exports.service.js';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });
const uid = (req: Request) => req.session!.userId;

/** /api/v1/t/:slug/customers (plan §19.5). */
export function customersRouter(deps: CustomerDeps): Router {
  const r = Router({ mergeParams: true });

  r.get('/', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await customers.listCustomers(deps, tenantOf(req), uid(req), parseWith(ListCustomersQuery, req.query)));
  });
  r.post('/', requirePermission('customers:create'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    const body = parseWith(CreateCustomerBody, req.body);
    sendOutcome(res, await customers.createCustomer(deps, tenantOf(req), uid(req), req.idempotencyKey!, body, meta(req)));
  });
  r.post('/exports', requirePermission('customers:export'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await exportsService.requestExport(deps, tenantOf(req), uid(req), parseWith(ExportBody, req.body).filters, meta(req)));
  });
  r.get('/:id', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await customers.getCustomer(deps, tenantOf(req), uid(req), parseWith(IdParam, req.params).id, LocaleQuery.parse(req.query).locale));
  });
  r.get('/:id/consent-history', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await customers.consentHistory(deps, tenantOf(req), uid(req), parseWith(IdParam, req.params).id));
  });
  r.patch('/:id', requirePermission('customers:update'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await customers.updateCustomer(deps, tenantOf(req), uid(req), id, parseWith(UpdateCustomerBody, req.body), meta(req)));
  });
  r.post('/:id/deactivate', requirePermission('customers:deactivate'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await customers.deactivateCustomer(deps, tenantOf(req), uid(req), id, parseWith(ReasonBody, req.body).reason, meta(req)));
  });
  r.post('/:id/reactivate', requirePermission('customers:deactivate'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await customers.reactivateCustomer(deps, tenantOf(req), uid(req), id, parseWith(OptionalReasonBody, req.body).reason, meta(req)));
  });
  r.post('/:id/anonymize', requirePermission('customers:anonymize'), requireStatus('read'), requireRecentReauth(), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await customers.anonymizeCustomer(deps, tenantOf(req), uid(req), id, parseWith(AnonymizeBody, req.body).confirmFirstName, meta(req)));
  });
  r.post('/:id/credentials/rotate', requirePermission('customers:rotate_credentials'), requireStatus('operate'), requireIdempotencyKey, async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await customers.rotateCredentials(deps, tenantOf(req), uid(req), id, req.idempotencyKey!, parseWith(RotateBody, req.body), meta(req)));
  });
  return r;
}

/** /api/v1/t/:slug/exports/:id (status and download). */
export function exportsRouter(deps: CustomerDeps): Router {
  const r = Router({ mergeParams: true });
  r.get('/:id', requirePermission('customers:export'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await exportsService.exportStatus(deps, tenantOf(req), uid(req), parseWith(IdParam, req.params).id));
  });
  r.get('/:id/download', requirePermission('customers:export'), requireStatus('read'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    const outcome = await exportsService.downloadExport(deps, tenantOf(req), uid(req), id, meta(req));
    if (outcome.kind !== 'ok') return sendOutcome(res, outcome);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="customers-${id}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(outcome.body);
  });
  return r;
}

/** POST /api/v1/t/:slug/qr/resolve (qr:resolve · read; 60/min/member). */
export function qrRouter(deps: CustomerDeps): Router {
  const r = Router({ mergeParams: true });
  r.post('/resolve', requirePermission('qr:resolve'), requireStatus('read'), async (req, res) => {
    sendOutcome(res, await customers.resolveQr(deps, tenantOf(req), uid(req), parseWith(QrResolveBody, req.body).payload, meta(req), LocaleQuery.parse(req.query).locale));
  });
  return r;
}
