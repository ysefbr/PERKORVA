import { Router, type Request } from 'express';
import { clientIp, hasRecentReauth, userAgent } from '../../core/auth/middleware.js';
import { csrfMatches } from '../../core/auth/sessions.js';
import { parseWith, ProblemError, sendOutcome } from '../../core/http/problem.js';
import { enforceRateLimit, RULES } from '../../core/rate-limit/rate-limit.js';
import { requirePermission, requireStatus, tenantOf } from '../../core/tenancy/index.js';
import type { AuthDeps } from '../auth/auth.service.js';
import * as invitations from './invitations.service.js';
import * as members from './members.service.js';
import * as roster from './roster.service.js';
import {
  AcceptInvitationBody,
  CreateInvitationBody,
  CreateStaffMemberBody,
  IdParam,
  InspectInvitationBody,
  RosterQuery,
  UpdateMemberBody,
  UpdateStaffMemberBody,
} from './team.schemas.js';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });

/** /api/v1/t/:slug/members (B-15 "App users"). */
export function membersRouter(deps: AuthDeps): Router {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('staff:read'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await members.listMembers(deps.db, tenantOf(req), req.session!.userId));
  });
  r.patch('/:id', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    const body = parseWith(UpdateMemberBody, req.body);
    sendOutcome(res, await members.updateMember(deps.db, tenantOf(req), req.session!.userId, id, body, hasRecentReauth(req), meta(req)));
  });
  r.post('/:id/remove', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await members.removeMember(deps.db, tenantOf(req), req.session!.userId, id, meta(req)));
  });
  return r;
}

/** /api/v1/t/:slug/invitations (staff:manage · operate; managers invite staff only). */
export function invitationsRouter(deps: AuthDeps): Router {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('staff:manage'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await invitations.listInvitations(deps, tenantOf(req), req.session!.userId));
  });
  r.post('/', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    const body = parseWith(CreateInvitationBody, req.body);
    sendOutcome(res, await invitations.createInvitation(deps, tenantOf(req), req.session!.userId, body, hasRecentReauth(req), meta(req)));
  });
  r.post('/:id/revoke', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await invitations.revokeInvitation(deps, tenantOf(req), req.session!.userId, id, meta(req)));
  });
  r.post('/:id/resend', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await invitations.resendInvitation(deps, tenantOf(req), req.session!.userId, id, meta(req)));
  });
  return r;
}

/** /api/v1/t/:slug/staff-members (roster; read: catalog:read, write: staff:manage · operate). */
export function rosterRouter(deps: AuthDeps): Router {
  const r = Router({ mergeParams: true });
  r.get('/', requirePermission('catalog:read'), requireStatus('member'), async (req, res) => {
    sendOutcome(res, await roster.listRoster(deps.db, tenantOf(req), req.session!.userId, parseWith(RosterQuery, req.query).status));
  });
  r.post('/', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    sendOutcome(res, await roster.createStaffMember(deps.db, tenantOf(req), req.session!.userId, parseWith(CreateStaffMemberBody, req.body), meta(req)));
  });
  r.patch('/:id', requirePermission('staff:manage'), requireStatus('operate'), async (req, res) => {
    const { id } = parseWith(IdParam, req.params);
    sendOutcome(res, await roster.updateStaffMember(deps.db, tenantOf(req), req.session!.userId, id, parseWith(UpdateStaffMemberBody, req.body), meta(req)));
  });
  return r;
}

/** /api/v1/invitations — the token is the credential; a session is optional (plan §19.3). */
export function publicInvitationsRouter(deps: AuthDeps): Router {
  const r = Router();
  r.post('/inspect', async (req, res) => {
    await enforceRateLimit(deps.db, RULES.invitationPerIp, clientIp(req) ?? 'unknown');
    const body = parseWith(InspectInvitationBody, req.body);
    sendOutcome(res, await invitations.inspectInvitation(deps, body.token, body.locale));
  });
  r.post('/accept', async (req, res) => {
    await enforceRateLimit(deps.db, RULES.invitationPerIp, clientIp(req) ?? 'unknown');
    // A signed-in invitee is a session write like any other: the CSRF token is required (§4.3).
    if (req.session && !csrfMatches(req.session, req.header('x-csrf-token'))) throw new ProblemError('CSRF_REJECTED');
    const body = parseWith(AcceptInvitationBody, req.body);
    sendOutcome(res, await invitations.acceptInvitation(deps, req.session ? { userId: req.session.userId } : undefined, body, meta(req)));
  });
  return r;
}
