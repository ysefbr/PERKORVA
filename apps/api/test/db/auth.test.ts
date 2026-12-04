import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentTotp } from '../../src/core/auth/totp.js';
import { createDb } from '../../src/core/db/pool.js';
import { bootstrapPlatformAdmin } from '../../src/platform-admin/bootstrap.js';
import { TEST_DB } from './env.js';
import {
  ADMIN_ORIGIN,
  APP_ORIGIN,
  cookieValue,
  KEY,
  loginStaff,
  platformApp,
  post,
  registerVerified,
  STRONG_PASSWORD,
  tenantApp,
  tokenFromLink,
  uniqueEmail,
  uniqueIp,
  type TestApp,
  freshTotp,
} from './helpers.js';

let t: TestApp;
let p: TestApp;
let owner: pg.Client;

beforeAll(async () => {
  t = tenantApp();
  p = platformApp();
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
});

afterAll(async () => {
  await t.handle.close();
  await p.handle.close();
  await owner.end();
});

describe('registration and verification (§19.3)', () => {
  it('registers, emails a fragment-token link, verifies, and logs in', async () => {
    const email = uniqueEmail();
    await post(t.app, '/api/v1/auth/register', APP_ORIGIN).send({ email, password: STRONG_PASSWORD, fullName: 'Amel' }).expect(202);
    const msg = t.email.lastTo(email)!;
    expect(msg.template).toBe('email_verify');
    expect(msg.link).toMatch(/^https:\/\/app\.test\.invalid\/verify-email#token=[A-Za-z0-9_-]{43}$/);

    const before = await loginStaff(t, email);
    expect(before.res.status).toBe(403);
    expect(before.res.body.code).toBe('EMAIL_NOT_VERIFIED');

    await post(t.app, '/api/v1/auth/verify-email', APP_ORIGIN).send({ token: tokenFromLink(msg.link) }).expect(204);
    await post(t.app, '/api/v1/auth/verify-email', APP_ORIGIN).send({ token: tokenFromLink(msg.link) }).expect(400);

    const { res } = await loginStaff(t, email);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email, fullName: 'Amel', emailVerified: true, mfaEnabled: false });
    expect(res.body.memberships).toEqual([]);
  });

  it('does not reveal existing emails and sends no second email', async () => {
    const email = await registerVerified(t);
    const count = t.email.sent.length;
    await post(t.app, '/api/v1/auth/register', APP_ORIGIN).send({ email, password: STRONG_PASSWORD, fullName: 'X' }).expect(202);
    expect(t.email.sent.length).toBe(count);
  });

  it('rejects weak or breached passwords with field errors', async () => {
    const res = await post(t.app, '/api/v1/auth/register', APP_ORIGIN).send({ email: uniqueEmail(), password: 'password123', fullName: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({ path: 'password', code: 'breached' });
    const short = await post(t.app, '/api/v1/auth/register', APP_ORIGIN).send({ email: uniqueEmail(), password: 'short', fullName: 'X' });
    expect(short.body.errors[0].code).toBe('too_short');
  });

  it('rate-limits registration per IP (5/h) with Retry-After', async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 5; i++) {
      await post(t.app, '/api/v1/auth/register', APP_ORIGIN, { ip }).send({ email: uniqueEmail(), password: STRONG_PASSWORD, fullName: 'R' }).expect(202);
    }
    const res = await post(t.app, '/api/v1/auth/register', APP_ORIGIN, { ip }).send({ email: uniqueEmail(), password: STRONG_PASSWORD, fullName: 'R' });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('sessions, cookies, CSRF and Origin (§4.2–§4.3)', () => {
  it('sets a host-only __Host- cookie with Secure, HttpOnly, SameSite=Strict and no Domain', async () => {
    const email = await registerVerified(t);
    const { res } = await loginStaff(t, email);
    const raw = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(raw).toMatch(/^__Host-lp_staff=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    expect(raw).not.toMatch(/Domain=/i);
  });

  it('rejects state-changing requests without the exact Origin', async () => {
    const res = await request(t.app).post('/api/v1/auth/login').send({ email: uniqueEmail(), password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_REJECTED');
    const wrong = await post(t.app, '/api/v1/auth/login', 'https://card.test.invalid').send({ email: uniqueEmail(), password: 'x' });
    expect(wrong.body.code).toBe('CSRF_REJECTED');
  });

  it('requires the CSRF token for session-authenticated writes; /me re-issues it', async () => {
    const email = await registerVerified(t);
    const { cookie, csrf } = await loginStaff(t, email);
    const me = await request(t.app).get('/api/v1/auth/me').set('Cookie', cookie!);
    expect(me.status).toBe(200);
    expect(me.body.csrfToken).toBe(csrf);

    const noToken = await post(t.app, '/api/v1/auth/logout', APP_ORIGIN, { cookie: cookie! });
    expect(noToken.status).toBe(403);
    expect(noToken.body.code).toBe('CSRF_REJECTED');
    const badToken = await post(t.app, '/api/v1/auth/logout', APP_ORIGIN, { cookie: cookie!, csrf: 'x'.repeat(43) });
    expect(badToken.status).toBe(403);

    const out = await post(t.app, '/api/v1/auth/logout', APP_ORIGIN, { cookie: cookie!, csrf: csrf! });
    expect(out.status).toBe(204);
    expect(cookieValue(out, '__Host-lp_staff')).toBe('');
    await request(t.app).get('/api/v1/auth/me').set('Cookie', cookie!).expect(401);
  });

  it('answers CORS preflight only for the app origin', async () => {
    const ok = await request(t.app).options('/api/v1/auth/login').set('Origin', APP_ORIGIN);
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe(APP_ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const other = await request(t.app).options('/api/v1/auth/login').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('expires idle sessions', async () => {
    const email = await registerVerified(t);
    const { cookie } = await loginStaff(t, email);
    await owner.query(
      `update sessions set idle_expires_at = now() - interval '1 second'
       where user_id = (select id from users where email = $1)`,
      [email],
    );
    await request(t.app).get('/api/v1/auth/me').set('Cookie', cookie!).expect(401);
  });

  it('lists and revokes own sessions', async () => {
    const email = await registerVerified(t);
    const a = await loginStaff(t, email);
    const b = await loginStaff(t, email);
    const list = await request(t.app).get('/api/v1/auth/sessions').set('Cookie', a.cookie!);
    expect(list.body.items).toHaveLength(2);
    const other = list.body.items.find((s: { current: boolean }) => !s.current);
    await request(t.app)
      .delete(`/api/v1/auth/sessions/${other.id}`)
      .set('Origin', APP_ORIGIN)
      .set('Cookie', a.cookie!)
      .set('X-CSRF-Token', a.csrf!)
      .expect(204);
    await request(t.app).get('/api/v1/auth/me').set('Cookie', b.cookie!).expect(401);
  });
});

describe('lockout and password reset (§4.5)', () => {
  it('locks the account after 5 failures and reports 423', async () => {
    const email = await registerVerified(t);
    for (let i = 0; i < 5; i++) {
      const r = await loginStaff(t, email, 'wrong-password-123');
      expect(r.res.body.code).toBe('INVALID_CREDENTIALS');
    }
    const locked = await loginStaff(t, email);
    expect(locked.res.status).toBe(423);
    expect(locked.res.body.code).toBe('ACCOUNT_LOCKED');
    const { rows } = await owner.query(
      `select count(*)::int as n from auth_events e join users u on u.id = e.user_id where u.email = $1 and e.event = 'lockout'`,
      [email],
    );
    expect(rows[0].n).toBe(1);
  });

  it('uses the same response for unknown emails', async () => {
    const r = await loginStaff(t, uniqueEmail(), 'whatever-password');
    expect(r.res.status).toBe(401);
    expect(r.res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('resets the password with a single-use token and revokes all sessions', async () => {
    const email = await registerVerified(t);
    const session = await loginStaff(t, email);
    await post(t.app, '/api/v1/auth/password/forgot', APP_ORIGIN).send({ email }).expect(202);
    const link = t.email.lastTo(email)!.link;
    expect(link).toContain('/reset-password#token=');
    const newPassword = 'another-strong-pass-77';
    await post(t.app, '/api/v1/auth/password/reset', APP_ORIGIN).send({ token: tokenFromLink(link), password: newPassword }).expect(204);
    await post(t.app, '/api/v1/auth/password/reset', APP_ORIGIN).send({ token: tokenFromLink(link), password: newPassword }).expect(400);
    await request(t.app).get('/api/v1/auth/me').set('Cookie', session.cookie!).expect(401);
    expect((await loginStaff(t, email)).res.status).toBe(401);
    expect((await loginStaff(t, email, newPassword)).res.status).toBe(200);
  });

  it('forgot-password never reveals whether an email exists', async () => {
    const res = await post(t.app, '/api/v1/auth/password/forgot', APP_ORIGIN).send({ email: uniqueEmail() });
    expect(res.status).toBe(202);
  });
});

describe('MFA (TOTP + recovery codes) and re-authentication', () => {
  it('enrolls TOTP, then requires it at login; recovery codes are single-use', async () => {
    const email = await registerVerified(t);
    const s1 = await loginStaff(t, email);
    const setup = await post(t.app, '/api/v1/auth/mfa/setup', APP_ORIGIN, { cookie: s1.cookie!, csrf: s1.csrf! });
    expect(setup.status).toBe(200);
    const secret = setup.body.secret as string;
    expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);

    const bad = await post(t.app, '/api/v1/auth/mfa/enable', APP_ORIGIN, { cookie: s1.cookie!, csrf: s1.csrf! }).send({ secret, code: '000000' });
    expect(bad.body.code).toBe('INVALID_MFA_CODE');
    const enrolCode = currentTotp(secret);
    const enabled = await post(t.app, '/api/v1/auth/mfa/enable', APP_ORIGIN, { cookie: s1.cookie!, csrf: s1.csrf! }).send({
      secret,
      code: enrolCode,
    });
    expect(enabled.status).toBe(200);
    const codes = enabled.body.recoveryCodes as string[];
    expect(codes).toHaveLength(10);

    expect((await loginStaff(t, email)).res.body.code).toBe('MFA_REQUIRED');
    expect((await loginStaff(t, email, STRONG_PASSWORD, '123456')).res.body.code).toBe('INVALID_MFA_CODE');
    // Replay protection (ADR 0016): the enrolment code cannot be used again, nor can a login code.
    expect((await loginStaff(t, email, STRONG_PASSWORD, enrolCode)).res.body.code).toBe('INVALID_MFA_CODE');
    const userId = (await owner.query(`select id from users where email = $1`, [email])).rows[0].id as string;
    const code = await freshTotp(userId, secret);
    expect((await loginStaff(t, email, STRONG_PASSWORD, code)).res.status).toBe(200);
    expect((await loginStaff(t, email, STRONG_PASSWORD, code)).res.body.code).toBe('INVALID_MFA_CODE');
    expect((await loginStaff(t, email, STRONG_PASSWORD, codes[0])).res.status).toBe(200);
    expect((await loginStaff(t, email, STRONG_PASSWORD, codes[0])).res.body.code).toBe('INVALID_MFA_CODE');

    const { rows } = await owner.query(`select mfa_totp_secret_enc, cardinality(mfa_recovery_code_hashes) as n from users where email = $1`, [email]);
    expect(rows[0].n).toBe(9);
    expect(Buffer.from(rows[0].mfa_totp_secret_enc).includes(Buffer.from(secret))).toBe(false); // encrypted at rest
  });

  it('requires recent re-authentication to disable MFA', async () => {
    const email = await registerVerified(t);
    const s = await loginStaff(t, email);
    const setup = await post(t.app, '/api/v1/auth/mfa/setup', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! });
    const secret = setup.body.secret as string;
    await post(t.app, '/api/v1/auth/mfa/enable', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! }).send({ secret, code: currentTotp(secret) }).expect(200);

    await owner.query(`update sessions set reauthenticated_at = now() - interval '11 minutes' where user_id = (select id from users where email = $1)`, [email]);
    const stale = await post(t.app, '/api/v1/auth/mfa/disable', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! }).send({
      password: STRONG_PASSWORD,
      code: currentTotp(secret),
    });
    expect(stale.body.code).toBe('REAUTH_REQUIRED');

    const userId = (await owner.query(`select id from users where email = $1`, [email])).rows[0].id as string;
    await post(t.app, '/api/v1/auth/reauthenticate', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! })
      .send({ password: STRONG_PASSWORD, totp: await freshTotp(userId, secret) })
      .expect(204);
    await post(t.app, '/api/v1/auth/mfa/disable', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! })
      .send({ password: STRONG_PASSWORD, code: await freshTotp(userId, secret) })
      .expect(204);
    expect((await loginStaff(t, email)).res.status).toBe(200);
  });
});

describe('platform surface (admin-api, §4.1, §4.5)', () => {
  let adminEmail: string;
  let adminId: string;
  let totpSecret: string;

  beforeAll(async () => {
    const ownerDb = createDb(TEST_DB.owner, { max: 1 });
    adminEmail = uniqueEmail();
    const r = await bootstrapPlatformAdmin(ownerDb.db, {
      email: adminEmail,
      fullName: 'Root Admin',
      password: STRONG_PASSWORD,
      role: 'super_admin',
      mfaKey: KEY,
      mfaKeyVersion: 1,
    });
    totpSecret = r.totpSecret;
    adminId = r.userId;
    await ownerDb.close();
  });

  const platformLogin = (email: string, totp: string) =>
    post(p.app, '/api/v1/platform/auth/login', ADMIN_ORIGIN).send({ email, password: STRONG_PASSWORD, totp });

  it('logs a platform admin in with password + TOTP and a separate __Host-lp_admin cookie', async () => {
    const res = await platformLogin(adminEmail, await freshTotp(adminId, totpSecret));
    expect(res.status).toBe(200);
    expect(res.body.platformRoles).toEqual(['super_admin']);
    const token = cookieValue(res, '__Host-lp_admin');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const me = await request(p.app).get('/api/v1/platform/auth/me').set('Cookie', `__Host-lp_admin=${token}`);
    expect(me.body.platformRoles).toEqual(['super_admin']);
  });

  it('requires the TOTP field and rejects wrong codes uniformly', async () => {
    const missing = await post(p.app, '/api/v1/platform/auth/login', ADMIN_ORIGIN).send({ email: adminEmail, password: STRONG_PASSWORD });
    expect(missing.status).toBe(400);
    expect((await platformLogin(adminEmail, '000000')).body.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses users without a platform role (uniform INVALID_CREDENTIALS)', async () => {
    const staff = await registerVerified(t);
    const res = await post(p.app, '/api/v1/platform/auth/login', ADMIN_ORIGIN).send({ email: staff, password: STRONG_PASSWORD, totp: '123456' });
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('never accepts a staff session on admin-api, nor a platform session on the tenant API', async () => {
    const staff = await registerVerified(t);
    const { cookie } = await loginStaff(t, staff);
    const staffToken = cookie!.split('=')[1]!;
    await request(p.app).get('/api/v1/platform/auth/me').set('Cookie', `__Host-lp_admin=${staffToken}`).expect(401);

    const res = await platformLogin(adminEmail, await freshTotp(adminId, totpSecret));
    const adminToken = cookieValue(res, '__Host-lp_admin')!;
    await request(t.app).get('/api/v1/auth/me').set('Cookie', `__Host-lp_staff=${adminToken}`).expect(401);
  });

  it('mounts no tenant routes on the platform surface and vice versa', async () => {
    await request(p.app).get('/api/v1/auth/me').expect(404);
    await request(t.app).get('/api/v1/platform/auth/me').expect(404);
  });

  it('only accepts the admin origin', async () => {
    const res = await post(p.app, '/api/v1/platform/auth/login', APP_ORIGIN).send({ email: adminEmail, password: STRONG_PASSWORD, totp: '123456' });
    expect(res.body.code).toBe('CSRF_REJECTED');
  });
});
