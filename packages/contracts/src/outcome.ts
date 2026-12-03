import type { ErrorCode } from './errors.js';

/**
 * Service outcome convention (plan §3.4). Final business results are returned, not thrown, so a
 * transaction can commit state changes and still produce a non-2xx response ("commit-then-reject").
 * Exceptions are reserved for unexpected failures and roll the transaction back.
 */
/** 400/401/423/429 are needed by authentication, which commits counters/lockouts before rejecting; 503 by optional channels (wallets). */
export type RejectStatus = 400 | 401 | 402 | 403 | 404 | 409 | 410 | 422 | 423 | 429 | 503;

export type Outcome<T> =
  | { kind: 'ok'; status: 200 | 201 | 202 | 204; body: T }
  | { kind: 'rejected'; status: RejectStatus; code: ErrorCode; detail?: Record<string, unknown> };

export const ok = <T>(body: T, status: 200 | 201 | 202 | 204 = 200): Outcome<T> => ({ kind: 'ok', status, body });

export const rejected = <T = never>(
  status: RejectStatus,
  code: ErrorCode,
  detail?: Record<string, unknown>,
): Outcome<T> => (detail === undefined ? { kind: 'rejected', status, code } : { kind: 'rejected', status, code, detail });
