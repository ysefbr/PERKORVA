import { sql, type Kysely } from 'kysely';
import { sha256 } from '../crypto/crypto.js';
import type { Database } from '../db/schema.js';
import { ProblemError } from '../http/problem.js';

/**
 * Fixed-window rate limiting in PostgreSQL (UNLOGGED table, plan §4.6, §9.2). Keys are hashed so
 * emails and IPs are never stored in clear. One atomic upsert per hit.
 */
export interface RateLimitRule {
  name: string;
  limit: number;
  windowSeconds: number;
}

export const RULES = {
  loginPerEmail: { name: 'login:email', limit: 10, windowSeconds: 900 },
  loginPerIp: { name: 'login:ip', limit: 30, windowSeconds: 900 },
  registerPerIp: { name: 'register:ip', limit: 5, windowSeconds: 3600 },
  forgotPerIp: { name: 'forgot:ip', limit: 5, windowSeconds: 3600 },
  resetPerIp: { name: 'reset:ip', limit: 10, windowSeconds: 3600 },
  resendPerEmail: { name: 'resend:email', limit: 3, windowSeconds: 3600 },
  resendPerIp: { name: 'resend:ip', limit: 10, windowSeconds: 3600 },
  invitationPerIp: { name: 'invitation:ip', limit: 30, windowSeconds: 3600 },
  publicLogoPerIp: { name: 'logo:ip', limit: 120, windowSeconds: 60 },
  /** §19.9: public self sign-up, 5 per hour per IP. */
  joinPerIp: { name: 'join:ip', limit: 5, windowSeconds: 3600 },
  /** P15.4: website contact form, 5 per hour and 20 per day per IP. */
  contactPerIpHour: { name: 'contact:ip:h', limit: 5, windowSeconds: 3600 },
  contactPerIpDay: { name: 'contact:ip:d', limit: 20, windowSeconds: 86_400 },
} as const satisfies Record<string, RateLimitRule>;

export async function hitRateLimit(
  db: Kysely<Database>,
  rule: RateLimitRule,
  subject: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number; count: number }> {
  const key = `${rule.name}:${sha256(subject).toString('base64url')}`;
  const w = rule.windowSeconds;
  const { rows } = await sql<{ count: number; retry_after: number }>`
    insert into rate_limit_counters (bucket_key, window_start, count, expires_at)
    values (${key},
            to_timestamp(floor(extract(epoch from now()) / ${w}::int) * ${w}::int),
            1,
            to_timestamp(floor(extract(epoch from now()) / ${w}::int) * ${w}::int + ${w}::int))
    on conflict (bucket_key, window_start) do update set count = rate_limit_counters.count + 1
    returning count, greatest(1, ceil(extract(epoch from expires_at - now())))::int as retry_after`.execute(db);
  const row = rows[0]!;
  return { allowed: row.count <= rule.limit, retryAfterSeconds: row.retry_after, count: row.count };
}

/** Throws 429 RATE_LIMITED (Retry-After set by the error handler) when the rule is exceeded. */
export async function enforceRateLimit(db: Kysely<Database>, rule: RateLimitRule, subject: string): Promise<void> {
  const r = await hitRateLimit(db, rule, subject);
  if (!r.allowed) throw new ProblemError('RATE_LIMITED', undefined, { retryAfterSeconds: r.retryAfterSeconds });
}
