import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.js';
import { ProblemError } from '../http/problem.js';
import type { AuthConfig } from './config.js';
import { readCookie } from './cookies.js';
import { csrfMatches, loadSession, type SessionContext } from './sessions.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      session?: SessionContext;
      sessionToken?: string;
    }
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Credentialed CORS for exactly one origin per surface (plan §4.3). Other origins get no CORS headers. */
export function cors(config: AuthConfig): RequestHandler {
  return (req, res, next) => {
    const origin = req.header('origin');
    if (origin === config.allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, Idempotency-Key, X-Request-Id');
        res.setHeader('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

/**
 * Every state-changing request must carry an Origin exactly equal to this surface's origin —
 * required in addition to SameSite because a compromised sibling subdomain is same-site (§4.3).
 */
export function originGuard(config: AuthConfig): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.header('origin') !== config.allowedOrigin) return next(new ProblemError('CSRF_REJECTED', 'Origin not allowed'));
    next();
  };
}

/** Attaches req.session when this surface's cookie holds a live session; never rejects by itself. */
export function authenticate(db: Kysely<Database>, config: AuthConfig): RequestHandler {
  return async (req, _res, next) => {
    const token = readCookie(req.header('cookie'), config.cookieName);
    if (token) {
      const session = await loadSession(db, config, token);
      if (session) {
        req.session = session;
        req.sessionToken = token;
      }
    }
    next();
  };
}

/** Requires a session; unsafe methods additionally require a matching X-CSRF-Token (§4.3). */
export const requireSession: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.session) return next(new ProblemError('UNAUTHENTICATED'));
  if (!SAFE_METHODS.has(req.method) && !csrfMatches(req.session, req.header('x-csrf-token'))) {
    return next(new ProblemError('CSRF_REJECTED', 'Missing or invalid CSRF token'));
  }
  next();
};

/** Sensitive actions need a password (and TOTP on platform) entry within the last 10 minutes (§6.4). */
export function requireRecentReauth(maxAgeSeconds = 600): RequestHandler {
  return (req, _res, next) => {
    if (!hasRecentReauth(req, maxAgeSeconds)) return next(new ProblemError('REAUTH_REQUIRED'));
    next();
  };
}

/** For services that need re-auth only for some changes (e.g. role changes to or from owner). */
export function hasRecentReauth(req: Request, maxAgeSeconds = 600): boolean {
  const at = req.session?.reauthenticatedAt;
  return !!at && Date.now() - new Date(at).getTime() <= maxAgeSeconds * 1000;
}

export const clientIp = (req: Request): string | null => req.ip ?? null;
export const userAgent = (req: Request): string | null => req.header('user-agent')?.slice(0, 512) ?? null;
