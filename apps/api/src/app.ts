import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { errorHandler, notFoundHandler } from './core/http/problem.js';
import { requestContext } from './core/http/request-context.js';

export type Surface = 'tenant' | 'platform';

export interface AppDeps {
  surface: Surface;
  logger: Logger;
  /** Readiness probe; resolves when the database answers. */
  ping: () => Promise<void>;
}

/**
 * Builds the HTTP app for one surface (plan §3.1, §3.3). SURFACE=tenant serves api.DOMAIN;
 * SURFACE=platform serves admin-api.DOMAIN and mounts only /api/v1/platform/* (from P2).
 */
export function buildApp({ surface, logger, ping }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestContext(logger));
  app.use(
    helmet({
      strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', surface });
  });

  app.get('/readyz', async (_req, res) => {
    try {
      await ping();
      res.json({ status: 'ready', surface, db: 'ok' });
    } catch (err) {
      logger.warn({ err }, 'readiness check failed');
      res.status(503).json({ status: 'not_ready', surface, db: 'unavailable' });
    }
  });

  // Domain routers are mounted here from P2 onward (tenant: /api/v1/auth, /api/v1/t/:slug, /api/v1/public;
  // platform: /api/v1/platform). Phase 1 ships only health endpoints.

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
