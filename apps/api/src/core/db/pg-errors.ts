/** PostgreSQL error helpers. Unique violations are mapped to domain codes OUTSIDE the failed transaction. */
interface PgError {
  code?: unknown;
  constraint?: unknown;
}

/** Returns the violated unique constraint name, or undefined when `err` is not a unique violation (23505). */
export function uniqueViolation(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as PgError;
  if (e.code !== '23505') return undefined;
  return typeof e.constraint === 'string' ? e.constraint : '';
}
