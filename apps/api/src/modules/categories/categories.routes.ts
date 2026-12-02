import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { LOCALES } from '@lp/contracts';
import { requireSession } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import * as service from './categories.service.js';

const Query = z.strictObject({ locale: z.enum(LOCALES).default('fr') });
const CodeParam = z.strictObject({ code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/) });

/** /api/v1/categories (plan §19.4). */
export function categoriesRouter(db: Kysely<Database>): Router {
  const r = Router();

  // Public and cacheable for an hour.
  r.get('/', async (req, res) => {
    const { locale } = parseWith(Query, req.query);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Vary', 'Origin');
    res.json(await service.listCategories(db, locale));
  });

  r.get('/:code/templates', requireSession, async (req, res) => {
    const { locale } = parseWith(Query, req.query);
    const { code } = parseWith(CodeParam, req.params);
    sendOutcome(res, await service.categoryTemplates(db, code, locale));
  });

  return r;
}
