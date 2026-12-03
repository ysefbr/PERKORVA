import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { LOCALES, ok, rejected } from '@lp/contracts';
import { clientIp } from '../../core/auth/middleware.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { enforceRateLimit, RULES } from '../../core/rate-limit/rate-limit.js';
import { phoneE164 } from '../../core/validation/fields.js';
import { Consent } from '../customers/customers.schemas.js';
import * as join from './join.service.js';
import { isOutcome } from '../../core/tenancy/index.js';
import type { CustomerDeps } from '../customers/index.js';
import * as card from './card.service.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { issuePass, issueTicket, walletAccess, type WalletDeps } from '../wallet/index.js';

const ConsentBody = z
  .strictObject({ granted: z.boolean(), channels: z.array(z.enum(['email', 'sms', 'whatsapp'])).max(3).default([]) })
  .refine((c) => c.granted || c.channels.length === 0, { message: 'channels require consent', path: ['channels'] });

const CARD_RULE = { name: 'card:ip', limit: 120, windowSeconds: 60 };
const PageQuery = z.object({ cursor: z.string().max(200).optional().catch(undefined), locale: z.enum(LOCALES).catch('fr') }).loose();

/**
 * CORS for the customer card app (plan §4.4, §20): exactly the card origin, NO credentials — the card
 * authenticates with `Authorization: Card <token>`, never cookies. Nothing here is cacheable.
 */
function cardCors(cardOrigin: string): RequestHandler {
  return (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.header('origin') === cardOrigin) {
      res.setHeader('Access-Control-Allow-Origin', cardOrigin);
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

/** /api/v1/public/card — mounted OUTSIDE the session chain (no cookies, no CSRF). */
export function publicCardRouter(deps: CustomerDeps, wallet?: WalletDeps): Router {
  const r = Router();
  r.use(cardCors(new URL(deps.cardAppUrl).origin));
  r.use(async (req, _res, next) => {
    await enforceRateLimit(deps.db, CARD_RULE, clientIp(req) ?? 'unknown');
    next();
  });

  r.get('/', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    const locale = z.object({ locale: z.enum(LOCALES).catch('fr') }).loose().parse(req.query).locale;
    sendOutcome(res, await card.getCard(deps, subject, locale, wallet));
  });

  // C-06 (§4.4, §18.5): Apple gets a 60-second download ticket (Safari must navigate to the file);
  // Google gets the save link. Both re-check the flag, the plan and provider health.
  r.post('/wallet/apple/ticket', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    if (!wallet?.ticketKey) return sendOutcome(res, rejected(503, 'WALLET_UNAVAILABLE', { provider: 'apple', reason: 'not_configured' }));
    const denied = await withTenantTx(deps.db, { tenantId: subject.tenantId, userId: null, actorType: 'customer' }, (tx, now) => walletAccess(wallet, tx, subject.tenantId, 'apple', now));
    if (denied) return sendOutcome(res, denied);
    const ticket = issueTicket(wallet.ticketKey, subject.credentialId);
    sendOutcome(res, ok({ downloadUrl: `${wallet.publicApiUrl}/api/v1/public/wallet/apple/download/${ticket}` }));
  });

  r.post('/wallet/google', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    if (!wallet) return sendOutcome(res, rejected(503, 'WALLET_UNAVAILABLE', { provider: 'google', reason: 'not_configured' }));
    const out = await issuePass(wallet, subject, 'google');
    if (out.kind === 'rejected') return sendOutcome(res, out);
    sendOutcome(res, out.body.kind === 'save_url' ? ok({ saveUrl: out.body.url }) : rejected(503, 'WALLET_UNAVAILABLE'));
  });

  r.get('/visits', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    sendOutcome(res, await card.cardVisits(deps, subject, PageQuery.parse(req.query).cursor));
  });

  r.get('/rewards', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    const q = PageQuery.parse(req.query);
    sendOutcome(res, await card.cardRewards(deps, subject, q.cursor, q.locale));
  });

  r.put('/consent', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    const body = parseWith(ConsentBody, req.body);
    sendOutcome(res, await card.setConsent(deps, subject, body.granted, body.channels, clientIp(req)));
  });

  return r;
}

const JoinBody = z.strictObject({
  firstName: z.string().trim().min(1).max(60),
  phone: phoneE164(),
  consent: Consent,
  turnstileToken: z.string().min(1).max(2048),
  locale: z.enum(LOCALES).default('fr'),
});

/** /api/v1/public/join/:slug — public self sign-up (C-08), card-origin CORS, no cookies. */
export function publicJoinRouter(deps: CustomerDeps): Router {
  const r = Router();
  r.use(cardCors(new URL(deps.cardAppUrl).origin));
  r.get('/:slug', async (req, res) => {
    await enforceRateLimit(deps.db, CARD_RULE, clientIp(req) ?? 'unknown');
    sendOutcome(res, await join.joinInfo(deps, String(req.params.slug), PageQuery.parse(req.query).locale));
  });
  r.post('/:slug', async (req, res) => {
    await enforceRateLimit(deps.db, RULES.joinPerIp, clientIp(req) ?? 'unknown');
    sendOutcome(res, await join.join(deps, String(req.params.slug), parseWith(JoinBody, req.body), clientIp(req)));
  });
  return r;
}
