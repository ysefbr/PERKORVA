/**
 * CLI: create the first platform super admin.
 *   DATABASE_URL_OWNER=… MFA_ENCRYPTION_KEY_V1=… node … src/create-platform-admin.ts <email> "<full name>"
 * The password is read from PLATFORM_ADMIN_PASSWORD (never a CLI argument, to keep it out of shell history).
 * Prints the TOTP enrollment URI and recovery codes ONCE.
 */
import { createDb } from './core/db/pool.js';
import { bootstrapPlatformAdmin } from './platform-admin/bootstrap.js';

const [email, fullName] = process.argv.slice(2);
const ownerUrl = process.env.DATABASE_URL_OWNER;
const key = process.env.MFA_ENCRYPTION_KEY_V1;
const password = process.env.PLATFORM_ADMIN_PASSWORD;
if (!email || !fullName || !ownerUrl || !key || !password) {
  console.error('usage: DATABASE_URL_OWNER, MFA_ENCRYPTION_KEY_V1, PLATFORM_ADMIN_PASSWORD env + <email> "<full name>"');
  process.exit(2);
}
const handle = createDb(ownerUrl, { max: 1, applicationName: 'lp-bootstrap' });
try {
  const r = await bootstrapPlatformAdmin(handle.db, {
    email,
    fullName,
    password,
    role: 'super_admin',
    mfaKey: Buffer.from(key, 'base64').subarray(0, 32),
    mfaKeyVersion: 1,
  });
  console.log(JSON.stringify({ userId: r.userId, otpauthUri: r.otpauthUri, recoveryCodes: r.recoveryCodes }, null, 2));
} finally {
  await handle.close();
}
