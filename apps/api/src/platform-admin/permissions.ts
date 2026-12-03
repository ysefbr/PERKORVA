import type { RequestHandler } from 'express';
import type { Kysely } from 'kysely';
import { platformPermissionsFor, type PlatformPermission, type PlatformRoleName } from '@lp/contracts';
import type { Database } from '../core/db/schema.js';
import { ProblemError } from '../core/http/problem.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      platformPermissions?: ReadonlySet<PlatformPermission>;
      platformRoles?: readonly PlatformRoleName[];
    }
  }
}

/**
 * Platform permission check (plan §6.3, §6.4 rule 1). Roles are read on every request, so a revoked
 * role takes effect immediately. Must run after requireSession on the platform surface.
 */
export function requirePlatformPermission(db: Kysely<Database>, ...needed: PlatformPermission[]): RequestHandler {
  return check(db, needed, 'all');
}

/** Passes when the user holds at least one of the permissions (e.g. plan reads for A-05 and A-06). */
export function requireAnyPlatformPermission(db: Kysely<Database>, ...anyOf: PlatformPermission[]): RequestHandler {
  return check(db, anyOf, 'any');
}

function check(db: Kysely<Database>, needed: PlatformPermission[], mode: 'all' | 'any'): RequestHandler {
  return async (req, _res, next) => {
    const session = req.session;
    if (!session || session.scope !== 'platform') return next(new ProblemError('UNAUTHENTICATED'));
    if (!req.platformPermissions) {
      const rows = await db
        .selectFrom('platform_role_assignments')
        .select('role')
        .where('user_id', '=', session.userId)
        .where('revoked_at', 'is', null)
        .execute();
      req.platformRoles = rows.map((r) => r.role as PlatformRoleName);
      req.platformPermissions = platformPermissionsFor(req.platformRoles);
    }
    const missing = needed.filter((p) => !req.platformPermissions!.has(p));
    if (mode === 'all' ? missing.length > 0 : missing.length === needed.length) return next(new ProblemError('FORBIDDEN', undefined, { missing }));
    next();
  };
}
