import { randomUUID, timingSafeEqual } from 'node:crypto';
import { sql, type Selectable } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { hmacSha256 } from '../../core/crypto/crypto.js';
import { candidateHashes, hashToken } from '../../core/crypto/tokens.js';
import type { WalletPassesTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { buildPassContent, contentHash } from './pass-content.js';
import { walletAccess, type WalletDeps } from './deps.js';
import { appleAuthToken } from './providers/apple/apple-provider.js';
import { objectIdFor } from './providers/google/google-provider.js';
import type { CreatedPass, WalletProviderId } from './providers/wallet-provider.js';
import { ensureGoogleClass } from './wallet-update.service.js';

type PassRow = Selectable<WalletPassesTable>;
const customerCtx = (tenantId: string) => ({ tenantId, userId: null, actorType: 'customer' as const });
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

// ───────────────────────────── Apple download tickets (§4.4) ─────────────────────────────

export const TICKET_SECONDS = 60;

/** `base64url(credentialId.expiresAt.HMAC(WALLET_TICKET_KEY, credentialId|expiresAt))`. */
export function issueTicket(key: Buffer, credentialId: string, now = new Date()): string {
  const exp = Math.floor(now.getTime() / 1000) + TICKET_SECONDS;
  const mac = hmacSha256(key, `${credentialId}|${exp}`).toString('base64url');
  return Buffer.from(`${credentialId}.${exp}.${mac}`).toString('base64url');
}

export function readTicket(key: Buffer, ticket: string, now = new Date()): { credentialId: string } | 'expired' | 'invalid' {
  if (!/^[A-Za-z0-9_-]{20,300}$/.test(ticket)) return 'invalid';
  const [credentialId, expStr, mac] = Buffer.from(ticket, 'base64url').toString().split('.');
  if (!credentialId || !expStr || !mac || !/^[0-9a-f-]{36}$/.test(credentialId) || !/^\d{1,12}$/.test(expStr)) return 'invalid';
  const expected = hmacSha256(key, `${credentialId}|${expStr}`);
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid';
  if (Number(expStr) * 1000 < now.getTime()) return 'expired';
  return { credentialId };
}

interface ResolvedCredential {
  tenant_id: string;
  customer_id: string;
  credential_status: string;
  customer_status: string;
  tenant_status: string;
}

/** The ticket's card-link credential must still be valid when the download starts. */
export async function subjectOfTicket(deps: WalletDeps, credentialId: string): Promise<{ tenantId: string; customerId: string } | Outcome<never>> {
  const { rows } = await sql<ResolvedCredential>`select * from resolve_card_credential(${credentialId}::uuid)`.execute(deps.db);
  const r = rows[0];
  if (!r) return rejected(404, 'CARD_NOT_FOUND');
  if (r.tenant_status === 'archived' || r.tenant_status === 'cancelled') return rejected(410, 'PROGRAM_ENDED');
  if (r.credential_status !== 'active' || r.customer_status !== 'active') return rejected(410, 'CARD_INACTIVE');
  return { tenantId: r.tenant_id, customerId: r.customer_id };
}

// ───────────────────────────── issuing a pass (C-06) ─────────────────────────────

/**
 * "Add to Apple/Google Wallet" (§18.5): one active pass per customer and provider; reused when it
 * exists. Apple returns the signed `.pkpass`; Google inserts the class and object and returns the save
 * link. The provider call runs after the row is committed (never inside the transaction).
 */
export async function issuePass(deps: WalletDeps, subject: { tenantId: string; customerId: string }, providerId: WalletProviderId): Promise<Outcome<CreatedPass>> {
  const provider = deps.providers[providerId];
  const prepared = await withTenantTx(deps.db, customerCtx(subject.tenantId), async (tx, now): Promise<Outcome<{ pass: PassRow }>> => {
    const tenant = await tx.selectFrom('tenants').select('status').where('id', '=', subject.tenantId).executeTakeFirstOrThrow();
    if (tenant.status === 'cancelled' || tenant.status === 'archived') return rejected(410, 'PROGRAM_ENDED');
    const denied = await walletAccess(deps, tx, subject.tenantId, providerId, now);
    if (denied) return denied as Outcome<never>;
    if (!provider) return rejected(503, 'WALLET_UNAVAILABLE', { provider: providerId, reason: 'not_configured' });
    const customer = await tx.selectFrom('customers').select('status').where('tenant_id', '=', subject.tenantId).where('id', '=', subject.customerId).forKeyShare().executeTakeFirst();
    if (!customer || customer.status !== 'active') return rejected(410, 'CARD_INACTIVE');

    const content = await buildPassContent(tx, deps.tokens, subject.tenantId, subject.customerId, now);
    const hash = contentHash(content);
    const id = uuidv7();
    const serial = randomUUID();
    const apple = providerId === 'apple' ? appleAuthOf(deps, id) : null;
    await tx
      .insertInto('wallet_passes')
      .values({
        id,
        tenant_id: subject.tenantId,
        customer_id: subject.customerId,
        provider: providerId,
        serial_number: serial,
        auth_token_hash: apple?.hash ?? null,
        auth_key_version: apple?.version ?? null,
        external_object_id: providerId === 'google' ? objectIdFor(googleIssuer(deps), serial) : null,
        content_version: 1,
        delivered_version: 0,
        content_hash: hash,
      })
      .onConflict((oc) => oc.columns(['tenant_id', 'customer_id', 'provider']).where('status', '=', 'active').doNothing())
      .execute();
    const pass = await tx
      .selectFrom('wallet_passes')
      .selectAll()
      .where('tenant_id', '=', subject.tenantId)
      .where('customer_id', '=', subject.customerId)
      .where('provider', '=', providerId)
      .where('status', '=', 'active')
      .forNoKeyUpdate()
      .executeTakeFirstOrThrow();
    if (!pass.content_hash || !hash.equals(pass.content_hash)) {
      const bumped = await tx
        .updateTable('wallet_passes')
        .set({ content_version: sql`content_version + 1`, content_hash: hash, last_updated_at: sql`clock_timestamp()` })
        .where('tenant_id', '=', subject.tenantId)
        .where('id', '=', pass.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      return ok({ pass: bumped });
    }
    return ok({ pass });
  });
  if (prepared.kind === 'rejected') return prepared;
  const pass = prepared.body.pass;

  if (providerId === 'google') {
    const cls = await ensureGoogleClass(deps, subject.tenantId, 'card.add');
    if (cls.outcome !== 'success') return rejected(503, 'WALLET_UNAVAILABLE', { provider: 'google', reason: 'provider_error' });
  }
  const started = Date.now();
  let created: CreatedPass;
  try {
    const content = await withTenantTx(deps.db, customerCtx(subject.tenantId), (tx, now) => buildPassContent(tx, deps.tokens, subject.tenantId, subject.customerId, now));
    created = await provider!.createPass({ tenantId: subject.tenantId }, pass, content);
  } catch (err) {
    await withTenantTx(deps.db, sys(subject.tenantId), (tx) =>
      tx.insertInto('wallet_update_logs').values({ id: uuidv7(), tenant_id: subject.tenantId, pass_id: pass.id, provider: providerId, operation: providerId === 'apple' ? 'create' : 'insert', trigger: 'card.add', content_version: pass.content_version, outcome: 'failed', error: (err as Error).message.slice(0, 500), duration_ms: Date.now() - started }).execute(),
    );
    deps.logger?.error({ err, provider: providerId, tenantId: subject.tenantId }, 'wallet pass creation failed');
    return rejected(503, 'WALLET_UNAVAILABLE', { provider: providerId, reason: 'provider_error' });
  }
  await withTenantTx(deps.db, sys(subject.tenantId), async (tx) => {
    await tx
      .updateTable('wallet_passes')
      .set({ delivered_version: sql`greatest(delivered_version, ${Number(pass.content_version)})`, last_error: null, consecutive_failures: 0 })
      .where('tenant_id', '=', subject.tenantId)
      .where('id', '=', pass.id)
      .execute();
    await tx
      .insertInto('wallet_update_logs')
      .values({ id: uuidv7(), tenant_id: subject.tenantId, pass_id: pass.id, provider: providerId, operation: providerId === 'apple' ? 'create' : 'insert', trigger: 'card.add', content_version: pass.content_version, outcome: 'success', duration_ms: Date.now() - started })
      .execute();
  });
  return ok(created);
}

function appleAuthOf(deps: WalletDeps, passId: string): { hash: Buffer; version: number } {
  if (!deps.appleAuth) throw new Error('APPLE_PASS_AUTH_KEY is not configured');
  const token = appleAuthToken({ authKeys: deps.appleAuth.keys }, deps.appleAuth.version, passId);
  return { hash: hashToken(deps.tokens, 'apple_auth', token), version: deps.appleAuth.version };
}

function googleIssuer(deps: WalletDeps): string {
  const p = deps.providers.google as { cfg?: { issuerId?: string } } | undefined;
  return p?.cfg?.issuerId ?? 'fake';
}

// ───────────────────────────── PassKit web service (§18.9) ─────────────────────────────

interface ResolvedPass {
  tenant_id: string;
  pass_id: string;
  customer_id: string;
  status: 'active' | 'revoked';
  auth_token_hash: Buffer | null;
  pending_auth_token_hash: Buffer | null;
  pending_auth_key_version: number | null;
}

/** `Authorization: ApplePass <token>` → the pass, by serial and constant-time hash comparison. */
export async function verifyApplePass(deps: WalletDeps, serial: string, header: string | undefined): Promise<ResolvedPass | null> {
  const m = /^ApplePass ([A-Za-z0-9_-]{16,128})$/.exec(header ?? '');
  if (!m || !/^[0-9a-f-]{36}$/.test(serial)) return null;
  const { rows } = await sql<ResolvedPass>`select * from resolve_wallet_pass('apple', ${serial})`.execute(deps.db);
  const r = rows[0];
  if (!r?.auth_token_hash) return null;
  const same = (a: Buffer, b: Buffer | null) => !!b && a.length === b.length && timingSafeEqual(a, b);
  for (const { hash } of candidateHashes(deps.tokens, 'apple_auth', m[1]!)) {
    if (same(hash, r.auth_token_hash)) return r;
    if (same(hash, r.pending_auth_token_hash)) {
      // §12.4 rotation: the device now holds the new token; it becomes the only accepted one.
      await withTenantTx(deps.db, sys(r.tenant_id), (tx) =>
        tx
          .updateTable('wallet_passes')
          .set({ auth_token_hash: r.pending_auth_token_hash, auth_key_version: r.pending_auth_key_version, pending_auth_token_hash: null, pending_auth_key_version: null })
          .where('tenant_id', '=', r.tenant_id)
          .where('id', '=', r.pass_id)
          .execute(),
      );
      return { ...r, auth_token_hash: r.pending_auth_token_hash, pending_auth_token_hash: null, pending_auth_key_version: null };
    }
  }
  return null;
}

/** POST registration: `201` new, `200` existing (push token refreshed). */
export async function registerDevice(deps: WalletDeps, pass: ResolvedPass, deviceLibraryId: string, pushToken: string): Promise<201 | 200> {
  return withTenantTx(deps.db, sys(pass.tenant_id), async (tx) => {
    const device = await tx
      .insertInto('wallet_devices')
      .values({ id: uuidv7(), device_library_id: deviceLibraryId, push_token: pushToken })
      .onConflict((oc) => oc.column('device_library_id').doUpdateSet({ last_registration_at: sql`now()` }))
      .returning('id')
      .executeTakeFirstOrThrow();
    const existing = await tx
      .selectFrom('wallet_registrations')
      .select('pass_id')
      .where('tenant_id', '=', pass.tenant_id)
      .where('pass_id', '=', pass.pass_id)
      .where('device_id', '=', device.id)
      .executeTakeFirst();
    await tx
      .insertInto('wallet_registrations')
      .values({ tenant_id: pass.tenant_id, pass_id: pass.pass_id, device_id: device.id, push_token: pushToken })
      .onConflict((oc) => oc.columns(['pass_id', 'device_id']).doUpdateSet({ push_token: pushToken }))
      .execute();
    return existing ? 200 : 201;
  });
}

/** DELETE registration; the device row goes when nothing else references it. */
export async function unregisterDevice(deps: WalletDeps, pass: ResolvedPass, deviceLibraryId: string): Promise<void> {
  const device = await deps.db.selectFrom('wallet_devices').select('id').where('device_library_id', '=', deviceLibraryId).executeTakeFirst();
  if (!device) return;
  await withTenantTx(deps.db, sys(pass.tenant_id), (tx) => tx.deleteFrom('wallet_registrations').where('tenant_id', '=', pass.tenant_id).where('pass_id', '=', pass.pass_id).where('device_id', '=', device.id).execute());
  await sql`select delete_wallet_device_if_orphaned(${device.id}::uuid)`.execute(deps.db);
}

/**
 * Serials changed since the tag (cross-tenant resolver). The tag is our own `lastUpdated`: the latest
 * `last_updated_at` as epoch microseconds, so no update is ever missed.
 */
export async function serialsForDevice(deps: WalletDeps, deviceLibraryId: string, passType: string, tag: string | null): Promise<{ serialNumbers: string[]; lastUpdated: string } | null> {
  const { rows } = await sql<{ serial_number: string; us: string }>`
    select serial_number, (extract(epoch from last_updated_at) * 1000000)::bigint::text as us
      from apple_serials_for_device(${deviceLibraryId}, ${passType},
        case when ${tag}::text is null then null else to_timestamp(0) + (${tag}::bigint) * interval '1 microsecond' end)
     order by serial_number`.execute(deps.db);
  if (!rows.length) return null;
  const last = rows.reduce((m, r) => (BigInt(r.us) > m ? BigInt(r.us) : m), 0n);
  return { serialNumbers: rows.map((r) => r.serial_number), lastUpdated: last.toString() };
}

/** GET pass: the current (or voided) pass, `null` when unchanged since `If-Modified-Since`. */
export async function latestPass(deps: WalletDeps, pass: ResolvedPass, ifModifiedSince: Date | null): Promise<{ bytes: Buffer; lastModified: Date } | 'not_modified' | 'unavailable'> {
  const provider = deps.providers.apple;
  if (!provider || !(await provider.isAvailable()).ok) return 'unavailable';
  const { row, content } = await withTenantTx(deps.db, sys(pass.tenant_id), async (tx, now) => {
    const row = await tx.selectFrom('wallet_passes').selectAll().where('tenant_id', '=', pass.tenant_id).where('id', '=', pass.pass_id).executeTakeFirstOrThrow();
    // §18.9: HTTP dates have 1-second precision, so compare whole seconds.
    if (ifModifiedSince && Math.floor(row.last_updated_at.getTime() / 1000) <= Math.floor(ifModifiedSince.getTime() / 1000)) return { row, content: null };
    return { row, content: await buildPassContent(tx, deps.tokens, pass.tenant_id, pass.customer_id, now, row.status === 'revoked') };
  });
  if (!content) return 'not_modified';
  const created = await provider.createPass({ tenantId: pass.tenant_id }, row, content);
  if (created.kind !== 'pkpass') return 'unavailable';
  return { bytes: created.bytes, lastModified: row.last_updated_at };
}

// ───────────────────────────── staff: customer wallet tab and resync (B-07) ─────────────────────────────

export function customerWallet(deps: WalletDeps, t: TenantContext, userId: string, customerId: string) {
  return withTenantTx(deps.db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx) => {
    const c = await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', customerId).executeTakeFirst();
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    const passes = await tx.selectFrom('wallet_passes').selectAll().where('tenant_id', '=', t.tenantId).where('customer_id', '=', customerId).orderBy('created_at', 'desc').execute();
    const ids = passes.map((p) => p.id);
    const [devices, logs] = ids.length
      ? await Promise.all([
          tx.selectFrom('wallet_registrations').select(['pass_id', sql<number>`count(*)::int`.as('n')]).where('tenant_id', '=', t.tenantId).where('pass_id', 'in', ids).groupBy('pass_id').execute(),
          tx
            .selectFrom('wallet_update_logs')
            .select(['pass_id', 'operation', 'outcome', 'http_status', 'error', 'created_at', 'content_version'])
            .where('tenant_id', '=', t.tenantId)
            .where('pass_id', 'in', ids)
            .orderBy('created_at', 'desc')
            .limit(10)
            .execute(),
        ])
      : [[], []];
    return ok({
      passes: passes.map((p) => ({
        id: p.id,
        provider: p.provider,
        status: p.status,
        revokedReason: p.revoked_reason,
        createdAt: p.created_at,
        lastUpdatedAt: p.last_updated_at,
        upToDate: Number(p.delivered_version) >= Number(p.content_version),
        consecutiveFailures: p.consecutive_failures,
        lastError: p.last_error,
        devices: devices.find((d) => d.pass_id === p.id)?.n ?? 0,
      })),
      recentUpdates: logs.map((l) => ({ passId: l.pass_id, operation: l.operation, outcome: l.outcome, httpStatus: l.http_status, error: l.error, at: l.created_at })),
    });
  });
}

/** POST …/wallet/resync (`wallet:resync`): force an update of the customer's active passes. */
export function resyncCustomer(deps: WalletDeps, t: TenantContext, userId: string, customerId: string, meta: { ip: string | null; userAgent: string | null }) {
  return withTenantTx(deps.db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx): Promise<Outcome<{ queued: number }>> => {
    const locked = await lockTenant(tx, t.tenantId, 'operate');
    if (isOutcome(locked)) return locked;
    const c = await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', customerId).forKeyShare().executeTakeFirst();
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    const passes = await tx
      .updateTable('wallet_passes')
      .set({ content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` })
      .where('tenant_id', '=', t.tenantId)
      .where('customer_id', '=', customerId)
      .where('status', '=', 'active')
      .returning(['id', 'provider'])
      .execute();
    for (const p of passes) {
      const queue = p.provider === 'apple' ? 'wallet.apple.sync' : 'wallet.google.sync';
      await deps.jobs?.enqueue(tx, queue, { queue, tenantId: t.tenantId, passId: p.id }, { singletonKey: p.id });
    }
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'wallet.resync_requested', targetType: 'customer', targetId: customerId, metadata: { passes: passes.length }, ...meta });
    return ok({ queued: passes.length }, 202);
  });
}
