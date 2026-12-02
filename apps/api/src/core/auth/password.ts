import { readFileSync } from 'node:fs';
import { hash, verify, type Algorithm } from '@node-rs/argon2';

/**
 * Password handling (plan §4.5): Argon2id with OWASP parameters (19 MiB, 2 iterations, p=1),
 * length 10–128, rejection of passwords on the bundled breached/common list.
 */
const ARGON2ID = 2 as Algorithm; // const enum value; isolatedModules forbids reading ambient const enums
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

let breached: Set<string> | null = null;
function breachedList(): Set<string> {
  if (!breached) {
    const text = readFileSync(new URL('./breached-passwords.txt', import.meta.url), 'utf8');
    breached = new Set(
      text
        .split('\n')
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l && !l.startsWith('#')),
    );
  }
  return breached;
}

export type PasswordProblem = 'too_short' | 'too_long' | 'breached';

export function checkPasswordPolicy(password: string, context: { email?: string } = {}): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return 'too_short';
  if (password.length > PASSWORD_MAX) return 'too_long';
  const lower = password.toLowerCase();
  if (breachedList().has(lower)) return 'breached';
  const local = context.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return 'breached';
  return null;
}

export const hashPassword = (password: string): Promise<string> => hash(password, OPTIONS);

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;
/** Spends the same work as a real verification so unknown emails are not distinguishable by timing. */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('timing-equalizer-not-a-real-password');
  await verifyPassword(await dummyHash, password);
}
