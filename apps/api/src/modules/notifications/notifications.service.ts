import { sql, type Kysely, type Selectable, type Transaction } from 'kysely';
import type { Logger } from 'pino';
import { formatReward, type AppLocale } from '@lp/contracts';
import { hmacSha256 } from '../../core/crypto/crypto.js';
import type { TokenKeys } from '../../core/crypto/tokens.js';
import type { Database, NotificationsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import type { EmailSender } from '../../core/email/email.js';
import type { TemplateKey } from '../../core/email/templates.js';
import { uuidv7 } from '../../core/ids.js';
import type { JobQueue } from '../../core/jobs/boss.js';
import { effectiveEntitlements, hasFeature } from '../../core/tenancy/index.js';
import { readSettings } from '../tenants/index.js';

/**
 * Notifications pipeline (plan §16). Customer messages are communications: tenant setting, the
 * `notifications` entitlement and the customer's consent for the channel are all required, and a
 * message that is not sent is still RECORDED with its suppression reason. Quiet hours 21:00–09:00 in the
 * business's time zone defer to 09:00; a message older than 24 hours is dropped. `(tenant, dedupe_key,
 * channel)` is unique, so an event is never messaged twice.
 *
 * Channels: email only (v1). SMS and WhatsApp adapters are deferred (DEC-09, EXT-10); their toggles are
 * not evaluated until an adapter exists.
 */
export interface NotifyDeps {
  db: Kysely<Database>;
  email: EmailSender;
  tokens: TokenKeys;
  /** card.DOMAIN: customer messages link to the card app (the card token is never re-derivable). */
  cardAppUrl: string;
  /** app.DOMAIN: owner digests link to the dashboard. */
  appUrl: string;
  jobs?: JobQueue;
  logger?: Logger;
}

type Tx = Transaction<Database>;
type Row = Selectable<NotificationsTable>;
type Channel = 'email';
export const CHANNELS: readonly Channel[] = ['email'];
export type SuppressionReason = 'no_consent' | 'tenant_disabled' | 'not_entitled' | 'quiet_hours_expired' | 'no_address' | 'obsolete';

const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const LIVE = ['trial', 'active', 'past_due'];
export const QUIET = { start: 21, end: 9 } as const;
export const MAX_AGE_MS = 24 * 3_600_000;

/** Next send time: now, or 09:00 local when now falls inside quiet hours (21:00–09:00). */
export function scheduleOutsideQuietHours(now: Date, timeZone: string): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const h = Number(parts.hour);
  if (h >= QUIET.end && h < QUIET.start) return now;
  // Minutes until 09:00 local, computed on the local wall clock (no DST in Tunisia, but stay general).
  const minutesNow = h * 60 + Number(parts.minute);
  const until = (QUIET.end * 60 - minutesNow + 24 * 60) % (24 * 60);
  const at = new Date(now.getTime() + until * 60_000 - Number(parts.second) * 1000);
  return at;
}

const destinationHash = (keys: TokenKeys, address: string) => hmacSha256(keys.peppers.get(keys.pepperVersion)!, `notify_email:${address.trim().toLowerCase()}`);

interface CustomerEvent {
  kind: 'reward_unlocked' | 'reward_expiring';
  tenantId: string;
  rewardId: string;
}

/**
 * Creates one row per channel for a customer event (queued or suppressed) and queues the queued ones.
 * Returns the rows created (none when the event was already handled: dedupe).
 */
async function createCustomerNotifications(deps: NotifyDeps, tx: Tx, e: CustomerEvent, now: Date): Promise<Row[]> {
  const reward = await tx
    .selectFrom('rewards')
    .select(['id', 'customer_id', 'status', 'expires_at'])
    .where('tenant_id', '=', e.tenantId)
    .where('id', '=', e.rewardId)
    .executeTakeFirst();
  if (!reward || reward.status !== 'available') return [];
  const [tenant, customer, entitlements] = await Promise.all([
    tx.selectFrom('tenants').select(['status', 'settings', 'timezone', 'locale']).where('id', '=', e.tenantId).executeTakeFirstOrThrow(),
    tx
      .selectFrom('customers')
      .select(['id', 'status', 'email', 'preferred_locale', 'marketing_consent_at', 'marketing_channels'])
      .where('tenant_id', '=', e.tenantId)
      .where('id', '=', reward.customer_id)
      .executeTakeFirstOrThrow(),
    effectiveEntitlements(tx, e.tenantId, now),
  ]);
  const settings = readSettings(tenant.settings);
  const toggles = e.kind === 'reward_unlocked' ? settings.notifications.rewardUnlocked : settings.notifications.rewardExpiring;
  const out: Row[] = [];
  for (const channel of CHANNELS) {
    let reason: SuppressionReason | null = null;
    if (!toggles[channel] || !LIVE.includes(tenant.status)) reason = 'tenant_disabled';
    else if (!hasFeature(entitlements, 'notifications')) reason = 'not_entitled';
    else if (customer.status !== 'active' || !customer.marketing_consent_at || !customer.marketing_channels.includes(channel)) reason = 'no_consent';
    else if (!customer.email) reason = 'no_address';
    const scheduled = reason ? now : scheduleOutsideQuietHours(now, tenant.timezone);
    const row = await tx
      .insertInto('notifications')
      .values({
        id: uuidv7(),
        tenant_id: e.tenantId,
        customer_id: customer.id,
        recipient_type: 'customer',
        channel,
        template_key: e.kind,
        locale: customer.preferred_locale ?? tenant.locale,
        dedupe_key: `${e.kind}:${reward.id}`,
        status: reason ? 'suppressed' : 'queued',
        suppression_reason: reason,
        destination_hash: !reason && customer.email ? destinationHash(deps.tokens, customer.email) : null,
        scheduled_for: scheduled,
      })
      .onConflict((oc) => oc.columns(['tenant_id', 'dedupe_key', 'channel']).doNothing())
      .returningAll()
      .executeTakeFirst();
    if (!row) continue;
    out.push(row);
    if (row.status === 'queued') {
      const delay = Math.max(0, Math.ceil((scheduled.getTime() - now.getTime()) / 1000));
      await deps.jobs?.enqueue(tx, 'notify.send', { tenantId: e.tenantId, notificationId: row.id }, { singletonKey: row.id, ...(delay ? { startAfter: delay } : {}) });
    }
  }
  return out;
}

/** `notify.reward_unlocked` job. */
export function rewardUnlocked(deps: NotifyDeps, data: { tenantId: string; rewardId: string }): Promise<Row[]> {
  return withTenantTx(deps.db, sys(data.tenantId), (tx, now) => createCustomerNotifications(deps, tx, { kind: 'reward_unlocked', ...data }, now));
}

/** `loyalty.reward_expiring_reminders` per tenant (§11.13): available rewards expiring within 7 days. */
export function rewardExpiringReminders(deps: NotifyDeps, tenantId: string, days = 7): Promise<{ rewards: number; created: number }> {
  return withTenantTx(
    deps.db,
    sys(tenantId),
    async (tx, now) => {
      const due = await tx
        .selectFrom('rewards')
        .select('id')
        .where('tenant_id', '=', tenantId)
        .where('status', '=', 'available')
        .where('expires_at', '>', now)
        .where('expires_at', '<=', new Date(now.getTime() + days * 86_400_000))
        .orderBy('expires_at')
        .execute();
      let created = 0;
      for (const r of due) created += (await createCustomerNotifications(deps, tx, { kind: 'reward_expiring', tenantId, rewardId: r.id }, now)).length;
      return { rewards: due.length, created };
    },
    { statementTimeout: '60s' },
  );
}

/** ISO week of a date in the business's time zone, e.g. "2026-W49" (digest dedupe). */
export function isoWeek(now: Date, timeZone: string): string {
  const local = new Date(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now) + 'T00:00:00Z');
  const day = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(local.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((local.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${local.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * `notify.review_digest` per tenant (§11.16 step 4): owners get a weekly email when visits have been
 * pending review for 7 days or more — only while notifications are part of the plan.
 */
export function reviewDigest(deps: NotifyDeps, tenantId: string): Promise<{ owners: number; created: number }> {
  return withTenantTx(deps.db, sys(tenantId), async (tx, now) => {
    const tenant = await tx.selectFrom('tenants').select(['status', 'timezone']).where('id', '=', tenantId).executeTakeFirstOrThrow();
    if (!LIVE.includes(tenant.status) || !hasFeature(await effectiveEntitlements(tx, tenantId, now), 'notifications')) return { owners: 0, created: 0 };
    const old = await tx.selectFrom('visits').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', tenantId).where('review_status', '=', 'pending').where('occurred_at', '<=', new Date(now.getTime() - 7 * 86_400_000)).executeTakeFirstOrThrow();
    if (!old.n) return { owners: 0, created: 0 };
    const owners = await tx
      .selectFrom('v_member_profiles as m')
      .innerJoin('users as u', 'u.id', 'm.user_id')
      .select(['m.user_id', 'u.email', 'u.locale'])
      .where('m.tenant_id', '=', tenantId)
      .where('m.role', '=', 'owner')
      .where('m.status', '=', 'active')
      .execute();
    const week = isoWeek(now, tenant.timezone);
    let created = 0;
    for (const o of owners) {
      const row = await tx
        .insertInto('notifications')
        .values({
          id: uuidv7(),
          tenant_id: tenantId,
          recipient_user_id: o.user_id,
          recipient_type: 'owner',
          channel: 'email',
          template_key: 'review_digest',
          locale: o.locale,
          dedupe_key: `review_digest:${week}:${o.user_id}`,
          status: 'queued',
          destination_hash: destinationHash(deps.tokens, o.email),
          scheduled_for: now,
        })
        .onConflict((oc) => oc.columns(['tenant_id', 'dedupe_key', 'channel']).doNothing())
        .returning('id')
        .executeTakeFirst();
      if (!row) continue;
      created++;
      await deps.jobs?.enqueue(tx, 'notify.send', { tenantId, notificationId: row.id }, { singletonKey: row.id });
    }
    return { owners: owners.length, created };
  });
}

const dateIn = (d: Date, locale: AppLocale, timeZone: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-GB' : 'fr-TN', { dateStyle: 'long', timeZone }).format(d);

type Prepared = { kind: 'send'; to: string; template: TemplateKey; locale: AppLocale; link: string; params: Record<string, string> } | { kind: 'done' };

/** Re-checks a queued message at send time and builds its content; suppresses it when it no longer qualifies. */
async function prepare(deps: NotifyDeps, tx: Tx, n: Row, now: Date): Promise<Prepared> {
  const suppress = async (reason: SuppressionReason): Promise<Prepared> => {
    await tx.updateTable('notifications').set({ status: 'suppressed', suppression_reason: reason }).where('tenant_id', '=', n.tenant_id).where('id', '=', n.id).execute();
    return { kind: 'done' };
  };
  if (now.getTime() - n.created_at.getTime() > MAX_AGE_MS) return suppress('quiet_hours_expired');
  const tenant = await tx.selectFrom('tenants').select(['name', 'slug', 'status', 'settings', 'timezone', 'currency']).where('id', '=', n.tenant_id).executeTakeFirstOrThrow();
  if (!LIVE.includes(tenant.status)) return suppress('tenant_disabled');
  const locale = n.locale as AppLocale;

  if (n.recipient_type === 'owner') {
    const u = await tx.selectFrom('users').select('email').where('id', '=', n.recipient_user_id!).executeTakeFirst();
    if (!u) return suppress('no_address');
    const counts = await tx
      .selectFrom('visits')
      .select([sql<number>`count(*)::int`.as('total'), sql<number>`count(*) filter (where occurred_at <= ${new Date(now.getTime() - 7 * 86_400_000)})::int`.as('old')])
      .where('tenant_id', '=', n.tenant_id)
      .where('review_status', '=', 'pending')
      .executeTakeFirstOrThrow();
    if (!counts.old) return suppress('obsolete');
    return { kind: 'send', to: u.email, template: 'review_digest', locale, link: `${deps.appUrl.replace(/\/$/, '')}/t/${tenant.slug}/visits?tab=review`, params: { business: tenant.name, count: String(counts.total), old: String(counts.old) } };
  }

  // Customer message: consent, entitlement and setting again (they may have changed since queueing).
  const settings = readSettings(tenant.settings);
  const kind = n.template_key as 'reward_unlocked' | 'reward_expiring';
  const toggles = kind === 'reward_unlocked' ? settings.notifications.rewardUnlocked : settings.notifications.rewardExpiring;
  if (!toggles[n.channel as Channel]) return suppress('tenant_disabled');
  if (!hasFeature(await effectiveEntitlements(tx, n.tenant_id, now), 'notifications')) return suppress('not_entitled');
  const c = await tx
    .selectFrom('customers')
    .select(['status', 'email', 'first_name', 'marketing_consent_at', 'marketing_channels'])
    .where('tenant_id', '=', n.tenant_id)
    .where('id', '=', n.customer_id!)
    .executeTakeFirstOrThrow();
  if (c.status !== 'active' || !c.marketing_consent_at || !c.marketing_channels.includes(n.channel)) return suppress('no_consent');
  if (!c.email) return suppress('no_address');
  const rewardId = n.dedupe_key.split(':')[1]!;
  const r = await tx.selectFrom('rewards').select(['status', 'reward_type', 'name', 'discount_bp', 'amount_minor', 'currency', 'expires_at']).where('tenant_id', '=', n.tenant_id).where('id', '=', rewardId).executeTakeFirst();
  // A reward already used, expired or cancelled needs no message.
  if (!r || r.status !== 'available' || (r.expires_at && r.expires_at <= now)) return suppress('obsolete');
  const reward = formatReward({ type: r.reward_type as 'custom', name: r.name, discountBp: r.discount_bp, amountMinor: r.amount_minor === null ? null : Number(r.amount_minor) }, locale, r.currency ?? tenant.currency);
  const date = r.expires_at ? dateIn(r.expires_at, locale, tenant.timezone) : '';
  return {
    kind: 'send',
    to: c.email,
    template: kind,
    locale,
    link: `${deps.cardAppUrl.replace(/\/$/, '')}/`,
    params: { business: tenant.name, firstName: c.first_name, reward, date, ...(kind === 'reward_unlocked' ? { untilDate: date } : {}) },
  };
}

/**
 * `notify.send` job: claim (row lock), re-check, send outside the transaction, record the result. On the
 * last attempt a provider failure marks the row `failed`; earlier failures are retried by pg-boss.
 */
export async function sendNotification(deps: NotifyDeps, data: { tenantId: string; notificationId: string }, meta: { final?: boolean } = {}): Promise<'sent' | 'suppressed' | 'skipped' | 'failed'> {
  const prepared = await withTenantTx(deps.db, sys(data.tenantId), async (tx, now) => {
    const n = await tx.selectFrom('notifications').selectAll().where('tenant_id', '=', data.tenantId).where('id', '=', data.notificationId).forUpdate().executeTakeFirst();
    if (!n || n.status !== 'queued') return null;
    return prepare(deps, tx, n, now);
  });
  if (!prepared) return 'skipped';
  if (prepared.kind === 'done') return 'suppressed';
  try {
    await deps.email.send({ to: prepared.to, template: prepared.template, locale: prepared.locale, link: prepared.link, params: prepared.params });
  } catch (err) {
    const error = (err as Error).message.slice(0, 500);
    if (!meta.final) {
      await withTenantTx(deps.db, sys(data.tenantId), (tx) => tx.updateTable('notifications').set({ error }).where('tenant_id', '=', data.tenantId).where('id', '=', data.notificationId).execute());
      throw err;
    }
    await withTenantTx(deps.db, sys(data.tenantId), (tx) => tx.updateTable('notifications').set({ status: 'failed', error }).where('tenant_id', '=', data.tenantId).where('id', '=', data.notificationId).execute());
    deps.logger?.error({ tenantId: data.tenantId, notificationId: data.notificationId, error }, 'notification failed');
    return 'failed';
  }
  await withTenantTx(deps.db, sys(data.tenantId), (tx, now) =>
    tx.updateTable('notifications').set({ status: 'sent', sent_at: now, error: null }).where('tenant_id', '=', data.tenantId).where('id', '=', data.notificationId).where('status', '=', 'queued').execute(),
  );
  return 'sent';
}

/** Cron fan-out: tenant ids only, through a definer function. */
export async function notificationTenants(db: Kysely<Database>, kind: 'reward_expiring' | 'review_digest'): Promise<string[]> {
  const { rows } = await sql<{ tenant_id: string }>`select tenant_id from notification_tenants(${kind})`.execute(db);
  return rows.map((r) => r.tenant_id);
}
