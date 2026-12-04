import { Router, type RequestHandler } from 'express';
import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import { z } from 'zod';
import { LOCALES, ok, rejected, type Outcome } from '@lp/contracts';
import { clientIp } from '../../core/auth/middleware.js';
import type { CaptchaVerifier } from '../../core/captcha/turnstile.js';
import type { Database } from '../../core/db/schema.js';
import type { EmailSender } from '../../core/email/email.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { enforceRateLimit, RULES } from '../../core/rate-limit/rate-limit.js';
import { phoneE164 } from '../../core/validation/fields.js';

/**
 * POST /api/v1/public/contact — the public website's contact form (plan §P15.4). Turnstile, 5/h and
 * 20/day per IP, one email to the sales inbox with Reply-To set to the visitor. Nothing is stored
 * (no table, no job); the only record is the email itself. Non-credentialed CORS for the site origin
 * on this route only.
 */
export interface ContactDeps {
  db: Kysely<Database>;
  email: EmailSender;
  captcha: CaptchaVerifier;
  /** Sales inbox (CONTACT_INBOX); without it the form answers 503 and the site shows the direct contacts. */
  inbox: string | null;
  /** Website origin (SITE_ORIGIN), the only origin allowed by CORS here. */
  siteOrigin: string | null;
  logger?: Logger;
}

export const ContactBody = z.strictObject({
  name: z.string().trim().min(1).max(120),
  businessName: z.string().trim().min(1).max(120),
  categoryCode: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
  phone: phoneE164().optional(),
  email: z.email().max(254),
  message: z.string().trim().min(1).max(2000),
  locale: z.enum(LOCALES),
  turnstileToken: z.string().min(1).max(2048),
});
export type ContactBody = z.infer<typeof ContactBody>;

function siteCors(origin: string | null): RequestHandler {
  return (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (origin && req.header('origin') === origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

export async function sendContact(deps: ContactDeps, body: ContactBody, ip: string | null): Promise<Outcome<{ status: 'accepted' }>> {
  if (!(await deps.captcha.verify(body.turnstileToken, ip))) {
    return rejected(400, 'VALIDATION_FAILED', { errors: [{ path: 'turnstileToken', code: 'captcha_failed', message: 'verification failed' }] });
  }
  if (!deps.inbox) return rejected(503, 'CONTACT_UNAVAILABLE');
  try {
    await deps.email.send({
      to: deps.inbox,
      replyTo: body.email,
      template: 'contact_request',
      locale: 'fr',
      link: '',
      params: {
        name: body.name,
        businessName: body.businessName,
        category: body.categoryCode ?? '—',
        phone: body.phone ?? '—',
        email: body.email,
        locale: body.locale,
        message: body.message,
      },
    });
  } catch (err) {
    deps.logger?.error({ err }, 'contact email failed');
    return rejected(503, 'CONTACT_UNAVAILABLE');
  }
  return ok({ status: 'accepted' as const }, 202);
}

export function publicContactRouter(deps: ContactDeps): Router {
  const r = Router();
  r.use(siteCors(deps.siteOrigin));
  r.post('/', async (req, res) => {
    const ip = clientIp(req) ?? 'unknown';
    await enforceRateLimit(deps.db, RULES.contactPerIpHour, ip);
    await enforceRateLimit(deps.db, RULES.contactPerIpDay, ip);
    sendOutcome(res, await sendContact(deps, parseWith(ContactBody, req.body), clientIp(req)));
  });
  return r;
}
