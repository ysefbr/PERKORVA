import { sql, type Transaction } from 'kysely';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { hashToken } from '../../core/crypto/tokens.js';
import { uuidv7 } from '../../core/ids.js';
import { appleAuthToken } from './providers/apple/apple-provider.js';
import type { QueueName } from '../../core/jobs/boss.js';
import { buildCustomerContents, buildTenantPart, contentHash, type PassContent, type TenantPart } from './pass-content.js';
import { PROVIDERS, providerHealth, setHealth, type WalletDeps } from './deps.js';
import type { SyncResult, WalletPassRow, WalletProviderId } from './providers/wallet-provider.js';

/**
 * Update event processing (plan §18.5–§18.8, §18.12). Jobs carry ids only; every execution sends the
 * CURRENT content, so duplicates and late jobs are harmless. Provider calls run outside any database
 * transaction, under a 60-second per-pass lease.
 */
type Tx = Transaction<Database>;
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

export const BATCH = 500; // passes per transaction (§18.8)
export const RATE_PER_SECOND = 50; // syncs per second per provider for tenant-wide changes

/** Thrown so pg-boss retries the job with backoff (§18.6). */
export class WalletRetryError extends Error {}

const syncQueue = (p: WalletProviderId): QueueName => (p === 'apple' ? 'wallet.apple.sync' : 'wallet.google.sync');

async function enqueue(deps: WalletDeps, tx: Tx, name: QueueName, data: Record<string, unknown>, singletonKey: string, startAfter?: number) {
  await deps.jobs?.enqueue(tx, name, { queue: name, ...data }, { singletonKey, ...(startAfter ? { startAfter } : {}) });
}

async function log(
  tx: Tx,
  e: {
    tenantId: string;
    passId?: string;
    objectId?: string;
    provider: WalletProviderId;
    operation: 'create' | 'push' | 'patch' | 'insert' | 'class_sync' | 'invalidate';
    trigger: string;
    version: number | string;
    outcome: 'success' | 'skipped_stale' | 'retry' | 'failed' | 'dead_letter';
    httpStatus?: number | undefined;
    error?: string | null | undefined;
    durationMs?: number | undefined;
  },
) {
  await tx
    .insertInto('wallet_update_logs')
    .values({
      id: uuidv7(),
      tenant_id: e.tenantId,
      pass_id: e.passId ?? null,
      provider_object_id: e.objectId ?? null,
      provider: e.provider,
      operation: e.operation,
      trigger: e.trigger,
      content_version: e.version,
      outcome: e.outcome,
      http_status: e.httpStatus ?? null,
      error: e.error ? e.error.slice(0, 500) : null,
      duration_ms: e.durationMs ?? null,
    })
    .execute();
}

/** Bumps the content version of every pass whose hash changed and queues its sync (same transaction). */
async function bumpChanged(
  deps: WalletDeps,
  tx: Tx,
  tenantId: string,
  passes: Pick<WalletPassRow, 'id' | 'provider' | 'customer_id' | 'content_hash'>[],
  contents: Map<string, PassContent>,
  spread?: Record<WalletProviderId, number>,
  rate = RATE_PER_SECOND,
): Promise<number> {
  let changed = 0;
  for (const p of passes) {
    const c = contents.get(p.customer_id);
    if (!c) continue;
    const hash = contentHash(c);
    if (p.content_hash && hash.equals(p.content_hash)) continue;
    await tx
      .updateTable('wallet_passes')
      .set({ content_version: sql`content_version + 1`, content_hash: hash, last_updated_at: sql`clock_timestamp()` })
      .where('tenant_id', '=', tenantId)
      .where('id', '=', p.id)
      .execute();
    const delay = spread ? Math.floor(spread[p.provider]++ / rate) : 0;
    await enqueue(deps, tx, syncQueue(p.provider), { tenantId, passId: p.id }, p.id, delay);
    changed++;
  }
  return changed;
}

/** `wallet.customer_changed` (§18.7): hash unchanged → nothing queued. */
export async function customerChanged(deps: WalletDeps, data: { tenantId: string; customerId: string }): Promise<{ changed: number }> {
  return withTenantTx(deps.db, sys(data.tenantId), async (tx, now) => {
    const passes = await tx
      .selectFrom('wallet_passes')
      .select(['id', 'provider', 'customer_id', 'content_hash'])
      .where('tenant_id', '=', data.tenantId)
      .where('customer_id', '=', data.customerId)
      .where('status', '=', 'active')
      .orderBy('id')
      .forNoKeyUpdate()
      .execute(); // L6
    if (!passes.length) return { changed: 0 };
    const part = await buildTenantPart(tx, data.tenantId, now);
    const contents = await buildCustomerContents(tx, deps.tokens, part, [data.customerId]);
    return { changed: await bumpChanged(deps, tx, data.tenantId, passes, contents) };
  });
}

/**
 * `wallet.tenant_changed` (§18.5, §18.8): Google class sync, then every active pass in batches of 500
 * with syncs spread at 50 per second per provider. An archived tenant's passes are revoked instead.
 */
export async function tenantChanged(deps: WalletDeps, data: { tenantId: string }, opts: { batch?: number; ratePerSecond?: number } = {}): Promise<{ changed: number; revoked: number; batches: number }> {
  const batch = opts.batch ?? BATCH;
  const rate = opts.ratePerSecond ?? RATE_PER_SECOND;
  const status = await withTenantTx(deps.db, sys(data.tenantId), async (tx) => (await tx.selectFrom('tenants').select('status').where('id', '=', data.tenantId).executeTakeFirstOrThrow()).status);
  if (status === 'archived') return { changed: 0, revoked: await revokeTenantPasses(deps, data.tenantId, batch, rate), batches: 0 };

  const spread: Record<WalletProviderId, number> = { apple: 0, google: 0 };
  let changed = 0;
  let after: string | null = null;
  let classQueued = false;
  let batches = 0;
  for (;;) {
    const r: { n: number; last: string | null } = await withTenantTx(deps.db, sys(data.tenantId), async (tx, now) => {
      if (!classQueued && deps.providers.google) {
        const g = await tx.selectFrom('wallet_passes').select('id').where('tenant_id', '=', data.tenantId).where('provider', '=', 'google').limit(1).executeTakeFirst();
        if (g) await enqueue(deps, tx, 'wallet.google.class_sync', { tenantId: data.tenantId }, data.tenantId);
        classQueued = true;
      }
      let q = tx
        .selectFrom('wallet_passes')
        .select(['id', 'provider', 'customer_id', 'content_hash'])
        .where('tenant_id', '=', data.tenantId)
        .where('status', '=', 'active')
        .orderBy('id')
        .limit(batch)
        .forNoKeyUpdate();
      if (after) q = q.where('id', '>', after);
      const passes = await q.execute();
      if (!passes.length) return { n: 0, last: null };
      const part = await buildTenantPart(tx, data.tenantId, now);
      const contents = await buildCustomerContents(tx, deps.tokens, part, [...new Set(passes.map((p) => p.customer_id))]);
      changed += await bumpChanged(deps, tx, data.tenantId, passes, contents, spread, rate);
      return { n: passes.length, last: passes[passes.length - 1]!.id };
    });
    if (r.n) batches++;
    if (r.n < batch || !r.last) break;
    after = r.last;
  }
  return { changed, revoked: 0, batches };
}

/** §18.5 tenant archived: revoke in batches and queue invalidations (voided / INACTIVE). */
async function revokeTenantPasses(deps: WalletDeps, tenantId: string, batch: number, rate: number): Promise<number> {
  let total = 0;
  for (;;) {
    const n = await withTenantTx(deps.db, sys(tenantId), async (tx, now) => {
      const ids = await tx.selectFrom('wallet_passes').select('id').where('tenant_id', '=', tenantId).where('status', '=', 'active').orderBy('id').limit(batch).forNoKeyUpdate().execute();
      if (!ids.length) return 0;
      await tx
        .updateTable('wallet_passes')
        .set({ status: 'revoked', revoked_at: now, revoked_reason: 'tenant_archived', content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` })
        .where('tenant_id', '=', tenantId)
        .where(
          'id',
          'in',
          ids.map((r) => r.id),
        )
        .execute();
      for (const [i, r] of ids.entries()) await enqueue(deps, tx, 'wallet.invalidate', { tenantId, passId: r.id }, r.id, Math.floor((total + i) / rate));
      return ids.length;
    });
    total += n;
    if (n < batch) return total;
  }
}

export type PassJobOutcome = 'success' | 'skipped_stale' | 'paused' | 'requeued' | 'dead_letter' | 'no_pass' | 'not_configured';

/**
 * `wallet.{provider}.sync` and `wallet.invalidate` (§18.7). A revoked pass is always invalidated.
 * `final` is true on the last pg-boss attempt: a retry outcome is then logged as `dead_letter`
 * before pg-boss moves the job to `wallet.dead_letter`.
 */
export async function runPassJob(deps: WalletDeps, data: { tenantId: string; passId: string }, meta: { trigger: string; final?: boolean }): Promise<PassJobOutcome> {
  const { tenantId, passId } = data;
  // 1. lease (own short transaction)
  const leased = await withTenantTx(deps.db, sys(tenantId), (tx) =>
    tx
      .updateTable('wallet_passes')
      .set({ sync_lease_until: sql`now() + interval '60 seconds'` })
      .where('tenant_id', '=', tenantId)
      .where('id', '=', passId)
      .where((eb) => eb.or([eb('sync_lease_until', 'is', null), eb('sync_lease_until', '<', sql<Date>`now()`)]))
      .returningAll()
      .executeTakeFirst(),
  );
  if (!leased) {
    const exists = await withTenantTx(deps.db, sys(tenantId), (tx) => tx.selectFrom('wallet_passes').select(['id', 'provider', 'status']).where('tenant_id', '=', tenantId).where('id', '=', passId).executeTakeFirst());
    if (!exists) return 'no_pass';
    // Another worker holds the lease: try again in 10 s.
    await withTenantTx(deps.db, sys(tenantId), (tx) => enqueue(deps, tx, exists.status === 'revoked' ? 'wallet.invalidate' : syncQueue(exists.provider), { tenantId, passId }, passId, 10));
    return 'requeued';
  }
  const op: 'sync' | 'invalidate' = leased.status === 'revoked' ? 'invalidate' : 'sync';
  const operation = op === 'invalidate' ? 'invalidate' : leased.provider === 'apple' ? 'push' : 'patch';
  const v = Number(leased.content_version);
  const release = (tx: Tx) => tx.updateTable('wallet_passes').set({ sync_lease_until: null }).where('tenant_id', '=', tenantId).where('id', '=', passId).execute();

  if (Number(leased.delivered_version) >= v) {
    await withTenantTx(deps.db, sys(tenantId), async (tx) => {
      await release(tx);
      await log(tx, { tenantId, passId, provider: leased.provider, operation, trigger: meta.trigger, version: v, outcome: 'skipped_stale' });
    });
    return 'skipped_stale';
  }
  const provider = deps.providers[leased.provider];
  const health = provider ? await providerHealth(deps, leased.provider) : 'not_configured';
  // §18.8: with an expired certificate or a missing configuration, syncs pause (not dead-lettered);
  // reconciliation re-queues undelivered passes once the provider is back.
  if (!provider || health === 'certificate_expired' || health === 'not_configured') {
    await withTenantTx(deps.db, sys(tenantId), async (tx) => {
      await release(tx);
      await log(tx, { tenantId, passId, provider: leased.provider, operation, trigger: meta.trigger, version: v, outcome: 'retry', error: `provider ${health}` });
    });
    return provider ? 'paused' : 'not_configured';
  }

  // 2. content (read-only transaction) and, for Apple, the registered devices
  const { content, devices } = await withTenantTx(deps.db, sys(tenantId), async (tx, now) => {
    const part = await buildTenantPart(tx, tenantId, now);
    const c = (await buildCustomerContents(tx, deps.tokens, part, [leased.customer_id], op === 'invalidate' ? new Set([leased.customer_id]) : undefined)).get(leased.customer_id)!;
    const d =
      leased.provider === 'apple'
        ? await tx
            .selectFrom('wallet_registrations as r')
            .innerJoin('wallet_devices as d', 'd.id', 'r.device_id')
            .select(['d.id', sql<string>`coalesce(r.push_token, d.push_token)`.as('push_token')])
            .where('r.tenant_id', '=', tenantId)
            .where('r.pass_id', '=', passId)
            .orderBy('d.id')
            .execute()
        : [];
    return { content: c, devices: d.map((x) => ({ id: x.id, pushToken: x.push_token })) };
  });

  // 3. provider call, outside any transaction
  const started = Date.now();
  let result: SyncResult;
  try {
    result = op === 'invalidate' ? await provider.invalidate({ tenantId, devices }, leased, content) : await provider.syncPass({ tenantId, devices }, leased, content);
  } catch (err) {
    result = { outcome: 'retry', error: (err as Error).message };
  }
  const durationMs = Date.now() - started;

  // 4. finish (own short transaction)
  const finalOutcome = await withTenantTx(deps.db, sys(tenantId), async (tx): Promise<PassJobOutcome | 'retry'> => {
    if (result.removeDevices?.length) {
      await tx.deleteFrom('wallet_registrations').where('tenant_id', '=', tenantId).where('pass_id', '=', passId).where('device_id', 'in', result.removeDevices).execute();
    }
    if (result.outcome === 'success') {
      const after = await tx
        .updateTable('wallet_passes')
        .set({ delivered_version: sql`greatest(delivered_version, ${v})`, consecutive_failures: 0, last_error: null, sync_lease_until: null })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', passId)
        .returning(['content_version', 'status'])
        .executeTakeFirstOrThrow();
      if (Number(after.content_version) > v) {
        await enqueue(deps, tx, after.status === 'revoked' ? 'wallet.invalidate' : syncQueue(leased.provider), { tenantId, passId }, passId);
      }
      await log(tx, { tenantId, passId, provider: leased.provider, operation, trigger: meta.trigger, version: v, outcome: 'success', httpStatus: result.httpStatus, durationMs });
      return 'success';
    }
    await tx
      .updateTable('wallet_passes')
      .set({ consecutive_failures: sql`consecutive_failures + 1`, last_error: result.error.slice(0, 500), sync_lease_until: null })
      .where('tenant_id', '=', tenantId)
      .where('id', '=', passId)
      .execute();
    const deadLetter = result.outcome === 'permanent_failure' || meta.final === true;
    if (result.outcome === 'permanent_failure') {
      await deps.jobs?.enqueue(tx, 'wallet.dead_letter', { queue: op === 'invalidate' ? 'wallet.invalidate' : syncQueue(leased.provider), tenantId, passId, error: result.error.slice(0, 300) });
    }
    await log(tx, { tenantId, passId, provider: leased.provider, operation, trigger: meta.trigger, version: v, outcome: deadLetter ? 'dead_letter' : 'retry', httpStatus: result.httpStatus, error: result.error, durationMs });
    return deadLetter && result.outcome === 'permanent_failure' ? 'dead_letter' : 'retry';
  });
  // Device rows are global: delete those left without any registration (§18.11).
  for (const id of result.removeDevices ?? []) await sql`select delete_wallet_device_if_orphaned(${id}::uuid)`.execute(deps.db);
  await noteHealth(deps, leased.provider, result);

  if (finalOutcome === 'retry') {
    if (result.outcome === 'permanent_failure') return 'dead_letter';
    deps.logger?.warn({ tenantId, passId, provider: leased.provider, error: (result as { error: string }).error }, 'wallet sync failed; retrying');
    throw new WalletRetryError((result as { error: string }).error);
  }
  if (finalOutcome === 'dead_letter') deps.logger?.error({ tenantId, passId, provider: leased.provider, error: (result as { error: string }).error }, 'wallet sync dead-lettered');
  return finalOutcome;
}

/** Credential failures mark the provider `degraded` (buttons hidden, §18.8); a later success clears it. */
async function noteHealth(deps: WalletDeps, provider: WalletProviderId, result: SyncResult): Promise<void> {
  if (result.outcome !== 'success' && result.credentials) {
    await setHealth(deps.db, provider, 'degraded', { detail: result.error });
    deps.logger?.error({ provider, error: result.error }, 'wallet provider degraded');
    return;
  }
  if (result.outcome === 'success') {
    const row = await deps.db.selectFrom('wallet_provider_health').select('status').where('provider', '=', provider).executeTakeFirst();
    if (row?.status === 'degraded') await setHealth(deps.db, provider, 'ok', { detail: 'recovered' });
  }
}

/** Tenant-level part as provider content (Google class resources use the tenant fields only). */
function classContent(part: TenantPart): PassContent {
  return {
    schemaVersion: 2,
    tenant: part.tenant,
    customer: { firstName: '', memberCode: '', memberSince: '' },
    program: part.program,
    progress: null,
    reward: { nextRewardText: null, availableCount: 0, nextExpiry: null },
    qrValue: null,
    state: 'active',
    locale: part.locale,
  };
}

/** Insert or patch the tenant's Google LoyaltyClass and record it (§18.10). Used by save and class sync. */
export async function ensureGoogleClass(deps: WalletDeps, tenantId: string, trigger: string): Promise<SyncResult> {
  const provider = deps.providers.google;
  if (!provider) return { outcome: 'permanent_failure', error: 'google wallet not configured' };
  const part = await withTenantTx(deps.db, sys(tenantId), (tx, now) => buildTenantPart(tx, tenantId, now));
  const c = classContent(part);
  const hash = contentHash(c);
  const started = Date.now();
  let r: SyncResult & { externalId?: string };
  try {
    r = await provider.ensureTenantResources({ tenantId }, c);
  } catch (err) {
    r = { outcome: 'retry', error: (err as Error).message };
  }
  await withTenantTx(deps.db, sys(tenantId), async (tx, now) => {
    const existing = await tx.selectFrom('wallet_provider_objects').selectAll().where('tenant_id', '=', tenantId).where('provider', '=', 'google').where('object_type', '=', 'loyalty_class').forNoKeyUpdate().executeTakeFirst();
    let id = existing?.id;
    const ok = r.outcome === 'success';
    if (!existing) {
      if (!r.externalId) return;
      id = uuidv7();
      await tx
        .insertInto('wallet_provider_objects')
        .values({ id, tenant_id: tenantId, provider: 'google', object_type: 'loyalty_class', external_id: r.externalId, content_hash: hash, content_version: 1, delivered_version: ok ? 1 : 0, review_status: ok ? 'UNDER_REVIEW' : null, last_synced_at: ok ? now : null, last_error: ok ? null : (r as { error: string }).error.slice(0, 500) })
        .execute();
    } else {
      const changed = !existing.content_hash || !hash.equals(existing.content_hash);
      const version = Number(existing.content_version) + (changed ? 1 : 0);
      await tx
        .updateTable('wallet_provider_objects')
        .set({
          content_hash: hash,
          content_version: version,
          ...(ok ? { delivered_version: version, last_synced_at: now, last_error: null } : { last_error: (r as { error: string }).error.slice(0, 500) }),
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', existing.id)
        .execute();
    }
    await log(tx, { tenantId, objectId: id!, provider: 'google', operation: 'class_sync', trigger, version: existing ? Number(existing.content_version) : 1, outcome: ok ? 'success' : r.outcome === 'retry' ? 'retry' : 'failed', httpStatus: r.httpStatus, error: ok ? null : (r as { error: string }).error, durationMs: Date.now() - started });
  });
  await noteHealth(deps, 'google', r);
  return r;
}

/** `wallet.google.class_sync` job. */
export async function classSync(deps: WalletDeps, data: { tenantId: string }, meta: { final?: boolean } = {}): Promise<void> {
  const r = await ensureGoogleClass(deps, data.tenantId, 'wallet.google.class_sync');
  if (r.outcome === 'retry' && !meta.final) throw new WalletRetryError(r.error);
  if (r.outcome !== 'success') deps.logger?.error({ tenantId: data.tenantId, error: (r as { error: string }).error }, 'google class sync failed');
}

/**
 * `wallet.reconcile` (§18.12, nightly per tenant): undelivered passes older than 1 hour are queued
 * again, expired leases cleared, and active passes of inactive customers revoked and invalidated.
 */
export async function reconcileTenant(deps: WalletDeps, tenantId: string): Promise<{ requeued: number; leasesCleared: number; revoked: number }> {
  return withTenantTx(
    deps.db,
    sys(tenantId),
    async (tx, now) => {
      const leases = await tx.updateTable('wallet_passes').set({ sync_lease_until: null }).where('tenant_id', '=', tenantId).where('sync_lease_until', '<', sql<Date>`now()`).returning('id').execute();
      const inactive = await tx
        .selectFrom('wallet_passes as p')
        .innerJoin('customers as c', (j) => j.onRef('c.tenant_id', '=', 'p.tenant_id').onRef('c.id', '=', 'p.customer_id'))
        .select(['p.id', 'c.status'])
        .where('p.tenant_id', '=', tenantId)
        .where('p.status', '=', 'active')
        .where('c.status', '<>', 'active')
        .orderBy('p.id')
        .forNoKeyUpdate()
        .execute();
      for (const p of inactive) {
        await tx
          .updateTable('wallet_passes')
          .set({ status: 'revoked', revoked_at: now, revoked_reason: p.status === 'anonymized' ? 'customer_anonymized' : 'customer_deactivated', content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` })
          .where('tenant_id', '=', tenantId)
          .where('id', '=', p.id)
          .execute();
      }
      const due = await tx
        .selectFrom('wallet_passes')
        .select(['id', 'provider', 'status'])
        .where('tenant_id', '=', tenantId)
        .where('delivered_version', '<', sql<string>`content_version`)
        .where((eb) => eb.or([eb('last_updated_at', '<', sql<Date>`now() - interval '1 hour'`), eb('id', 'in', inactive.length ? inactive.map((p) => p.id) : ['00000000-0000-0000-0000-000000000000'])]))
        .orderBy('id')
        .execute();
      const spread: Record<WalletProviderId, number> = { apple: 0, google: 0 };
      for (const p of due) {
        await enqueue(deps, tx, p.status === 'revoked' ? 'wallet.invalidate' : syncQueue(p.provider), { tenantId, passId: p.id }, p.id, Math.floor(spread[p.provider]++ / RATE_PER_SECOND));
      }
      return { requeued: due.length, leasesCleared: leases.length, revoked: inactive.length };
    },
    { statementTimeout: '60s' },
  );
}

/** Tenants with wallet passes (cross-tenant ids only, through a definer function). */
export async function tenantsWithPasses(deps: WalletDeps): Promise<string[]> {
  const { rows } = await sql<{ tenant_id: string }>`select tenant_id from tenants_with_wallet_passes()`.execute(deps.db);
  return rows.map((r) => r.tenant_id);
}

/**
 * `wallet.cert_check` (daily, §18.8): certificate expiry with alerts at 60, 30 and 7 days; health rows
 * for every provider. A recent credential failure (`degraded` within 24 h) is kept until a success.
 */
export async function certCheck(deps: WalletDeps, now = new Date()): Promise<Record<WalletProviderId, { status: string; daysLeft?: number | null }>> {
  const out = {} as Record<WalletProviderId, { status: string; daysLeft?: number | null }>;
  for (const id of PROVIDERS) {
    const p = deps.providers[id];
    if (!p) {
      await setHealth(deps.db, id, 'not_configured', { detail: null, certificateExpiresAt: null });
      out[id] = { status: 'not_configured' };
      continue;
    }
    const expires = p.certificateExpiresAt?.() ?? null;
    const daysLeft = expires ? Math.floor((expires.getTime() - now.getTime()) / 86_400_000) : null;
    const row = await deps.db.selectFrom('wallet_provider_health').select(['status', 'checked_at']).where('provider', '=', id).executeTakeFirst();
    const recentDegraded = row?.status === 'degraded' && row.checked_at.getTime() > now.getTime() - 86_400_000;
    const a = await p.isAvailable();
    const status = !a.ok ? (a.reason === 'certificate_expired' ? 'certificate_expired' : 'not_configured') : recentDegraded ? 'degraded' : 'ok';
    await setHealth(deps.db, id, status, { detail: daysLeft !== null ? `certificate expires in ${daysLeft} days` : null, certificateExpiresAt: expires });
    if (daysLeft !== null && daysLeft <= 60) {
      const level = daysLeft <= 7 ? 'error' : daysLeft <= 30 ? 'warn' : 'info';
      deps.logger?.[level]({ provider: id, daysLeft, alert: [60, 30, 7].includes(daysLeft) }, 'wallet certificate expiring');
    }
    out[id] = { status, daysLeft };
  }
  return out;
}

// ───────────────────────────── Apple auth-key rotation (§12.4) ─────────────────────────────

/** Tenants with active Apple passes still on another auth-key version and not yet handed over. */
export async function tenantsWithStaleAppleAuth(deps: WalletDeps): Promise<string[]> {
  if (!deps.appleAuth) return [];
  const { rows } = await sql<{ id: string }>`select t as id from tenants_with_stale_apple_auth(${deps.appleAuth.version}) t`.execute(deps.db);
  return rows.map((r) => r.id);
}

/**
 * Starts the hand-over of the new Apple auth token for one tenant: per batch, stores the new token's hash
 * as pending, bumps the content version and queues a sync (spread at the provider rate). The device
 * fetches the update with its old token, receives the new one, and its first call with it promotes it
 * (passes.service). Existing passes keep working throughout; the old KEY is no longer needed afterwards.
 */
export async function rotateAppleAuth(deps: WalletDeps, tenantId: string, batch = BATCH): Promise<{ handedOver: number }> {
  const auth = deps.appleAuth;
  if (!auth) return { handedOver: 0 };
  let total = 0;
  for (;;) {
    const n = await withTenantTx(deps.db, sys(tenantId), async (tx) => {
      const rows = await tx
        .selectFrom('wallet_passes')
        .select('id')
        .where('tenant_id', '=', tenantId)
        .where('provider', '=', 'apple')
        .where('status', '=', 'active')
        .where('auth_key_version', '!=', auth.version)
        .where('pending_auth_token_hash', 'is', null)
        .orderBy('id')
        .limit(batch)
        .forNoKeyUpdate()
        .execute();
      for (const [i, r] of rows.entries()) {
        const token = appleAuthToken({ authKeys: auth.keys }, auth.version, r.id);
        await tx
          .updateTable('wallet_passes')
          .set({ pending_auth_token_hash: hashToken(deps.tokens, 'apple_auth', token), pending_auth_key_version: auth.version, content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` })
          .where('tenant_id', '=', tenantId)
          .where('id', '=', r.id)
          .execute();
        await enqueue(deps, tx, 'wallet.apple.sync', { tenantId, passId: r.id }, r.id, Math.floor((total + i) / RATE_PER_SECOND));
      }
      return rows.length;
    });
    total += n;
    if (n < batch) return { handedOver: total };
  }
}
