import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { NextFunction, Request, Response } from 'express';
import type { HttpMetrics } from '../observability/http-metrics.js';

export interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const currentRequestId = (): string | undefined => storage.getStore()?.requestId;

const INCOMING_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Assigns a request id (or accepts a well-formed upstream one), echoes it, and logs one line per request. */
export function requestContext(logger: Logger, metrics?: HttpMetrics) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.header('x-request-id');
    const requestId = incoming && INCOMING_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', requestId);
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      // Path only (never the query string): card tokens are sent in headers, not URLs (plan §4.4).
      logger.info({ requestId, method: req.method, path: req.path, status: res.statusCode, durationMs }, 'request');
      // Probes are excluded from the latency and error-rate signals (§27.4).
      if (metrics && req.path !== '/healthz' && req.path !== '/readyz') metrics.record(res.statusCode, durationMs);
    });
    storage.run({ requestId }, () => next());
  };
}
