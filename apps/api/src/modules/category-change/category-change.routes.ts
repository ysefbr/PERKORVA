import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { LOCALES } from '@lp/contracts';
import { clientIp, requireRecentReauth, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requireIdempotencyKey } from '../../core/idempotency/idempotency.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import * as service from './category-change.service.js';

const code = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
const PreviewQuery = z.strictObject({ to: code, locale: z.enum(LOCALES).default('fr') });
const LocaleQuery = z.strictObject({ locale: z.enum(LOCALES).default('fr') });
const ConfirmBody = z.strictObject({
  categoryCode: code,
  previewHash: z.string().regex(/^[0-9a-f]{64}$/),
  reason: z.string().trim().min(1).max(500).optional(),
});

/** Mounted at /api/v1/t/:slug (plan §19.4): owner (`tenant:category`) only. */
export function categoryChangeRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });

  r.get('/category-change/preview', requirePermission('tenant:category'), requireStatus('operate'), async (req, res) => {
    const q = parseWith(PreviewQuery, req.query);
    sendOutcome(res, await service.preview(db, tenantOf(req), req.session!.userId, q.to, q.locale));
  });

  r.get('/category-change/history', requirePermission('tenant:category'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await service.history(db, tenantOf(req), req.session!.userId, parseWith(LocaleQuery, req.query).locale));
  });

  // Order matters for the §26.16 permission test: manager → 403 before owner without re-auth → 401.
  r.post('/category', requirePermission('tenant:category'), requireStatus('operate'), requireRecentReauth(), requireIdempotencyKey, async (req, res) => {
    const body = parseWith(ConfirmBody, req.body);
    const { locale } = parseWith(LocaleQuery, req.query);
    sendOutcome(
      res,
      await service.confirm(db, tenantOf(req), req.session!.userId, req.idempotencyKey!, body, locale, { ip: clientIp(req), userAgent: userAgent(req) }),
    );
  });

  return r;
}
