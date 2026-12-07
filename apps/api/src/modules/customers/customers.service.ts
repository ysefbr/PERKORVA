import { randomInt } from 'node:crypto';
import { sql, type Kysely, type Selectable, type Transaction } from 'kysely';
import { ok, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { CARD_LINK_FORMAT, candidateHashes, QR_FORMAT } from '../../core/crypto/tokens.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { CustomersTable, Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { idempotent } from '../../core/idempotency/idempotency.js';
import { uuidv7 } from '../../core/ids.js';
import type { JobQueue } from '../../core/jobs/boss.js';
import { hitRateLimit } from '../../core/rate-limit/rate-limit.js';
import type { ObjectStore } from '../../core/storage/object-store.js';
import type { CaptchaVerifier } from '../../core/captcha/turnstile.js';
import { checkLimit, effectiveEntitlements, isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { cardLinkUrl, credentialStatus, issueCredentials, LAST_USED_GRANULARITY_MS, revokeCredentials, type CredentialDeps } from './credentials.js';
import type { CreateCustomerBody, ListCustomersQuery, UpdateCustomerBody } from './customers.schemas.js';
import { lastServiceIds, loyaltyFor, scanContext } from '../loyalty/index.js';
import { revokeCustomerPasses, walletCustomerChanged } from '../../core/events/wallet-signals.js';

/**
 * Customers (plan §13.1–§13.6, §19.5). Loyalty fields (progress, rewards, cooldown) are filled by the
 * loyalty engine in P6; until then they are null/empty so the response shapes are stable.
 */
export interface CustomerDeps extends CredentialDeps {
  db: Kysely<Database>;
  store: ObjectStore;
  jobs: JobQueue;
  /** Turnstile for public self sign-up (§13.1). */
  captcha: CaptchaVerifier;
}
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}
type Tx = Transaction<Database>;
type CustomerRow = Selectable<CustomersTable>;

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

/** "+21622123456" → "+216•••••456": enough to confirm with the customer, not enough to collect. */
export const maskPhone = (p: string | null): string | null => (p ? `${p.slice(0, 4)}${'•'.repeat(Math.max(0, p.length - 7))}${p.slice(-3)}` : null);

const MEMBER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MEMBER_CODE = /^[A-HJ-NP-Z2-9]{8}$/;
const newMemberCode = () => Array.from({ length: 8 }, () => MEMBER_ALPHABET[randomInt(MEMBER_ALPHABET.length)]).join('');

export function customerView(c: CustomerRow) {
  return {
    id: c.id,
    memberCode: c.member_code,
    firstName: c.first_name,
    lastName: c.last_name,
    phone: c.phone_e164,
    phoneMasked: maskPhone(c.phone_e164),
    email: c.email,
    preferredLocale: c.preferred_locale,
    status: c.status,
    source: c.source,
    homeBranchId: c.home_branch_id,
    marketingConsent: { granted: c.marketing_consent_at !== null, channels: c.marketing_channels, at: c.marketing_consent_at },
    lastVisitAt: c.last_visit_at,
    deactivatedAt: c.deactivated_at,
    deactivationReason: c.deactivation_reason,
    createdAt: c.created_at,
  };
}
export type CustomerView = ReturnType<typeof customerView>;

const countActive = (tx: Tx, tenantId: string) => async () =>
  (await tx.selectFrom('customers').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', tenantId).where('status', '=', 'active').executeTakeFirstOrThrow()).n;

/** L2: the per-customer mutex (§10.2). */
async function lockCustomer(tx: Tx, tenantId: string, id: string): Promise<CustomerRow | undefined> {
  return tx.selectFrom('customers').selectAll().where('tenant_id', '=', tenantId).where('id', '=', id).forNoKeyUpdate().executeTakeFirst();
}

async function phoneOwner(tx: Tx, tenantId: string, phone: string, exceptId?: string) {
  let q = tx.selectFrom('customers').select(['id', 'status']).where('tenant_id', '=', tenantId).where('phone_e164', '=', phone);
  if (exceptId) q = q.where('id', '!=', exceptId);
  return q.executeTakeFirst();
}

async function branchMissing(tx: Tx, tenantId: string, id: string | null | undefined): Promise<boolean> {
  if (!id) return false;
  return !(await tx.selectFrom('branches').select('id').where('tenant_id', '=', tenantId).where('id', '=', id).executeTakeFirst());
}

async function mapPhoneRace<T>(run: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await run();
  } catch (err) {
    if (uniqueViolation(err) === 'customers_phone_uq') return rejected(409, 'PHONE_EXISTS');
    throw err;
  }
}

async function consentEvent(tx: Tx, tenantId: string, customerId: string, granted: boolean, channels: string[], source: 'card' | 'staff' | 'self_signup' | 'anonymization', membershipId: string | null, ip: string | null) {
  await tx
    .insertInto('customer_consent_events')
    .values({ id: uuidv7(), tenant_id: tenantId, customer_id: customerId, granted, channels: granted ? channels : [], source, actor_membership_id: membershipId, ip })
    .execute();
}

/** Never store a one-time card link in idempotency_keys (ADR 0007). */
const redactLink = (body: unknown) => ({ ...(body as Record<string, unknown>), cardLinkUrl: null, handoffQr: null, cardLinkRedacted: true });

// ───────────────────────────── list / get ─────────────────────────────

interface Cursor {
  c: string;
  i: string;
}
const encodeCursor = (r: CustomerRow) => Buffer.from(JSON.stringify({ c: r.created_at.toISOString(), i: r.id })).toString('base64url');
function decodeCursor(s: string | undefined): Cursor | null {
  if (!s) return null;
  try {
    const v = JSON.parse(Buffer.from(s, 'base64url').toString()) as Cursor;
    return typeof v.c === 'string' && typeof v.i === 'string' ? v : null;
  } catch {
    return null;
  }
}

/**
 * GET /t/{slug}/customers (§13.2): ≥ 3 digits → phone suffix; an 8-character code → member code;
 * otherwise a trigram name search. Newest first, cursor pagination, phones masked.
 */
export async function listCustomers(deps: CustomerDeps, t: TenantContext, userId: string, q: ListCustomersQuery) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    let query = tx.selectFrom('customers').selectAll().where('tenant_id', '=', t.tenantId);
    if (q.q) {
      const digits = q.q.replace(/[\s+().-]/g, '');
      if (/^\d{3,15}$/.test(digits)) query = query.where('phone_e164', 'like', `%${digits}`);
      else if (MEMBER_CODE.test(q.q.toUpperCase())) query = query.where('member_code', '=', q.q.toUpperCase());
      else {
        const pattern = `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
        query = query.where(sql<boolean>`(first_name || ' ' || coalesce(last_name, '')) ilike ${pattern}`);
      }
    }
    if (q.status) query = query.where('status', '=', q.status);
    if (q.homeBranchId) query = query.where('home_branch_id', '=', q.homeBranchId);
    if (q.inactiveDays) {
      const since = new Date(now.getTime() - q.inactiveDays * 86_400_000);
      query = query.where('status', '=', 'active').where((eb) => eb.or([eb('last_visit_at', '<', since), eb.and([eb('last_visit_at', 'is', null), eb('created_at', '<', since)])]));
    }
    if (q.hasReward) {
      query = query.where((eb) =>
        eb.exists(eb.selectFrom('rewards as r').select('r.id').whereRef('r.tenant_id', '=', 'customers.tenant_id').whereRef('r.customer_id', '=', 'customers.id').where('r.status', '=', 'available')),
      );
    }
    const cursor = decodeCursor(q.cursor);
    if (cursor) query = query.where(sql<boolean>`(created_at, id) < (${new Date(cursor.c)}, ${cursor.i}::uuid)`);
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const loyalty = await loyaltyFor(tx, t.tenantId, page.map((c) => c.id), q.locale);
    return ok({
      items: page.map((c) => ({
        id: c.id,
        firstName: c.first_name,
        lastName: c.last_name,
        phoneMasked: maskPhone(c.phone_e164),
        memberCode: c.member_code,
        progress: loyalty.get(c.id)?.progress ?? null,
        availableRewards: loyalty.get(c.id)?.availableRewards ?? [],
        lastVisitAt: c.last_visit_at,
        status: c.status,
      })),
      nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
    });
  });
}

export async function getCustomer(deps: CustomerDeps, t: TenantContext, userId: string, id: string, locale: AppLocale = 'fr') {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx) => {
    const c = await tx.selectFrom('customers').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    const loyalty = (await loyaltyFor(tx, t.tenantId, [id], locale)).get(id)!;
    return ok({ customer: customerView(c), progress: loyalty.progress, availableRewards: loyalty.availableRewards, lastServiceIds: await lastServiceIds(tx, t.tenantId, id), credentials: await credentialStatus(tx, t.tenantId, id), wallet: await walletSummary(tx, t.tenantId, id) });
  });
}

export async function consentHistory(deps: CustomerDeps, t: TenantContext, userId: string, id: string) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx) => {
    const c = await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    const rows = await tx
      .selectFrom('customer_consent_events')
      .select(['granted', 'channels', 'source', 'created_at'])
      .where('tenant_id', '=', t.tenantId)
      .where('customer_id', '=', id)
      .orderBy('created_at', 'desc')
      .execute();
    return ok({ items: rows.map((r) => ({ granted: r.granted, channels: r.channels, source: r.source, at: r.created_at })), nextCursor: null });
  });
}

// ───────────────────────────── create / edit ─────────────────────────────

export interface NewCustomer {
  firstName: string;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  preferredLocale: 'fr' | 'ar' | 'en' | null;
  homeBranchId: string | null;
  consent: { granted: boolean; channels: string[] };
  source: 'staff' | 'self_signup';
  membershipId: string | null;
  ip: string | null;
}

/**
 * Inserts a customer with a unique member code, the consent event and both credentials. Callers
 * hold L1 and the customers_limit lock and have checked the phone (staff registration, self sign-up).
 */
export async function insertCustomer(tx: Tx, deps: CredentialDeps, tenantId: string, now: Date, c: NewCustomer) {
  let memberCode = newMemberCode();
  for (let i = 0; i < 5; i++) {
    const taken = await tx.selectFrom('customers').select('id').where('tenant_id', '=', tenantId).where('member_code', '=', memberCode).executeTakeFirst();
    if (!taken) break;
    memberCode = newMemberCode();
  }
  const row = await tx
    .insertInto('customers')
    .values({
      id: uuidv7(),
      tenant_id: tenantId,
      member_code: memberCode,
      first_name: c.firstName,
      last_name: c.lastName,
      phone_e164: c.phone,
      email: c.email,
      preferred_locale: c.preferredLocale,
      source: c.source,
      home_branch_id: c.homeBranchId,
      marketing_consent_at: c.consent.granted ? now : null,
      marketing_channels: c.consent.granted ? c.consent.channels : [],
      created_by_membership_id: c.membershipId,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await consentEvent(tx, tenantId, row.id, c.consent.granted, c.consent.channels, c.source, c.membershipId, c.ip);
  const { cardLinkToken } = await issueCredentials(tx, deps, tenantId, row.id, c.membershipId, ['card_link', 'qr']);
  return { row, cardLinkToken: cardLinkToken! };
}

export { countActive as countActiveCustomers, phoneOwner };

/** POST /t/{slug}/customers (IK): customers_limit under L1c, PHONE_EXISTS, both credentials, handoff QR. */
export function createCustomer(deps: CustomerDeps, t: TenantContext, userId: string, key: string, body: CreateCustomerBody, meta: RequestMeta) {
  return mapPhoneRace(() =>
    withTenantTx(deps.db, ctxOf(t, userId), (tx, now) =>
      idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/customers', request: body, redact: redactLink }, async () => {
        const locked = await lockTenant(tx, t.tenantId, 'operate');
        if (isOutcome(locked)) return locked;
        const limited = await checkLimit(tx, t.tenantId, 'customers_limit', await effectiveEntitlements(tx, t.tenantId, now), countActive(tx, t.tenantId));
        if (limited) return limited;
        if (body.phone) {
          const owner = await phoneOwner(tx, t.tenantId, body.phone);
          if (owner) return rejected(409, 'PHONE_EXISTS', { customerId: owner.id, customerStatus: owner.status });
        }
        if (await branchMissing(tx, t.tenantId, body.homeBranchId)) return rejected(404, 'BRANCH_NOT_FOUND');

        const { row, cardLinkToken } = await insertCustomer(tx, deps, t.tenantId, now, {
          firstName: body.firstName,
          lastName: body.lastName ?? null,
          phone: body.phone ?? null,
          email: body.email ?? null,
          preferredLocale: body.preferredLocale ?? null,
          homeBranchId: body.homeBranchId ?? null,
          consent: body.marketingConsent,
          source: 'staff',
          membershipId: t.membershipId,
          ip: meta.ip,
        });
        await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'customer.created', targetType: 'customer', targetId: row.id, ...meta });
        const url = cardLinkUrl(deps, cardLinkToken);
        return ok({ customer: customerView(row), cardLinkUrl: url, handoffQr: { value: url } }, 201);
      }),
    ),
  );
}

const EDITABLE: Record<'firstName' | 'lastName' | 'phone' | 'email' | 'homeBranchId' | 'preferredLocale', keyof CustomerRow> = {
  firstName: 'first_name',
  lastName: 'last_name',
  phone: 'phone_e164',
  email: 'email',
  homeBranchId: 'home_branch_id',
  preferredLocale: 'preferred_locale',
};

/** PATCH /t/{slug}/customers/{id} (§13.4): field-level audit diff with phones masked. */
export function updateCustomer(deps: CustomerDeps, t: TenantContext, userId: string, id: string, body: UpdateCustomerBody, meta: RequestMeta) {
  return mapPhoneRace(() =>
    withTenantTx(deps.db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ customer: CustomerView }>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const c = await lockCustomer(tx, t.tenantId, id);
      if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
      if (c.status === 'anonymized') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: c.status });
      if (body.phone) {
        const owner = await phoneOwner(tx, t.tenantId, body.phone, id);
        if (owner) return rejected(409, 'PHONE_EXISTS', { customerId: owner.id, customerStatus: owner.status });
      }
      if (await branchMissing(tx, t.tenantId, body.homeBranchId)) return rejected(404, 'BRANCH_NOT_FOUND');

      const set: Record<string, unknown> = {};
      const diff: Record<string, { from: unknown; to: unknown }> = {};
      for (const [field, column] of Object.entries(EDITABLE) as [keyof typeof EDITABLE, keyof CustomerRow][]) {
        const next = body[field];
        if (next === undefined || next === c[column]) continue;
        set[column] = next;
        const mask = field === 'phone' ? maskPhone : (v: unknown) => v;
        diff[field] = { from: mask(c[column] as string | null), to: mask(next as string | null) };
      }
      const consent = body.marketingConsent;
      if (consent) {
        set.marketing_consent_at = consent.granted ? (c.marketing_consent_at ?? now) : null;
        set.marketing_channels = consent.granted ? consent.channels : [];
        await consentEvent(tx, t.tenantId, id, consent.granted, consent.channels, 'staff', t.membershipId, meta.ip);
        diff.marketingConsent = { from: { granted: c.marketing_consent_at !== null, channels: c.marketing_channels }, to: consent };
      }
      const row = Object.keys(set).length
        ? await tx.updateTable('customers').set(set).where('tenant_id', '=', t.tenantId).where('id', '=', id).returningAll().executeTakeFirstOrThrow()
        : c;
      if (Object.keys(diff).length) {
        await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'customer.updated', targetType: 'customer', targetId: id, metadata: { diff }, ...meta });
      }
      if (diff.firstName || diff.preferredLocale) await walletCustomerChanged(tx, t.tenantId, id); // the pass shows the first name, in the customer's language
      return ok({ customer: customerView(row) });
    }),
  );
}

/** Active wallet passes per provider (§19.5 `wallet`); details on the Wallet tab endpoint. */
async function walletSummary(tx: Tx, tenantId: string, customerId: string) {
  const rows = await tx
    .selectFrom('wallet_passes')
    .select(['provider', 'created_at', 'delivered_version', 'content_version'])
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('status', '=', 'active')
    .execute();
  const of = (p: 'apple' | 'google') => {
    const r = rows.find((x) => x.provider === p);
    return r ? { addedAt: r.created_at, upToDate: Number(r.delivered_version) >= Number(r.content_version) } : null;
  };
  return { apple: of('apple'), google: of('google') };
}

// ───────────────────────────── lifecycle ─────────────────────────────

/** §13.5: deactivate → both credentials revoked; rewards stay (not redeemable while inactive). */
export function deactivateCustomer(deps: CustomerDeps, t: TenantContext, userId: string, id: string, reason: string, meta: RequestMeta) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ customer: CustomerView }>> => {
    const locked = await lockTenant(tx, t.tenantId, 'operate');
    if (isOutcome(locked)) return locked;
    const c = await lockCustomer(tx, t.tenantId, id);
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    if (c.status !== 'active') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: c.status });
    const row = await tx
      .updateTable('customers')
      .set({ status: 'deactivated', deactivated_at: now, deactivation_reason: reason })
      .where('tenant_id', '=', t.tenantId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await revokeCredentials(tx, t.tenantId, id, ['card_link', 'qr'], 'customer_deactivated', t.membershipId, now);
    await revokeCustomerPasses(tx, t.tenantId, id, 'customer_deactivated', now); // §18.5, L6 after credentials
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'customer.deactivated', targetType: 'customer', targetId: id, reason, ...meta });
    return ok({ customer: customerView(row) });
  });
}

/** §13.5: reactivate → customers_limit, new credentials and a new handoff QR. */
export function reactivateCustomer(deps: CustomerDeps, t: TenantContext, userId: string, id: string, reason: string | undefined, meta: RequestMeta) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'operate');
    if (isOutcome(locked)) return locked;
    const limited = await checkLimit(tx, t.tenantId, 'customers_limit', await effectiveEntitlements(tx, t.tenantId, now), countActive(tx, t.tenantId));
    if (limited) return limited;
    const c = await lockCustomer(tx, t.tenantId, id);
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    if (c.status !== 'deactivated') return rejected(409, 'INVALID_TRANSITION', { from: c.status, to: 'active' });
    const row = await tx
      .updateTable('customers')
      .set({ status: 'active', deactivated_at: null, deactivation_reason: null })
      .where('tenant_id', '=', t.tenantId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    const { cardLinkToken } = await issueCredentials(tx, deps, t.tenantId, id, t.membershipId, ['card_link', 'qr']);
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'customer.reactivated',
      targetType: 'customer',
      targetId: id,
      ...(reason ? { reason } : {}),
      ...meta,
    });
    const url = cardLinkUrl(deps, cardLinkToken!);
    return ok({ customer: customerView(row), cardLinkUrl: url, handoffQr: { value: url } });
  });
}

/**
 * §13.6 anonymize (owner + re-auth + typed first name): personal fields cleared, consent cleared
 * (event `anonymization`), credentials revoked. Visits, ledger and rewards stay as anonymous history.
 */
export function anonymizeCustomer(deps: CustomerDeps, t: TenantContext, userId: string, id: string, confirmFirstName: string, meta: RequestMeta) {
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ customer: CustomerView }>> => {
    const locked = await lockTenant(tx, t.tenantId, 'read');
    if (isOutcome(locked)) return locked;
    const c = await lockCustomer(tx, t.tenantId, id);
    if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
    if (c.status === 'anonymized') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: c.status });
    if (confirmFirstName.trim().toLocaleLowerCase() !== c.first_name.trim().toLocaleLowerCase()) return rejected(422, 'CONFIRMATION_MISMATCH');
    const row = await tx
      .updateTable('customers')
      .set({
        status: 'anonymized',
        anonymized_at: now,
        first_name: 'Anonymized',
        last_name: null,
        phone_e164: null,
        email: null,
        preferred_locale: null,
        home_branch_id: null,
        marketing_consent_at: null,
        marketing_channels: [],
        deactivated_at: null,
        deactivation_reason: null,
      })
      .where('tenant_id', '=', t.tenantId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await consentEvent(tx, t.tenantId, id, false, [], 'anonymization', t.membershipId, null);
    await revokeCredentials(tx, t.tenantId, id, ['card_link', 'qr'], 'customer_anonymized', t.membershipId, now);
    await revokeCustomerPasses(tx, t.tenantId, id, 'customer_anonymized', now); // §18.5
    // §13.6: clear notification destinations; queued messages become undeliverable (no consent).
    await tx.updateTable('notifications').set({ destination_hash: null }).where('tenant_id', '=', t.tenantId).where('customer_id', '=', id).execute();
    await tx
      .deleteFrom('idempotency_keys')
      .where('tenant_id', '=', t.tenantId)
      .where('endpoint', '=', 'POST /t/{slug}/customers')
      .where(sql<boolean>`response_body->'body'->'customer'->>'id' = ${id}`)
      .execute();
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'customer.anonymized', targetType: 'customer', targetId: id, ...meta });
    return ok({ customer: customerView(row) });
  });
}

/** POST …/credentials/rotate (IK, §12.3): L2 → L6, revoke `rotated`, issue new. */
export function rotateCredentials(deps: CustomerDeps, t: TenantContext, userId: string, id: string, key: string, body: { kinds: ('qr' | 'card_link')[]; reason: string }, meta: RequestMeta) {
  return withTenantTx(deps.db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/customers/{id}/credentials/rotate', request: { id, ...body }, redact: redactLink }, async () => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const c = await lockCustomer(tx, t.tenantId, id);
      if (!c) return rejected(404, 'CUSTOMER_NOT_FOUND');
      if (c.status !== 'active') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: c.status });
      const kinds = [...new Set(body.kinds)];
      await revokeCredentials(tx, t.tenantId, id, kinds, 'rotated', t.membershipId, now);
      const { cardLinkToken } = await issueCredentials(tx, deps, t.tenantId, id, t.membershipId, kinds);
      if (kinds.includes('qr')) await walletCustomerChanged(tx, t.tenantId, id); // §12.3: passes get the new barcode
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'customer.credentials_rotated',
        targetType: 'customer',
        targetId: id,
        reason: body.reason,
        metadata: { kinds },
        ...meta,
      });
      const url = cardLinkToken ? cardLinkUrl(deps, cardLinkToken) : null;
      return ok({ cardLinkUrl: url, handoffQr: url ? { value: url } : null });
    }),
  );
}

// ───────────────────────────── QR resolve ─────────────────────────────

const QR_RULE = { name: 'qr:member', limit: 60, windowSeconds: 60 };
const QR_MISS_RULE = { name: 'qr-miss:member', limit: 20, windowSeconds: 600 };

/**
 * POST /t/{slug}/qr/resolve (§12.3): only `LC1.` codes; looked up under RLS in the staff member's own
 * tenant, so unknown, revoked and foreign codes are the same 404. Resolution never writes a visit.
 */
export async function resolveQr(deps: CustomerDeps, t: TenantContext, userId: string, payload: string, meta: RequestMeta, locale: AppLocale = 'fr') {
  const limit = await hitRateLimit(deps.db, QR_RULE, t.membershipId);
  if (!limit.allowed) return rejected(429, 'RATE_LIMITED', { retryAfterSeconds: limit.retryAfterSeconds });
  const raw = payload.trim();
  if (!QR_FORMAT.test(raw)) {
    const isCardLink = CARD_LINK_FORMAT.test(raw) || /\/c\/ct1_[A-Za-z0-9_-]{43}/.test(raw);
    return rejected(422, 'QR_MALFORMED', isCardLink ? { reason: 'card_link' } : undefined);
  }
  const hashes = candidateHashes(deps.tokens, 'qr', raw).map((h) => h.hash);
  return withTenantTx(deps.db, ctxOf(t, userId), async (tx, now) => {
    const cred = await tx
      .selectFrom('customer_credentials as k')
      .innerJoin('customers as c', (j) => j.onRef('c.tenant_id', '=', 'k.tenant_id').onRef('c.id', '=', 'k.customer_id'))
      .select(['k.id as credential_id', 'k.last_used_at', 'c.id', 'c.first_name', 'c.last_name', 'c.member_code', 'c.status'])
      .where('k.tenant_id', '=', t.tenantId)
      .where('k.kind', '=', 'qr')
      .where('k.status', '=', 'active')
      .where('k.token_hash', 'in', hashes)
      .executeTakeFirst();
    if (!cred) {
      const misses = await hitRateLimit(deps.db, QR_MISS_RULE, t.membershipId);
      // §12.5: the 21st consecutive miss in 10 minutes raises one security audit event.
      if (misses.count === QR_MISS_RULE.limit + 1) {
        await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'security.qr_resolve_misses', metadata: { window: '10m', threshold: QR_MISS_RULE.limit }, ...meta });
      }
      return rejected(404, 'QR_NOT_FOUND');
    }
    // Hour granularity (P13): a scan within the hour of the last one writes nothing.
    if (!cred.last_used_at || cred.last_used_at.getTime() < now.getTime() - LAST_USED_GRANULARITY_MS) {
      await tx.updateTable('customer_credentials').set({ last_used_at: now }).where('tenant_id', '=', t.tenantId).where('id', '=', cred.credential_id).execute();
    }
    const loyalty = (await loyaltyFor(tx, t.tenantId, [cred.id], locale)).get(cred.id)!;
    const scan = await scanContext(tx, t.tenantId, cred.id, now);
    return ok({
      customer: { id: cred.id, firstName: cred.first_name, lastName: cred.last_name, memberCode: cred.member_code, status: cred.status },
      progress: loyalty.progress,
      availableRewards: loyalty.availableRewards,
      cooldownUntil: scan.cooldownUntil,
      earningModel: scan.earningModel,
      lastServiceIds: await lastServiceIds(tx, t.tenantId, cred.id),
    });
  });
}
