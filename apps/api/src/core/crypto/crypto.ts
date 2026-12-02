import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes, base64url (43 chars, 256 bits) — session ids, single-use tokens (plan §4.2). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const sha256 = (value: string | Buffer): Buffer => createHash('sha256').update(value).digest();

export const hmacSha256 = (key: Buffer, value: string | Buffer): Buffer => createHmac('sha256', key).update(value).digest();

/** Constant-time comparison; false for different lengths. */
export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Hash used to key rate limits and auth events on an email without storing it (plan §9.2). */
export const emailHash = (email: string): Buffer => sha256(`email:${email.trim().toLowerCase()}`);
export const phoneHash = (e164: string): Buffer => sha256(`phone:${e164}`);

/** AES-256-GCM: [12-byte IV | 16-byte tag | ciphertext]. Used for TOTP secrets (plan §4.5). */
export function encryptSecret(plaintext: string, key: Buffer): Buffer {
  if (key.length !== 32) throw new RangeError('AES-256-GCM key must be 32 bytes');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptSecret(blob: Buffer, key: Buffer): string {
  if (key.length !== 32) throw new RangeError('AES-256-GCM key must be 32 bytes');
  const decipher = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
  decipher.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString('utf8');
}
