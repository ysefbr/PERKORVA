import pg from 'pg';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { CaptureEmailSender } from '../../src/core/email/email.js';
import { notificationTenants, rewardExpiringReminders, rewardUnlocked, reviewDigest, sendNotification, type NotifyDeps } from '../../src/modules/notifications/index.js';
import { TEST_DB } from './env.js';
import { APP_ORIGIN, call, CARD_APP_URL, idemKey, tenantApp, TOKEN_KEYS, uniquePhone, type TestApp } from './helpers.js';
import { loyaltyBusiness, perVisit, visit, type Biz } from './loyalty-helpers.js';

/** Phase 12 §16: consent, entitlement, tenant setting, quiet hours, dedupe; suppressions recorded. */
let t: TestApp;
let deps: NotifyDeps;
let outbox: CaptureEmailSender;
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const SUPER = TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`);

/** Test fixtures only. `noTriggers` back-dates immutable visit facts (session_replication_role). */
async function asSuper(text: string, values: unknown[] = [], noTriggers = false) {
  const c = new pg.Client({ connectionString: SUPER });
  await c.connect();
  try {
    // eslint-disable-next-line no-restricted-syntax -- dedicated superuser fixture connection, closed below; never the app pool
    if (noTriggers) await c.query('set session_replication_role = replica');
    return (await c.query(text, values)).rows;
  } finally {
    await c.end();
  }
}

beforeAll(() => {
  t = tenantApp();
  outbox = new CaptureEmailSender();
  deps = { db: t.handle.db, email: outbox, tokens: TOKEN_KEYS, cardAppUrl: CARD_APP_URL, appUrl: APP_ORIGIN, jobs: t.billing.jobs! };
});
afterAll(() => t.handle.close());

const ON = { email: true, sms: false, whatsapp: false };
const OFF = { email: false, sms: false, whatsapp: false };
async function business(plan = 'pro', notifications = { rewardUnlocked: ON, rewardExpiring: ON }) {
  const b = await loyaltyBusiness(t, { plan, rules: perVisit({ requiredPoints: 2 }) });
  const res = await call(t.app, 'patch', `/api/v1/t/${b.slug}`, b.u).send({ settings: { notifications } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return b;
}
async function customer(b: Biz, opts: { email?: string | null; consent?: string[] | null } = {}) {
  const email = opts.email === undefined ? `c${Math.random().toString(36).slice(2, 8)}@example.com` : opts.email;
  const consent = opts.consent === undefined ? ['email'] : opts.consent;
  const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u)
    .set('Idempotency-Key', idemKey())
    .send({ firstName: 'Sami', phone: uniquePhone(), ...(email ? { email } : {}), marketingConsent: consent ? { granted: true, channels: consent } : { granted: false } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { id: res.body.customer.id as string, email };
}
/** Two visits complete the cycle: one reward. */
async function earnReward(b: Biz, customerId: string) {
  await visit(t, b, customerId);
  await visit(t, b, customerId);
  return withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => (await tx.selectFrom('rewards').select('id').where('customer_id', '=', customerId).orderBy('issued_at', 'desc').executeTakeFirstOrThrow()).id);
}
const rowsOf = (tenantId: string, customerId?: string) =>
  withTenantTx(t.handle.db, sys(tenantId), (tx) => {
    let q = tx.selectFrom('notifications').selectAll().where('tenant_id', '=', tenantId);
    if (customerId) q = q.where('customer_id', '=', customerId);
    return q.orderBy('created_at').execute();
  });
async function queued(name: string, filter: Record<string, string>) {
  const { rows } = await sql<{ id: string; data: Record<string, string>; start_after: Date }>`
    select id, data, start_after from pgboss.job where name = ${name} and state = 'created' and data @> ${JSON.stringify(filter)}::jsonb`.execute(t.handle.db);
  return rows;
}
const drop = (name: string, tenantId: string) => sql`delete from pgboss.job where name = ${name} and state = 'created' and data->>'tenantId' = ${tenantId}`.execute(t.handle.db);
/** Daytime in the business's zone so quiet hours do not defer the test messages. */
const daytimeZone = () => {
  const o = ((12 - new Date().getUTCHours() + 36) % 24) - 12; // local noon, offset in −12…+11
  return o === 0 ? 'Etc/UTC' : `Etc/GMT${o > 0 ? '-' : '+'}${Math.abs(o)}`; // Etc/GMT-3 = UTC+3
};
const setZone = (tenantId: string, tz: string) => asSuper('update tenants set timezone = $1 where id = $2', [tz, tenantId]);

describe('reward unlocked (§16 pipeline)', () => {
  it('visit → signal → queued row → email with opt-out; dedupe; consent recorded at send', async () => {
    const b = await business();
    await setZone(b.tenantId, daytimeZone());
    const c = await customer(b);
    const rewardId = await earnReward(b, c.id);
    expect(await queued('notify.reward_unlocked', { rewardId })).toHaveLength(1);
    await drop('notify.reward_unlocked', b.tenantId);

    const created = await rewardUnlocked(deps, { tenantId: b.tenantId, rewardId });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ status: 'queued', channel: 'email', template_key: 'reward_unlocked', dedupe_key: `reward_unlocked:${rewardId}`, recipient_type: 'customer' });
    expect(created[0]!.destination_hash).toBeInstanceOf(Buffer);
    expect(JSON.stringify(created[0])).not.toContain(c.email!); // only a hash of the address
    expect(await rewardUnlocked(deps, { tenantId: b.tenantId, rewardId })).toEqual([]); // dedupe
    const send = await queued('notify.send', { notificationId: created[0]!.id });
    expect(send).toHaveLength(1);
    await drop('notify.send', b.tenantId);

    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: created[0]!.id })).toBe('sent');
    const mail = outbox.lastTo(c.email!)!;
    expect(mail).toMatchObject({ template: 'reward_unlocked', locale: 'fr', link: `${CARD_APP_URL}/`, params: { business: expect.any(String), firstName: 'Sami', reward: 'Free wash' } });
    expect((await rowsOf(b.tenantId, c.id))[0]).toMatchObject({ status: 'sent' });
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: created[0]!.id })).toBe('skipped'); // already sent
  });

  it('records every suppression with its reason: no consent, no address, not entitled, tenant disabled', async () => {
    const b = await business();
    await setZone(b.tenantId, daytimeZone());
    const noConsent = await customer(b, { consent: null });
    const smsOnly = await customer(b, { consent: ['sms'] });
    const noEmail = await customer(b, { email: null, consent: ['email'] });
    for (const c of [noConsent, smsOnly, noEmail]) await rewardUnlocked(deps, { tenantId: b.tenantId, rewardId: await earnReward(b, c.id) });
    expect((await rowsOf(b.tenantId, noConsent.id)).map((r) => [r.status, r.suppression_reason])).toEqual([['suppressed', 'no_consent']]);
    expect((await rowsOf(b.tenantId, smsOnly.id)).map((r) => r.suppression_reason)).toEqual(['no_consent']);
    expect((await rowsOf(b.tenantId, noEmail.id)).map((r) => r.suppression_reason)).toEqual(['no_address']);

    const starter = await business('starter');
    const sc = await customer(starter);
    await rewardUnlocked(deps, { tenantId: starter.tenantId, rewardId: await earnReward(starter, sc.id) });
    expect((await rowsOf(starter.tenantId, sc.id)).map((r) => r.suppression_reason)).toEqual(['not_entitled']);

    // Setting off: the loyalty signal is not even sent.
    const off = await business('pro', { rewardUnlocked: OFF, rewardExpiring: OFF });
    const oc = await customer(off);
    const rid = await earnReward(off, oc.id);
    expect(await queued('notify.reward_unlocked', { rewardId: rid })).toHaveLength(0);
    // …and if the job runs anyway (setting turned off since), the row says why.
    await rewardUnlocked(deps, { tenantId: off.tenantId, rewardId: rid });
    expect((await rowsOf(off.tenantId, oc.id)).map((r) => r.suppression_reason)).toEqual(['tenant_disabled']);
    for (const x of [b, starter, off]) await drop('notify.reward_unlocked', x.tenantId);
  });

  it('re-checks at send time: consent withdrawn, reward redeemed, message older than 24 h', async () => {
    const b = await business();
    await setZone(b.tenantId, daytimeZone());
    const cs = [await customer(b), await customer(b), await customer(b)];
    const ids: string[] = [];
    for (const c of cs) ids.push((await rewardUnlocked(deps, { tenantId: b.tenantId, rewardId: await earnReward(b, c.id) }))[0]!.id);
    // 1. the customer withdraws consent on the card
    await asSuper('update customers set marketing_consent_at = null, marketing_channels = $1 where id = $2', ['{}', cs[0]!.id]);
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: ids[0]! })).toBe('suppressed');
    // 2. the reward was used before the message left
    const rw = (await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('rewards').select('id').where('customer_id', '=', cs[1]!.id).executeTakeFirstOrThrow())).id;
    expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/rewards/${rw}/redeem`, b.u).set('Idempotency-Key', idemKey()).send({ branchId: b.branchId })).status).toBe(200);
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: ids[1]! })).toBe('suppressed');
    // 3. stuck for more than a day
    await asSuper(`update notifications set created_at = now() - interval '25 hours' where id = $1`, [ids[2]]);
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: ids[2]! })).toBe('suppressed');
    const rows = await rowsOf(b.tenantId);
    expect(ids.map((id) => rows.find((r) => r.id === id)!.suppression_reason)).toEqual(['no_consent', 'obsolete', 'quiet_hours_expired']);
    expect(outbox.sent.filter((m) => cs.some((c) => c.email === m.to))).toHaveLength(0);
    await drop('notify.send', b.tenantId);
    await drop('notify.reward_unlocked', b.tenantId);
  });

  it('quiet hours: a message at night waits for 09:00 business time', async () => {
    const b = await business();
    const o = ((23 - new Date().getUTCHours() + 36) % 24) - 12; // local 23:xx, offset in −12…+11
    const zone = o === 0 ? 'Etc/UTC' : `Etc/GMT${o > 0 ? '-' : '+'}${Math.abs(o)}`; // Etc/GMT-3 = UTC+3
    await setZone(b.tenantId, zone);
    const c = await customer(b);
    const [row] = await rewardUnlocked(deps, { tenantId: b.tenantId, rewardId: await earnReward(b, c.id) });
    const waitHours = (row!.scheduled_for.getTime() - Date.now()) / 3_600_000;
    expect(waitHours).toBeGreaterThan(9);
    expect(waitHours).toBeLessThanOrEqual(10);
    const [job] = await queued('notify.send', { notificationId: row!.id });
    expect(Math.abs(job!.start_after.getTime() - row!.scheduled_for.getTime())).toBeLessThan(5_000);
    await drop('notify.send', b.tenantId);
    await drop('notify.reward_unlocked', b.tenantId);
  });
});

describe('reward expiring reminders (§11.13)', () => {
  it('rewards expiring within 7 days get one reminder each; the cron fan-out finds the tenant', async () => {
    const b = await business();
    await setZone(b.tenantId, daytimeZone());
    const c = await customer(b);
    const rid = await earnReward(b, c.id);
    await drop('notify.reward_unlocked', b.tenantId);
    await asSuper(`update rewards set expires_at = now() + interval '3 days' where id = $1`, [rid]);
    expect(await notificationTenants(t.handle.db, 'reward_expiring')).toContain(b.tenantId);
    expect(await rewardExpiringReminders(deps, b.tenantId)).toEqual({ rewards: 1, created: 1 });
    expect(await rewardExpiringReminders(deps, b.tenantId)).toEqual({ rewards: 1, created: 0 }); // once per reward
    const row = (await rowsOf(b.tenantId, c.id)).find((r) => r.template_key === 'reward_expiring')!;
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: row.id })).toBe('sent');
    expect(outbox.lastTo(c.email!)).toMatchObject({ template: 'reward_expiring', params: { date: expect.stringMatching(/\d/) } });
    await drop('notify.send', b.tenantId);
  });
});

describe('weekly owner digest (§11.16)', () => {
  it('owners get one email per week when visits wait for review 7 days or more', async () => {
    const b = await business();
    const c = await customer(b, { consent: null });
    await visit(t, b, c.id);
    expect(await reviewDigest(deps, b.tenantId)).toEqual({ owners: 0, created: 0 }); // nothing pending
    await asSuper(`update visits set review_status = 'pending', review_flags = '{amount_increased}', occurred_at = now() - interval '8 days' where tenant_id = $1`, [b.tenantId], true);
    expect(await notificationTenants(t.handle.db, 'review_digest')).toContain(b.tenantId);
    expect(await reviewDigest(deps, b.tenantId)).toEqual({ owners: 1, created: 1 });
    expect(await reviewDigest(deps, b.tenantId)).toEqual({ owners: 1, created: 0 }); // same week
    const row = (await rowsOf(b.tenantId)).find((r) => r.template_key === 'review_digest')!;
    expect(row).toMatchObject({ recipient_type: 'owner', customer_id: null, status: 'queued' });
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: row.id })).toBe('sent');
    const mail = outbox.sent.at(-1)!;
    expect(mail).toMatchObject({ template: 'review_digest', link: `${APP_ORIGIN}/t/${b.slug}/visits?tab=review`, params: { count: '1', old: '1' } });
    // Starter has no notifications: no digest.
    const s = await business('starter');
    const sc = await customer(s, { consent: null });
    await visit(t, s, sc.id);
    await asSuper(`update visits set review_status = 'pending', review_flags = '{amount_increased}', occurred_at = now() - interval '8 days' where tenant_id = $1`, [s.tenantId], true);
    expect(await reviewDigest(deps, s.tenantId)).toEqual({ owners: 0, created: 0 });
    await drop('notify.send', b.tenantId);
  });
});

describe('anonymization (§13.6)', () => {
  it('clears notification destinations; queued messages are then not sent', async () => {
    const b = await business();
    await setZone(b.tenantId, daytimeZone());
    const c = await customer(b);
    const [row] = await rewardUnlocked(deps, { tenantId: b.tenantId, rewardId: await earnReward(b, c.id) });
    const u = b.u;
    await call(t.app, 'post', '/api/v1/auth/reauthenticate', u).send({ password: 'correct-horse-battery-42' });
    const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/${c.id}/anonymize`, u).send({ confirmFirstName: 'Sami' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await rowsOf(b.tenantId, c.id))[0]!.destination_hash).toBeNull();
    expect(await sendNotification(deps, { tenantId: b.tenantId, notificationId: row!.id })).toBe('suppressed');
    expect((await rowsOf(b.tenantId, c.id))[0]!.suppression_reason).toBe('no_consent');
    await drop('notify.send', b.tenantId);
    await drop('notify.reward_unlocked', b.tenantId);
  });
});
