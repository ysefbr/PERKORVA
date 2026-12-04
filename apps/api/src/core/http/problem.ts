import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { ERROR_CODES, type ErrorCode, type Outcome, type ProblemBody } from '@lp/contracts';
import { currentRequestId } from './request-context.js';
import { TransientConflictError } from '../db/retry.js';
import { reportError } from '../observability/error-reporting.js';

const TITLES: Partial<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'Request validation failed',
  ROUTE_NOT_FOUND: 'Route not found',
  PAYLOAD_TOO_LARGE: 'Request body too large',
  INTERNAL_ERROR: 'Internal error',
  TRANSIENT_CONFLICT: 'Temporary conflict, retry with the same Idempotency-Key',
};

/** Thrown for request-level failures detected before a transaction (validation, auth, routing). */
export class ProblemError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly detail?: string,
    public readonly extra: Record<string, unknown> = {},
    public readonly errors?: ProblemBody['errors'],
  ) {
    super(detail ?? code);
    this.name = 'ProblemError';
  }
}

export function problemBody(
  code: ErrorCode,
  detail?: string,
  extra: Record<string, unknown> = {},
  errors?: ProblemBody['errors'],
): ProblemBody {
  const body: ProblemBody = {
    ...extra,
    type: `https://docs.lp.invalid/errors/${code.toLowerCase()}`,
    title: TITLES[code] ?? code,
    status: ERROR_CODES[code],
    code,
  };
  if (detail !== undefined) body.detail = detail;
  const requestId = currentRequestId();
  if (requestId !== undefined) body.requestId = requestId;
  if (errors !== undefined) body.errors = errors;
  return body;
}

export function sendProblem(res: Response, body: ProblemBody): void {
  res.status(body.status).type('application/problem+json').json(body);
}

/** Maps a service Outcome to HTTP (plan §3.4): ok → status + body; rejected → problem+json. */
export function sendOutcome<T>(res: Response, outcome: Outcome<T>): void {
  if (outcome.kind === 'ok') {
    if (outcome.status === 204) res.status(204).end();
    else res.status(outcome.status).json(outcome.body);
    return;
  }
  const retry = outcome.detail?.retryAfterSeconds;
  if (typeof retry === 'number') res.setHeader('Retry-After', String(retry));
  sendProblem(res, problemBody(outcome.code, undefined, outcome.detail ?? {}));
}

/** Parses with a Zod schema; a failure becomes 400 VALIDATION_FAILED via the error handler. */
export function parseWith<T>(schema: { parse: (v: unknown) => T }, value: unknown): T {
  return schema.parse(value ?? {});
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  sendProblem(res, problemBody('ROUTE_NOT_FOUND'));
};

export function zodToProblem(err: ZodError): ProblemBody {
  return problemBody(
    'VALIDATION_FAILED',
    undefined,
    {},
    err.issues.map((i) => ({ path: i.path.join('.'), code: i.code, message: i.message })),
  );
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    if (res.headersSent) return;
    if (err instanceof ProblemError) {
      const retry = err.extra.retryAfterSeconds;
      if (typeof retry === 'number') res.setHeader('Retry-After', String(retry));
      return sendProblem(res, problemBody(err.code, err.detail, err.extra, err.errors));
    }
    if (err instanceof ZodError) return sendProblem(res, zodToProblem(err));
    if (err instanceof TransientConflictError) {
      res.setHeader('Retry-After', '1');
      return sendProblem(res, problemBody('TRANSIENT_CONFLICT'));
    }
    const e = err as { type?: string; status?: number };
    if (e.type === 'entity.parse.failed') return sendProblem(res, problemBody('VALIDATION_FAILED', 'Malformed JSON body'));
    if (e.type === 'entity.too.large') return sendProblem(res, problemBody('PAYLOAD_TOO_LARGE'));
    logger.error({ err, requestId: currentRequestId() }, 'unhandled error');
    reportError(err, { requestId: currentRequestId() });
    return sendProblem(res, problemBody('INTERNAL_ERROR'));
  };
}
