import { Router, type Request } from 'express';
import type { Kysely } from 'kysely';
import { clientIp, userAgent } from '../../core/auth/middleware.js';
import type { Database } from '../../core/db/schema.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import { BranchIdParam, CreateBranchBody, UpdateBranchBody } from './branches.schemas.js';
import * as service from './branches.service.js';

/** /api/v1/t/:slug/branches (plan §19.4). Reads: any member; writes: branches:manage. */
export function branchesRouter(db: Kysely<Database>): Router {
  const r = Router({ mergeParams: true });
  const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });

  r.get('/', requireStatus('member'), async (req, res) => {
    sendOutcome(res, await service.listBranches(db, tenantOf(req), req.session!.userId));
  });

  r.post('/', requirePermission('branches:manage'), requireStatus('operate'), async (req, res) => {
    const body = parseWith(CreateBranchBody, req.body);
    sendOutcome(res, await service.createBranch(db, tenantOf(req), req.session!.userId, body, meta(req)));
  });

  r.patch('/:id', requirePermission('branches:manage'), requireStatus('configure'), async (req, res) => {
    const { id } = parseWith(BranchIdParam, req.params);
    const body = parseWith(UpdateBranchBody, req.body);
    sendOutcome(res, await service.updateBranch(db, tenantOf(req), req.session!.userId, id, body, meta(req)));
  });

  return r;
}
