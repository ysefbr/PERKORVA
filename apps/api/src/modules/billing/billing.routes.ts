import express, { Router, type Request, type Response } from 'express';
import { hasRecentReauth, requireRecentReauth, requireSession } from '../../core/auth/middleware.js';
import { parseWith, ProblemError, sendOutcome } from '../../core/http/problem.js';
import { requireIdempotencyKey } from '../../core/idempotency/idempotency.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import { requireAnyPlatformPermission, requirePlatformPermission } from '../../platform-admin/permissions.js';
import type { BillingDeps } from './activation.js';
import * as s from './billing.schemas.js';
import { ingestWebhook } from './jobs.js';
import * as reports from './payment-reports.js';
import * as platform from './platform.service.js';
import { FakeProvider, type RawWebhook } from './provider.js';
import * as svc from './subscription.service.js';

const uid = (req: Request) => req.session!.userId;

function sendPdf(res: Response, outcome: Awaited<ReturnType<typeof svc.invoicePdf>>) {
  if (outcome.kind === 'rejected') return sendOutcome(res, outcome);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${outcome.body.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(outcome.body.pdf);
}

/** /api/v1/t/:slug/billing (plan §19.8, B-16). */
export function tenantBillingRouter(deps: BillingDeps): Router {
  const r = Router({ mergeParams: true });
  r.use(requireStatus('billing'));
  r.get('/subscription', requirePermission('billing:read'), async (req, res) => {
    sendOutcome(res, await svc.getSubscription(deps, tenantOf(req), uid(req)));
  });
  r.post('/checkout', requirePermission('billing:manage'), requireIdempotencyKey, async (req, res) => {
    sendOutcome(res, await svc.checkout(deps, tenantOf(req), uid(req), req.idempotencyKey!, parseWith(s.CheckoutBody, req.body)));
  });
  r.post('/change-plan', requirePermission('billing:manage'), async (req, res) => {
    sendOutcome(res, await svc.changePlan(deps, tenantOf(req), uid(req), parseWith(s.ChangePlanBody, req.body)));
  });
  r.post('/cancel', requirePermission('billing:manage'), requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await svc.cancel(deps, tenantOf(req), uid(req), parseWith(s.CancelBody, req.body)));
  });
  r.post('/resume', requirePermission('billing:manage'), async (req, res) => {
    sendOutcome(res, await svc.resume(deps, tenantOf(req), uid(req)));
  });
  r.get('/invoices', requirePermission('billing:read'), async (req, res) => {
    sendOutcome(res, await svc.listInvoices(deps, tenantOf(req), uid(req), parseWith(s.ListQuery, req.query)));
  });
  r.get('/invoices/:id/pdf', requirePermission('billing:read'), async (req, res) => {
    const { id } = parseWith(s.IdParam, req.params);
    sendPdf(res, await svc.invoicePdf(deps, { tenantId: tenantOf(req).tenantId, userId: uid(req), actorType: 'user' }, id));
  });
  r.post('/invoices/:id/payment-reports', requirePermission('billing:manage'), async (req, res) => {
    const { id } = parseWith(s.IdParam, req.params);
    sendOutcome(res, await reports.createPaymentReport(deps, tenantOf(req), uid(req), id, parseWith(s.PaymentReportBody, req.body)));
  });
  r.get('/payments', requirePermission('billing:read'), async (req, res) => {
    sendOutcome(res, await svc.listPayments(deps, tenantOf(req), uid(req), parseWith(s.ListQuery, req.query)));
  });
  return r;
}

const flatHeaders = (req: Request): Record<string, string> =>
  Object.fromEntries(Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k.toLowerCase(), v]] : Array.isArray(v) ? [[k.toLowerCase(), v.join(',')]] : [])));
const flatQuery = (req: Request): Record<string, string> => Object.fromEntries(Object.entries(req.query).filter(([, v]) => typeof v === 'string') as [string, string][]);

/**
 * POST (and GET) /webhooks/payments/{provider} (§15.6 step 2). Mounted OUTSIDE the session chain and
 * BEFORE the JSON parser: the exact body bytes are stored for signature verification.
 */
export function webhooksRouter(deps: BillingDeps): Router {
  const r = Router();
  r.use(express.text({ type: () => true, limit: '100kb' }));
  const handle = async (req: Request, res: Response) => {
    const provider = deps.provider;
    if (!provider || provider.id !== req.params.provider) throw new ProblemError('ROUTE_NOT_FOUND');
    const raw: RawWebhook = { method: req.method, headers: flatHeaders(req), body: typeof req.body === 'string' ? req.body : '', query: flatQuery(req) };
    const result = await ingestWebhook(deps, provider, raw);
    if (!result) throw new ProblemError('VALIDATION_FAILED', 'unparseable notification');
    res.status(200).json({ received: true });
  };
  r.post('/:provider', handle);
  r.get('/:provider', handle);
  return r;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Development-only fake gateway checkout page (ADR 0012 #5). Mounted only when PAYMENT_PROVIDER=fake,
 * which env validation forbids in production. "Pay" or "Fail" updates the fake state, sends the signed
 * webhook through the real ingestion path, then redirects to the business's return page.
 */
export function fakeGatewayRouter(deps: BillingDeps, fake: FakeProvider): Router {
  const r = Router();
  r.use(express.urlencoded({ extended: false, limit: '1kb' }));
  r.get('/:ref', async (req, res) => {
    const state = await fake.state(String(req.params.ref)).catch(() => null);
    if (!state) throw new ProblemError('ROUTE_NOT_FOUND');
    const amount = (state.amountMinor / 1000).toFixed(3);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' http: https:");
    res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Fake gateway</title>
<body style="font-family:system-ui;max-width:28rem;margin:4rem auto;padding:1rem">
<h1>Fake payment gateway (development)</h1><p>Amount: <strong>${escapeHtml(amount)} ${escapeHtml(state.currency)}</strong></p><p>Status: ${escapeHtml(state.status)}</p>
<form method="post"><button name="outcome" value="succeeded" style="padding:.6rem 1rem">Pay</button> <button name="outcome" value="failed" style="padding:.6rem 1rem">Fail</button></form></body></html>`);
  });
  r.post('/:ref', async (req, res) => {
    const outcome = (req.body as { outcome?: string }).outcome === 'failed' ? 'failed' : 'succeeded';
    const done = await fake.complete(String(req.params.ref), outcome).catch(() => null);
    if (!done) throw new ProblemError('ROUTE_NOT_FOUND');
    await ingestWebhook(deps, fake, done.raw);
    res.redirect(303, done.returnUrl);
  });
  return r;
}

/** /api/v1/platform billing routes on admin-api (§19.11, A-05–A-08). */
export function platformBillingRouter(deps: BillingDeps): Router {
  const r = Router();
  const billing = requirePlatformPermission(deps.db, 'platform:billing');
  const plans = requirePlatformPermission(deps.db, 'platform:plans');
  r.use(requireSession);

  r.get('/subscriptions', billing, async (req, res) => sendOutcome(res, await platform.listSubscriptions(deps, parseWith(s.SubscriptionsQuery, req.query))));
  r.get('/subscriptions/:id', billing, async (req, res) => sendOutcome(res, await platform.getSubscription(deps, parseWith(s.IdParam, req.params).id)));
  r.patch('/subscriptions/:id', billing, async (req, res) =>
    sendOutcome(res, await platform.patchSubscription(deps, uid(req), parseWith(s.IdParam, req.params).id, parseWith(s.PatchSubscriptionBody, req.body))),
  );

  // Billing admins read plans to change a subscription's plan (A-05); only platform:plans edits them (A-06).
  r.get('/plans', requireAnyPlatformPermission(deps.db, 'platform:plans', 'platform:billing'), async (_req, res) => sendOutcome(res, await platform.listPlans(deps)));
  r.post('/plans', plans, requireRecentReauth(), async (req, res) => sendOutcome(res, await platform.createPlan(deps, uid(req), parseWith(s.CreatePlanBody, req.body))));
  r.patch('/plans/:id', plans, async (req, res) => {
    const body = parseWith(s.UpdatePlanBody, req.body);
    if (platform.priceChanged(body) && !hasRecentReauth(req)) throw new ProblemError('REAUTH_REQUIRED');
    sendOutcome(res, await platform.updatePlan(deps, uid(req), parseWith(s.IdParam, req.params).id, body));
  });
  r.put('/plans/:id/entitlements', plans, async (req, res) =>
    sendOutcome(res, await platform.putEntitlements(deps, uid(req), parseWith(s.IdParam, req.params).id, parseWith(s.EntitlementsBody, req.body))),
  );

  r.get('/invoices', billing, async (req, res) => sendOutcome(res, await platform.listInvoices(deps, parseWith(s.InvoicesQuery, req.query))));
  r.get('/invoices/:id', billing, async (req, res) => sendOutcome(res, await platform.getInvoice(deps, parseWith(s.IdParam, req.params).id)));
  r.get('/invoices/:id/pdf', billing, async (req, res) => {
    const { id } = parseWith(s.IdParam, req.params);
    const head = await deps.db.selectFrom('invoices').select('tenant_id').where('id', '=', id).executeTakeFirst();
    if (!head) throw new ProblemError('INVOICE_NOT_FOUND');
    sendPdf(res, await svc.invoicePdf(deps, { tenantId: head.tenant_id, userId: uid(req), actorType: 'platform' }, id));
  });
  r.post('/invoices/:id/void', billing, async (req, res) =>
    sendOutcome(res, await platform.voidInvoiceByPlatform(deps, uid(req), parseWith(s.IdParam, req.params).id, parseWith(s.VoidBody, req.body).reason)),
  );
  r.post('/credit-notes', billing, async (req, res) => sendOutcome(res, await platform.createCreditNote(deps, uid(req), parseWith(s.CreditNoteBody, req.body))));

  r.get('/payments', billing, async (req, res) => sendOutcome(res, await platform.listPayments(deps, parseWith(s.PaymentsQuery, req.query))));
  r.post('/payments/manual', billing, async (req, res) => sendOutcome(res, await platform.recordManualPayment(deps, uid(req), parseWith(s.ManualPaymentBody, req.body))));
  r.post('/payments/:id/refund', billing, requireRecentReauth(), async (req, res) =>
    sendOutcome(res, await platform.refundPayment(deps, uid(req), parseWith(s.IdParam, req.params).id, parseWith(s.RefundBody, req.body))),
  );

  // ADR 0022: owner-reported transfers ("To confirm").
  r.get('/payment-reports', billing, async (req, res) => sendOutcome(res, await reports.listPaymentReports(deps, parseWith(s.ReportsQuery, req.query))));
  r.get('/payment-reports/summary', billing, async (_req, res) => sendOutcome(res, await reports.paymentReportsSummary(deps)));
  r.post('/payment-reports/:id/confirm', billing, async (req, res) =>
    sendOutcome(res, await reports.confirmPaymentReport(deps, uid(req), parseWith(s.IdParam, req.params).id, parseWith(s.ConfirmReportBody, req.body))),
  );
  r.post('/payment-reports/:id/reject', billing, async (req, res) =>
    sendOutcome(res, await reports.rejectPaymentReport(deps, uid(req), parseWith(s.IdParam, req.params).id, parseWith(s.RejectReportBody, req.body))),
  );

  r.get('/payment-events', billing, async (req, res) => sendOutcome(res, await platform.listPaymentEvents(deps, parseWith(s.EventsQuery, req.query))));
  r.post('/payment-events/:id/reprocess', billing, async (req, res) => sendOutcome(res, await platform.reprocessPaymentEvent(deps, uid(req), parseWith(s.IdParam, req.params).id)));
  return r;
}
