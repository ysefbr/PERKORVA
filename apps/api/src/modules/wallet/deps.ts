import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import { rejected, type Outcome } from '@lp/contracts';
import type { TokenKeys } from '../../core/crypto/tokens.js';
import type { Database } from '../../core/db/schema.js';
import type { JobQueue } from '../../core/jobs/boss.js';
import { effectiveEntitlements, hasFeature } from '../../core/tenancy/index.js';
import type { WalletProvider, WalletProviderId } from './providers/wallet-provider.js';

/** Everything the wallet module needs; built once per process from the environment (server, worker). */
export interface WalletDeps {
  db: Kysely<Database>;
  tokens: TokenKeys;
  providers: Partial<Record<WalletProviderId, WalletProvider>>;
  jobs?: JobQueue;
  logger?: Logger;
  /** APPLE_PASS_AUTH_KEY_v: authentication tokens of Apple passes (§18.9). */
  appleAuth?: { keys: ReadonlyMap<number, Buffer>; version: number };
  /** Apple Pass Type ID, checked on every PassKit web-service path. */
  applePassTypeId?: string;
  /** WALLET_TICKET_KEY: 60-second Apple download tickets (§4.4). */
  ticketKey?: Buffer;
  /** Public base URL of this API (download links). */
  publicApiUrl: string;
  /** Health cache lifetime; 0 in tests. */
  healthTtlMs?: number;
}

type Tx = Transaction<Database>;
export const PROVIDERS: readonly WalletProviderId[] = ['apple', 'google'];

export type HealthStatus = 'ok' | 'degraded' | 'certificate_expired' | 'not_configured';

const cache = new Map<WalletProviderId, { at: number; status: HealthStatus }>();

/**
 * Provider health (§18.1, §18.8): configured, certificate valid, and not marked `degraded` by a
 * credential failure in any process (shared table, cached briefly).
 */
export async function providerHealth(deps: WalletDeps, id: WalletProviderId): Promise<HealthStatus> {
  const p = deps.providers[id];
  if (!p) return 'not_configured';
  const a = await p.isAvailable();
  if (!a.ok) return a.reason === 'certificate_expired' ? 'certificate_expired' : 'not_configured';
  const ttl = deps.healthTtlMs ?? 30_000;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < ttl) return hit.status;
  const row = await deps.db.selectFrom('wallet_provider_health').select('status').where('provider', '=', id).executeTakeFirst();
  const status: HealthStatus = row?.status === 'degraded' ? 'degraded' : 'ok';
  cache.set(id, { at: Date.now(), status });
  return status;
}

/** Writes the shared health row (worker: certificate check, credential failures and recoveries). */
export async function setHealth(
  db: Kysely<Database> | Tx,
  id: WalletProviderId,
  status: HealthStatus,
  extra: { detail?: string | null; certificateExpiresAt?: Date | null; issuerStatus?: string | null } = {},
): Promise<void> {
  const values = {
    provider: id,
    status,
    detail: extra.detail?.slice(0, 500) ?? null,
    certificate_expires_at: extra.certificateExpiresAt ?? null,
    issuer_status: extra.issuerStatus ?? null,
    checked_at: new Date(),
  };
  await db
    .insertInto('wallet_provider_health')
    .values(values)
    .onConflict((oc) =>
      oc.column('provider').doUpdateSet({
        status,
        detail: values.detail,
        checked_at: values.checked_at,
        ...(extra.certificateExpiresAt !== undefined ? { certificate_expires_at: values.certificate_expires_at } : {}),
        ...(extra.issuerStatus !== undefined ? { issuer_status: values.issuer_status } : {}),
      }),
    )
    .execute();
  cache.delete(id);
}

export const FLAG_KEY: Record<WalletProviderId, string> = { apple: 'wallet.apple.enabled', google: 'wallet.google.enabled' };
const FEATURE: Record<WalletProviderId, 'apple_wallet' | 'google_wallet'> = { apple: 'apple_wallet', google: 'google_wallet' };

/**
 * May this tenant's customers add a pass now? Platform flag, entitlement and provider health (§18.1;
 * the device-platform check is the card app's). `FEATURE_NOT_IN_PLAN` when the plan lacks it,
 * `WALLET_UNAVAILABLE` otherwise.
 */
export async function walletAccess(deps: WalletDeps, tx: Tx, tenantId: string, id: WalletProviderId, now: Date): Promise<Outcome<null> | null> {
  const flag = await tx.selectFrom('platform_settings').select('value').where('key', '=', FLAG_KEY[id]).executeTakeFirst();
  if (flag?.value !== true) return rejected(503, 'WALLET_UNAVAILABLE', { provider: id, reason: 'disabled' });
  if (!hasFeature(await effectiveEntitlements(tx, tenantId, now), FEATURE[id])) return rejected(402, 'FEATURE_NOT_IN_PLAN', { feature: FEATURE[id] });
  const health = await providerHealth(deps, id);
  if (health !== 'ok') return rejected(503, 'WALLET_UNAVAILABLE', { provider: id, reason: health });
  return null;
}

/** `wallet{apple, google}` of the card response (§19.9). */
export async function walletButtons(deps: WalletDeps | undefined, tx: Tx, tenantId: string, now: Date): Promise<{ apple: boolean; google: boolean }> {
  if (!deps) return { apple: false, google: false };
  const [apple, google] = await Promise.all(PROVIDERS.map((p) => walletAccess(deps, tx, tenantId, p, now)));
  return { apple: apple === null, google: google === null };
}
