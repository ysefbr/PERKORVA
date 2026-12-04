#!/usr/bin/env node
/**
 * Bundle secret scan (plan §26.12 "bundle secret scan", §25 "bundle scan for key material"): fails when
 * a built front-end file contains key material, a server-side variable name or a credential-looking
 * value. Run after `npm run build`. Only VITE_API_URL, VITE_SENTRY_DSN, VITE_TURNSTILE_SITE_KEY,
 * VITE_APP_ENV (and the non-secret VITE_* URLs) may reach a bundle (§27.2).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APPS = ['web', 'card', 'admin', 'site'];
const RULES = [
  { name: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'certificate', re: /-----BEGIN CERTIFICATE-----/ },
  { name: 'server variable name', re: /\b(?:TOKEN_PEPPER|QR_DERIVATION_KEY|MFA_ENCRYPTION_KEY|APPLE_PASS_AUTH_KEY|CSRF_SECRET|WALLET_TICKET_KEY|DATABASE_URL_[A-Z]+|FAKE_GATEWAY_SECRET|PAYMENT_WEBHOOK_SECRET|TURNSTILE_SECRET_KEY|GOOGLE_WALLET_SERVICE_ACCOUNT_B64|APPLE_PASS_KEY_PEM_B64)\b/ },
  { name: 'database URL', re: /postgres(?:ql)?:\/\/[^\s"'`]+:[^\s"'`]+@/ },
  { name: 'card or QR token', re: /\b(?:ct1_|LC1\.)[A-Za-z0-9_-]{43}\b/ },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Google service account', re: /"type"\s*:\s*"service_account"/ },
];

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|mjs|css|html|json|webmanifest|map)$/.test(name)) files.push(p);
  }
};
for (const app of APPS) {
  const dist = join(ROOT, 'apps', app, 'dist');
  try {
    walk(dist);
  } catch {
    console.error(`scan-bundles: ${relative(ROOT, dist)} not found; build first`);
    process.exit(2);
  }
}
const findings = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const r of RULES) {
    const m = r.re.exec(text);
    if (m) findings.push(`${relative(ROOT, f)}: ${r.name} (${m[0].slice(0, 40)}…)`);
  }
}
if (findings.length) {
  console.error(`scan-bundles: ${findings.length} finding(s)\n  ${findings.join('\n  ')}`);
  process.exit(1);
}
console.log(`scan-bundles: ${files.length} files in ${APPS.length} apps, no secrets found`);
