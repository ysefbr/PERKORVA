import { Router, type Request, type Response } from 'express';
import type { Outcome } from '@lp/contracts';
import { clearedCookie, sessionCookie } from '../../core/auth/cookies.js';
import { clientIp, requireRecentReauth, requireSession, userAgent } from '../../core/auth/middleware.js';
import { parseWith, sendOutcome } from '../../core/http/problem.js';
import { enforceRateLimit, RULES } from '../../core/rate-limit/rate-limit.js';
import * as s from './auth.schemas.js';
import * as service from './auth.service.js';
import type { AuthDeps, LoginSuccess } from './auth.service.js';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });

function sendLogin(deps: AuthDeps, res: Response, outcome: Outcome<LoginSuccess>, includeRoles: boolean): void {
  if (outcome.kind !== 'ok') return sendOutcome(res, outcome);
  const { session, user, platformRoles, memberships } = outcome.body;
  res.setHeader('Set-Cookie', sessionCookie(deps.config.cookieName, session.token, session.maxAgeSeconds));
  res.status(200).json({
    user,
    memberships,
    ...(includeRoles ? { platformRoles } : {}),
    csrfToken: session.csrfToken,
  });
}

/** /api/v1/auth on the tenant surface (plan §19.3). */
export function tenantAuthRouter(deps: AuthDeps): Router {
  const r = Router();

  r.post('/register', async (req, res) => {
    await enforceRateLimit(deps.db, RULES.registerPerIp, clientIp(req) ?? 'unknown');
    sendOutcome(res, await service.register(deps, parseWith(s.RegisterBody, req.body)));
  });

  r.post('/verify-email', async (req, res) => {
    sendOutcome(res, await service.verifyEmail(deps, parseWith(s.TokenBody, req.body).token));
  });

  r.post('/verify-email/resend', async (req, res) => {
    const { email } = parseWith(s.EmailBody, req.body);
    await enforceRateLimit(deps.db, RULES.resendPerIp, clientIp(req) ?? 'unknown');
    await enforceRateLimit(deps.db, RULES.resendPerEmail, email);
    sendOutcome(res, await service.resendVerification(deps, email));
  });

  r.post('/login', async (req, res) => {
    const body = parseWith(s.LoginBody, req.body);
    await enforceRateLimit(deps.db, RULES.loginPerIp, clientIp(req) ?? 'unknown');
    await enforceRateLimit(deps.db, RULES.loginPerEmail, body.email);
    sendLogin(deps, res, await service.login(deps, body, meta(req), req.session?.sessionId), false);
  });

  r.post('/logout', requireSession, async (req, res) => {
    res.setHeader('Set-Cookie', clearedCookie(deps.config.cookieName));
    sendOutcome(res, await service.logout(deps, req.session!, meta(req)));
  });

  r.get('/me', requireSession, async (req, res) => {
    sendOutcome(res, await service.me(deps, req.session!));
  });

  r.post('/reauthenticate', requireSession, async (req, res) => {
    sendOutcome(res, await service.reauthenticate(deps, req.session!, parseWith(s.ReauthBody, req.body)));
  });

  r.post('/password/forgot', async (req, res) => {
    await enforceRateLimit(deps.db, RULES.forgotPerIp, clientIp(req) ?? 'unknown');
    sendOutcome(res, await service.forgotPassword(deps, parseWith(s.EmailBody, req.body).email, meta(req)));
  });

  r.post('/password/reset', async (req, res) => {
    await enforceRateLimit(deps.db, RULES.resetPerIp, clientIp(req) ?? 'unknown');
    sendOutcome(res, await service.resetPassword(deps, parseWith(s.ResetPasswordBody, req.body), meta(req)));
  });

  r.post('/mfa/setup', requireSession, async (req, res) => {
    sendOutcome(res, await service.mfaSetup(deps, req.session!));
  });

  r.post('/mfa/enable', requireSession, requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await service.mfaEnable(deps, req.session!, parseWith(s.MfaEnableBody, req.body), meta(req)));
  });

  r.post('/mfa/disable', requireSession, requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await service.mfaDisable(deps, req.session!, parseWith(s.MfaDisableBody, req.body), meta(req)));
  });

  r.get('/sessions', requireSession, async (req, res) => {
    sendOutcome(res, await service.listSessions(deps, req.session!));
  });

  r.delete('/sessions/:id', requireSession, async (req, res) => {
    const { id } = parseWith(s.SessionIdParam, req.params);
    sendOutcome(res, await service.revokeOwnSession(deps, req.session!, id));
  });

  return r;
}

/** /api/v1/me on the tenant surface. */
export function meRouter(deps: AuthDeps): Router {
  const r = Router();
  r.patch('/', requireSession, async (req, res) => {
    sendOutcome(res, await service.updateProfile(deps, req.session!, parseWith(s.UpdateMeBody, req.body)));
  });
  r.post('/password', requireSession, requireRecentReauth(), async (req, res) => {
    sendOutcome(res, await service.changePassword(deps, req.session!, parseWith(s.ChangePasswordBody, req.body)));
  });
  return r;
}

/** /api/v1/platform/auth on admin-api: password + mandatory TOTP + active platform role (§4.5). */
export function platformAuthRouter(deps: AuthDeps): Router {
  const r = Router();

  r.post('/login', async (req, res) => {
    const body = parseWith(s.PlatformLoginBody, req.body);
    await enforceRateLimit(deps.db, RULES.loginPerIp, clientIp(req) ?? 'unknown');
    await enforceRateLimit(deps.db, RULES.loginPerEmail, `platform:${body.email}`);
    sendLogin(deps, res, await service.login(deps, body, meta(req), req.session?.sessionId), true);
  });

  r.post('/logout', requireSession, async (req, res) => {
    res.setHeader('Set-Cookie', clearedCookie(deps.config.cookieName));
    sendOutcome(res, await service.logout(deps, req.session!, meta(req)));
  });

  r.get('/me', requireSession, async (req, res) => {
    sendOutcome(res, await service.me(deps, req.session!));
  });

  r.post('/reauthenticate', requireSession, async (req, res) => {
    sendOutcome(res, await service.reauthenticate(deps, req.session!, parseWith(s.ReauthBody, req.body)));
  });

  return r;
}
