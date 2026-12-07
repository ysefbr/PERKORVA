import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { rejected } from '@lp/contracts';
import { clientIp, userAgent } from '../../core/auth/middleware.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { enforceRateLimit } from '../../core/rate-limit/rate-limit.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import type { WalletDeps } from './deps.js';
import * as passes from './passes.service.js';

const IdParam = z.object({ id: z.uuid() });

/**
 * GET /public/wallet/apple/download/{ticket} (§4.4, §19.9): Safari navigates here with a 60-second
 * ticket, so no card token ever appears in a URL. `410` when the ticket expired.
 */
export function walletDownloadRouter(deps: WalletDeps): Router {
  const r = Router();
  r.get('/apple/download/:ticket', async (req, res) => {
    await enforceRateLimit(deps.db, { name: 'wallet-download:ip', limit: 30, windowSeconds: 60 }, clientIp(req) ?? 'unknown');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!deps.ticketKey) return sendOutcome(res, rejected(503, 'WALLET_UNAVAILABLE', { provider: 'apple', reason: 'not_configured' }));
    const t = passes.readTicket(deps.ticketKey, String(req.params.ticket));
    if (t === 'expired') return sendOutcome(res, rejected(410, 'WALLET_TICKET_EXPIRED'));
    if (t === 'invalid') return sendOutcome(res, rejected(404, 'CARD_NOT_FOUND'));
    const subject = await passes.subjectOfTicket(deps, t.credentialId);
    if ('kind' in subject) return sendOutcome(res, subject);
    const out = await passes.issuePass(deps, subject, 'apple');
    if (out.kind === 'rejected') return sendOutcome(res, out);
    if (out.body.kind !== 'pkpass') return sendOutcome(res, rejected(503, 'WALLET_UNAVAILABLE'));
    res.setHeader('Content-Type', 'application/vnd.apple.pkpass');
    res.setHeader('Content-Disposition', 'attachment; filename="loyalty.pkpass"');
    res.status(200).send(out.body.bytes);
  });
  return r;
}

const DEVICE = /^[A-Za-z0-9._-]{1,128}$/;
const PUSH_TOKEN = /^[A-Fa-f0-9]{1,256}$/;
const SERIAL = /^[0-9a-f-]{36}$/;
const LogBody = z.object({ logs: z.array(z.string()).max(50) }).loose();

/**
 * Apple PassKit web service (§18.9, §19.10): Apple's fixed contract under `/wallet/apple/v1`. Plain
 * status codes, no problem bodies; device ids and push tokens never reach the logs.
 */
export function passkitRouter(deps: WalletDeps): Router {
  const r = Router();
  r.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const limit = (name: string, n: number) => async (req: Request, _res: Response, next: () => void) => {
    await enforceRateLimit(deps.db, { name, limit: n, windowSeconds: 60 }, clientIp(req) ?? 'unknown');
    next();
  };
  const passTypeOk = (req: Request) => !!deps.applePassTypeId && req.params.passType === deps.applePassTypeId;

  r.post('/v1/devices/:device/registrations/:passType/:serial', limit('passkit-register:ip', 120), async (req, res) => {
    const { device, serial } = req.params as Record<string, string>;
    if (!passTypeOk(req) || !DEVICE.test(device!) || !SERIAL.test(serial!)) return void res.sendStatus(404);
    const pass = await passes.verifyApplePass(deps, serial!, req.header('authorization'));
    if (!pass || pass.status === 'revoked') return void res.sendStatus(401);
    const token = (req.body as { pushToken?: unknown } | undefined)?.pushToken;
    if (typeof token !== 'string' || !PUSH_TOKEN.test(token)) return void res.sendStatus(400);
    res.sendStatus(await passes.registerDevice(deps, pass, device!, token));
  });

  r.get('/v1/devices/:device/registrations/:passType', limit('passkit-serials:ip', 240), async (req, res) => {
    const { device } = req.params as Record<string, string>;
    if (!passTypeOk(req) || !DEVICE.test(device!)) return void res.sendStatus(404);
    const tag = typeof req.query.passesUpdatedSince === 'string' && /^\d{1,20}$/.test(req.query.passesUpdatedSince) ? req.query.passesUpdatedSince : null;
    const out = await passes.serialsForDevice(deps, device!, String(req.params.passType), tag);
    if (!out) return void res.sendStatus(204);
    res.status(200).json(out);
  });

  r.get('/v1/passes/:passType/:serial', limit('passkit-pass:ip', 240), async (req, res) => {
    const { serial } = req.params as Record<string, string>;
    if (!passTypeOk(req) || !SERIAL.test(serial!)) return void res.sendStatus(404);
    const pass = await passes.verifyApplePass(deps, serial!, req.header('authorization'));
    if (!pass) return void res.sendStatus(401);
    const ims = req.header('if-modified-since');
    const since = ims && !Number.isNaN(Date.parse(ims)) ? new Date(ims) : null;
    const out = await passes.latestPass(deps, pass, since);
    if (out === 'not_modified') return void res.sendStatus(304);
    if (out === 'unavailable') return void res.sendStatus(503);
    res.setHeader('Content-Type', 'application/vnd.apple.pkpass');
    res.setHeader('Last-Modified', out.lastModified.toUTCString());
    res.status(200).send(out.bytes);
  });

  r.delete('/v1/devices/:device/registrations/:passType/:serial', limit('passkit-register:ip', 120), async (req, res) => {
    const { device, serial } = req.params as Record<string, string>;
    if (!passTypeOk(req) || !DEVICE.test(device!) || !SERIAL.test(serial!)) return void res.sendStatus(404);
    const pass = await passes.verifyApplePass(deps, serial!, req.header('authorization'));
    if (!pass) return void res.sendStatus(401);
    await passes.unregisterDevice(deps, pass, device!);
    res.sendStatus(200);
  });

  r.post('/v1/log', limit('passkit-log:ip', 30), (req, res) => {
    const body = LogBody.safeParse(req.body);
    if (body.success) {
      for (const line of body.data.logs.slice(0, 20)) deps.logger?.info({ source: 'passkit', message: line.slice(0, 500) }, 'apple wallet log');
    }
    res.sendStatus(200);
  });
  return r;
}

/** /t/{slug}/customers/{id}/wallet (B-07 Wallet tab) and …/wallet/resync (§19.5). */
export function walletStaffRouter(deps: WalletDeps): Router {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('customers:read'), requireStatus('read'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await passes.customerWallet(deps, tenantOf(req), req.session!.userId, id));
  });
  r.post('/resync', requirePermission('wallet:resync'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await passes.resyncCustomer(deps, tenantOf(req), req.session!.userId, id, { ip: clientIp(req), userAgent: userAgent(req) }));
  });
  return r;
}
