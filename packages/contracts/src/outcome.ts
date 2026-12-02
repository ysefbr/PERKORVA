import type { ErrorCode } from './errors.js';

/**
 * Service outcome convention (plan §3.4). Final business results are returned, not thrown, so a
 * transaction can commit state changes and still produce a non-2xx response ("commit-then-reject").
 * Exceptions are reserved for unexpected failures and roll the transaction back.
 */
export type Outcome<T> =
  | { kind: 'ok'; status: 200 | 201 | 202 | 204; body: T }
  | { kind: 'rejected'; status: 402 | 403 | 404 | 409 | 410 | 422; code: ErrorCode; detail?: Record<string, unknown> };

export const ok = <T>(body: T, status: 200 | 201 | 202 | 204 = 200): Outcome<T> => ({ kind: 'ok', status, body });

export const rejected = <T = never>(
  status: 402 | 403 | 404 | 409 | 410 | 422,
  code: ErrorCode,
  detail?: Record<string, unknown>,
): Outcome<T> => (detail === undefined ? { kind: 'rejected', status, code } : { kind: 'rejected', status, code, detail });
