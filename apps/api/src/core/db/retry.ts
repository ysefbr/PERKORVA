/**
 * Transient-failure retry (plan §10.4). Wraps a WHOLE transaction: on deadlock (40P01) or
 * serialization failure (40001) the transaction is re-run up to 3 attempts; on lock timeout (55P03)
 * it is retried once. Nothing from a failed attempt survives (idempotent responses, jobs and audit
 * rows are written inside the same rolled-back transaction), so retrying is safe.
 */
export class TransientConflictError extends Error {
  constructor(public readonly sqlState: string, cause: unknown) {
    super(`transient conflict (${sqlState}) after retries`, { cause });
    this.name = 'TransientConflictError';
  }
}

const RETRYABLE: Record<string, number> = {
  '40P01': 3, // deadlock_detected — also counted as a metric: indicates a lock-hierarchy violation
  '40001': 3, // serialization_failure
  '55P03': 2, // lock_not_available (lock_timeout): one retry
};

export interface RetryOptions {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  onRetry?: (sqlState: string, attempt: number) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function sqlStateOf(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

export async function retryTransient<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const state = sqlStateOf(err);
      const maxAttempts = state ? RETRYABLE[state] : undefined;
      if (state === undefined || maxAttempts === undefined) throw err;
      if (attempt >= maxAttempts) throw new TransientConflictError(state, err);
      opts.onRetry?.(state, attempt);
      await sleep(25 * 2 ** (attempt - 1) + Math.floor(random() * 25));
    }
  }
}
