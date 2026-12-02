import { sql, type Kysely } from 'kysely';
import { checkPasswordPolicy, hashPassword } from '../core/auth/password.js';
import { hashRecoveryCodes, newRecoveryCodes, newTotpSecret, otpauthUri } from '../core/auth/totp.js';
import { encryptSecret } from '../core/crypto/crypto.js';
import type { Database, PlatformRole } from '../core/db/schema.js';
import { uuidv7 } from '../core/ids.js';

/**
 * Creates a platform user with a role and TOTP already enrolled (admin-api requires MFA, so the
 * first super admin cannot enroll through the API). The role assignment has granted_by = NULL,
 * which the schema allows only for this bootstrap path (ADR 0004).
 */
export async function bootstrapPlatformAdmin(
  db: Kysely<Database>,
  input: { email: string; fullName: string; password: string; role: PlatformRole; mfaKey: Buffer; mfaKeyVersion: number },
): Promise<{ userId: string; totpSecret: string; otpauthUri: string; recoveryCodes: string[] }> {
  const email = input.email.trim().toLowerCase();
  const problem = checkPasswordPolicy(input.password, { email });
  if (problem) throw new Error(`password rejected: ${problem}`);
  const totpSecret = newTotpSecret();
  const recoveryCodes = newRecoveryCodes();
  const [passwordHash, recoveryHashes] = await Promise.all([hashPassword(input.password), hashRecoveryCodes(recoveryCodes)]);
  const userId = uuidv7();
  await db.transaction().execute(async (tx) => {
    await tx
      .insertInto('users')
      .values({
        id: userId,
        email,
        full_name: input.fullName,
        password_hash: passwordHash,
        email_verified_at: sql<Date>`now()`,
        mfa_totp_secret_enc: encryptSecret(totpSecret, input.mfaKey),
        mfa_key_version: input.mfaKeyVersion,
        mfa_enabled_at: sql<Date>`now()`,
        mfa_recovery_code_hashes: recoveryHashes,
      })
      .execute();
    await tx
      .insertInto('platform_role_assignments')
      .values({ id: uuidv7(), user_id: userId, role: input.role, granted_by: null })
      .execute();
  });
  return { userId, totpSecret, otpauthUri: otpauthUri(totpSecret, email), recoveryCodes };
}
