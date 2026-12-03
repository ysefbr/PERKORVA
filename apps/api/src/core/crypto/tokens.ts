import { randomBytes } from 'node:crypto';
import { hmacSha256 } from './crypto.js';

/**
 * Customer credentials (plan §12): two NON-interchangeable tokens.
 * - Card link: `ct1_` + 32 random bytes; shown once; only its keyed hash is stored.
 * - QR: `LC1.` + HMAC(QR_DERIVATION_KEY_v, "qr:" ‖ credential_id); re-derivable from a key outside the DB.
 * Stored hashes are HMAC(TOKEN_PEPPER_v, kind ‖ ":" ‖ token): domain-separated by kind (§12.1 rule 2).
 */
export type CredentialKind = 'card_link' | 'qr';
/** Kinds of hashed tokens: the customer credentials and Apple pass authentication tokens (§18.9). */
export type HashedTokenKind = CredentialKind | 'apple_auth';

export interface TokenKeys {
  peppers: ReadonlyMap<number, Buffer>;
  pepperVersion: number;
  qrKeys: ReadonlyMap<number, Buffer>;
  qrVersion: number;
}

export const CARD_LINK_FORMAT = /^ct1_[A-Za-z0-9_-]{43}$/;
export const QR_FORMAT = /^LC1\.[A-Za-z0-9_-]{43}$/;

export const newCardLinkToken = (): string => `ct1_${randomBytes(32).toString('base64url')}`;

export function deriveQrToken(keys: TokenKeys, credentialId: string, version = keys.qrVersion): string {
  const key = keys.qrKeys.get(version);
  if (!key) throw new Error(`QR derivation key v${version} is not configured`);
  return `LC1.${hmacSha256(key, `qr:${credentialId}`).toString('base64url')}`;
}

export function hashToken(keys: TokenKeys, kind: HashedTokenKind, token: string, version = keys.pepperVersion): Buffer {
  const pepper = keys.peppers.get(version);
  if (!pepper) throw new Error(`token pepper v${version} is not configured`);
  return hmacSha256(pepper, `${kind}:${token}`);
}

/** Current pepper first, then older ones (lazy migration during pepper rotation, §12.4). */
export function candidateHashes(keys: TokenKeys, kind: HashedTokenKind, token: string): { version: number; hash: Buffer }[] {
  const versions = [keys.pepperVersion, ...[...keys.peppers.keys()].filter((v) => v !== keys.pepperVersion).sort((a, b) => b - a)];
  return versions.map((version) => ({ version, hash: hashToken(keys, kind, token, version) }));
}

export const tokenHint = (token: string): string => token.slice(-4);

export function tokenKeysFromEnv(env: { TOKEN_PEPPER_V1: string; QR_DERIVATION_KEY_V1: string }): TokenKeys {
  const b = (s: string) => Buffer.from(s, 'base64').subarray(0, 32);
  return { peppers: new Map([[1, b(env.TOKEN_PEPPER_V1)]]), pepperVersion: 1, qrKeys: new Map([[1, b(env.QR_DERIVATION_KEY_V1)]]), qrVersion: 1 };
}
