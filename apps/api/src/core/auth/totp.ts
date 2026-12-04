import { randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { hashPassword, verifyPassword } from './password.js';

/** TOTP per RFC 6238: SHA-1, 6 digits, 30 s, ±1 step (plan §4.5). */
const ISSUER = process.env.TOTP_ISSUER ?? '{PRODUCT}';

export function newTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

function totp(secretBase32: string, label = 'account'): TOTP {
  return new TOTP({ issuer: ISSUER, label, algorithm: 'SHA1', digits: 6, period: 30, secret: Secret.fromBase32(secretBase32) });
}

export const otpauthUri = (secretBase32: string, email: string): string => totp(secretBase32, email).toString();

export function verifyTotp(secretBase32: string, code: string, timestamp: number = Date.now()): boolean {
  return totpStep(secretBase32, code, timestamp) !== null;
}

/**
 * The 30-second time step the code belongs to (±1 step), or null. Callers store the last accepted
 * step per user and refuse a step that is not newer, so a code cannot be replayed (RFC 6238 §5.2).
 */
export function totpStep(secretBase32: string, code: string, timestamp: number = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = totp(secretBase32).validate({ token: code, window: 1, timestamp });
  return delta === null ? null : Math.floor(timestamp / 30_000) + delta;
}

/** For tests and the bootstrap CLI. */
export const currentTotp = (secretBase32: string, timestamp: number = Date.now()): string =>
  totp(secretBase32).generate({ timestamp });

// ── Recovery codes: 10 single-use codes "xxxxx-xxxxx" (base32), stored as Argon2id hashes ──
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const RECOVERY_CODE = /^[a-z2-9]{5}-[a-z2-9]{5}$/;

export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const b = randomBytes(10);
    const chars = Array.from(b, (x) => RECOVERY_ALPHABET[x % RECOVERY_ALPHABET.length]).join('');
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}

export const hashRecoveryCodes = (codes: string[]): Promise<string[]> => Promise.all(codes.map((c) => hashPassword(c)));

/** Returns the remaining hashes if `code` matched one (that hash is consumed), otherwise null. */
export async function consumeRecoveryCode(hashes: string[], code: string): Promise<string[] | null> {
  const normalized = code.trim().toLowerCase();
  if (!RECOVERY_CODE.test(normalized)) return null;
  for (let i = 0; i < hashes.length; i++) {
    if (await verifyPassword(hashes[i]!, normalized)) return hashes.filter((_, j) => j !== i);
  }
  return null;
}
