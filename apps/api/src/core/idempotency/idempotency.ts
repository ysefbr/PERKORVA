import type { RequestHandler } from 'express';
import { sql, type Transaction } from 'kysely';
import { ok, rejected, type ErrorCode, type Outcome, type RejectStatus } from '@lp/contracts';
import { canonicalHash } from '../crypto/canonical.js';
import type { Database } from '../db/schema.js';
import { ProblemError } from '../http/problem.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      idempotencyKey?: string;
    }
  }
}

const KEY = /^[A-Za-z0-9_-]{16,64}$/;

/** Requires a well-formed `Idempotency-Key` header on IK endpoints (plan §19.1). */
export const requireIdempotencyKey: RequestHandler = (req, _res, next) => {
  const key = req.header('idempotency-key');
  if (!key || !KEY.test(key)) {
    return next(
      new ProblemError('VALIDATION_FAILED', undefined, {}, [
        { path: 'Idempotency-Key', code: 'invalid_format', message: '16–64 characters [A-Za-z0-9_-] required' },
      ]),
    );
  }
  req.idempotencyKey = key;
  next();
};

export interface IdempotencyClaim {
  tenantId: string;
  key: string;
  membershipId: string;
  endpoint: string;
  request: unknown;
  /**
   * Removes one-time secrets (e.g. a card link token) from the STORED response: the database keeps only
   * keyed hashes of tokens (§12.1), so a replay returns the redacted body (ADR 0007).
   */
  redact?: (body: unknown) => unknown;
}

type Stored = { code?: ErrorCode; detail?: Record<string, unknown>; body?: unknown };

/**
 * Idempotency protocol (plan §10.5). Must be the FIRST statement after the tenant context:
 * claim the key; a concurrent original makes this insert wait on the unique index. Both ok and
 * rejected outcomes are stored and replayed; exceptions roll the claim back.
 */
export async function idempotent<T>(tx: Transaction<Database>, claim: IdempotencyClaim, run: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  const requestHash = canonicalHash(claim.request);
  await tx
    .deleteFrom('idempotency_keys')
    .where('tenant_id', '=', claim.tenantId)
    .where('key', '=', claim.key)
    .where('expires_at', '<=', sql<Date>`now()`)
    .execute();
  const inserted = await tx
    .insertInto('idempotency_keys')
    .values({
      tenant_id: claim.tenantId,
      key: claim.key,
      membership_id: claim.membershipId,
      endpoint: claim.endpoint,
      request_hash: requestHash,
    })
    .onConflict((oc) => oc.columns(['tenant_id', 'key']).doNothing())
    .returning('key')
    .executeTakeFirst();

  if (!inserted) {
    const row = await tx
      .selectFrom('idempotency_keys')
      .select(['membership_id', 'endpoint', 'request_hash', 'response_status', 'response_body'])
      .where('tenant_id', '=', claim.tenantId)
      .where('key', '=', claim.key)
      .executeTakeFirstOrThrow();
    if (row.membership_id !== claim.membershipId || row.endpoint !== claim.endpoint || !row.request_hash.equals(requestHash)) {
      return rejected(422, 'IDEMPOTENCY_KEY_REUSED');
    }
    // Unreachable in practice: the original sets the response as its last statement before COMMIT.
    if (row.response_status === null) throw new Error('idempotency key claimed without a response');
    const stored = row.response_body as Stored;
    if (row.response_status < 300) return ok(stored.body as T, row.response_status as 200 | 201 | 202 | 204);
    return rejected(row.response_status as RejectStatus, stored.code ?? 'INTERNAL_ERROR', stored.detail);
  }

  const outcome = await run();
  const [status, body]: [number, Stored] =
    outcome.kind === 'ok'
      ? [outcome.status, { body: claim.redact ? claim.redact(outcome.body) : outcome.body }]
      : [outcome.status, { code: outcome.code, ...(outcome.detail ? { detail: outcome.detail } : {}) }];
  await tx
    .updateTable('idempotency_keys')
    .set({ response_status: status, response_body: JSON.stringify(body) })
    .where('tenant_id', '=', claim.tenantId)
    .where('key', '=', claim.key)
    .execute();
  return outcome;
}
