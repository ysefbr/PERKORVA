/**
 * Versioned secrets (plan §12.4, §27.3 `…_V{n}`). A ring holds every configured version of one key;
 * new values are written with `current`, older versions are still accepted on read until they are
 * retired. `current` is the highest version unless `<PREFIX>_CURRENT` names another one, which lets a
 * rotation deploy the new key everywhere first and switch to it in a second step (runbook
 * docs/runbooks/key-rotation.md).
 */
export interface KeyRing {
  keys: ReadonlyMap<number, Buffer>;
  current: number;
}

export const KEY_RING_PREFIXES = ['TOKEN_PEPPER', 'QR_DERIVATION_KEY', 'MFA_ENCRYPTION_KEY', 'APPLE_PASS_AUTH_KEY'] as const;
export type KeyRingName = (typeof KEY_RING_PREFIXES)[number];
export type KeyRings = Partial<Record<KeyRingName, KeyRing>>;

export function readKeyRing(source: Record<string, string | undefined>, prefix: string): { ring: KeyRing | null; issues: string[] } {
  const issues: string[] = [];
  const keys = new Map<number, Buffer>();
  const pattern = new RegExp(`^${prefix}_V([1-9][0-9]?)$`);
  for (const [name, value] of Object.entries(source)) {
    const m = pattern.exec(name);
    if (!m || value === undefined || value === '') continue;
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length < 32) issues.push(`${name}: must be base64 encoding at least 32 bytes`);
    else keys.set(Number(m[1]), bytes.subarray(0, 32));
  }
  const currentRaw = source[`${prefix}_CURRENT`];
  if (!keys.size) {
    if (currentRaw) issues.push(`${prefix}_CURRENT: no ${prefix}_V{n} is set`);
    return { ring: null, issues };
  }
  let current = Math.max(...keys.keys());
  if (currentRaw !== undefined && currentRaw !== '') {
    const v = Number(currentRaw);
    if (!Number.isInteger(v) || !keys.has(v)) issues.push(`${prefix}_CURRENT: ${prefix}_V${currentRaw} is not set`);
    else current = v;
  }
  return { ring: issues.length ? null : { keys, current }, issues };
}
