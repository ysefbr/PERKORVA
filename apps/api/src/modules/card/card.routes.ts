import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { LOCALES } from '@lp/contracts';
import { clientIp } from '../../core/auth/middleware.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { enforceRateLimit } from '../../core/rate-limit/rate-limit.js';
import { isOutcome } from '../../core/tenancy/index.js';
import type { CustomerDeps } from '../customers/index.js';
import * as card from './card.service.js';

const ConsentBody = z
  .strictObject({ granted: z.boolean(), channels: z.array(z.enum(['email', 'sms', 'whatsapp'])).max(3).default([]) })
  .refine((c) => c.granted || c.channels.length === 0, { message: 'channels require consent', path: ['channels'] });

const CARD_RULE = { name: 'card:ip', limit: 120, windowSeconds: 60 };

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
        res.setHeader('Access-Control-Allow-Methods', 'GET, PUT');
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
export function publicCardRouter(deps: CustomerDeps): Router {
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
    sendOutcome(res, await card.getCard(deps, subject, locale));
  });

  r.put('/consent', async (req, res) => {
    const subject = await card.authenticateCard(deps, req.header('authorization'));
    if (isOutcome(subject)) return sendOutcome(res, subject);
    const body = parseWith(ConsentBody, req.body);
    sendOutcome(res, await card.setConsent(deps, subject, body.granted, body.channels, clientIp(req)));
  });

  return r;
}
