import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EmailSender } from '../../src/core/email/email.js';
import { renderEmail, setLegalSiteUrl } from '../../src/core/email/templates.js';
import { sendContact } from '../../src/modules/contact/index.js';
import { CAPTCHA_OK, CARD_APP_URL, CONTACT_INBOX, SITE_ORIGIN, tenantApp, uniqueIp, type TestApp } from './helpers.js';

/** P15.4 POST /api/v1/public/contact (P15.9 API tests). */
let t: TestApp;
beforeAll(() => {
  t = tenantApp();
});
afterAll(() => t.handle.close());

const body = (over: Record<string, unknown> = {}) => ({
  name: 'Amel Ben Salah',
  businessName: 'Salon Amel',
  categoryCode: 'hair_beauty_salon',
  phone: '+21698765432',
  email: 'amel@example.com',
  message: 'Bonjour, je voudrais une démonstration.',
  locale: 'fr',
  turnstileToken: CAPTCHA_OK,
  ...over,
});
const post = (b: object, ip = uniqueIp(), origin = SITE_ORIGIN) => request(t.app).post('/api/v1/public/contact').set('Origin', origin).set('X-Forwarded-For', ip).send(b);

describe('public contact form', () => {
  it('sends one email to the sales inbox with Reply-To set to the visitor; 202', async () => {
    const res = await post(body());
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ status: 'accepted' });
    expect(res.headers['access-control-allow-origin']).toBe(SITE_ORIGIN);
    const mail = t.email.lastTo(CONTACT_INBOX)!;
    expect(mail).toMatchObject({ template: 'contact_request', replyTo: 'amel@example.com', params: { businessName: 'Salon Amel', phone: '+21698765432', category: 'hair_beauty_salon' } });
    expect(renderEmail('contact_request', 'fr', '', mail.params).text).toContain('je voudrais une démonstration');
  });

  it('validates every field and refuses unknown ones', async () => {
    for (const bad of [{ email: 'nope' }, { message: 'x'.repeat(2001) }, { phone: '12' }, { locale: 'de' }, { extra: 1 }, { name: '' }]) {
      const res = await post(body(bad));
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('refuses a failed Turnstile check without sending anything', async () => {
    const before = t.email.sent.length;
    const res = await post(body({ turnstileToken: 'robot' }));
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', errors: [{ path: 'turnstileToken', code: 'captcha_failed' }] });
    expect(t.email.sent.length).toBe(before);
  });

  it('limits each IP to 5 requests per hour', async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 5; i++) expect((await post(body(), ip)).status).toBe(202);
    const sixth = await post(body(), ip);
    expect(sixth.status).toBe(429);
    expect(sixth.body.code).toBe('RATE_LIMITED');
  });

  it('allows non-credentialed CORS for the website origin on this route only', async () => {
    const pre = await request(t.app).options('/api/v1/public/contact').set('Origin', SITE_ORIGIN).set('Access-Control-Request-Method', 'POST');
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-origin']).toBe(SITE_ORIGIN);
    expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
    const other = await post(body(), uniqueIp(), new URL(CARD_APP_URL).origin);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    const card = await request(t.app).options('/api/v1/public/card').set('Origin', SITE_ORIGIN).set('Access-Control-Request-Method', 'GET');
    expect(card.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers 503 CONTACT_UNAVAILABLE without an inbox or when the provider fails', async () => {
    const failing: EmailSender = { send: async () => Promise.reject(new Error('provider down')) };
    const deps = { db: t.handle.db, captcha: { verify: async () => true }, siteOrigin: SITE_ORIGIN };
    const parsed = { ...body(), locale: 'fr' as const };
    expect(await sendContact({ ...deps, email: failing, inbox: CONTACT_INBOX }, parsed, null)).toMatchObject({ kind: 'rejected', status: 503, code: 'CONTACT_UNAVAILABLE' });
    expect(await sendContact({ ...deps, email: failing, inbox: null }, parsed, null)).toMatchObject({ kind: 'rejected', status: 503, code: 'CONTACT_UNAVAILABLE' });
  });
});

describe('legal links in emails (P15.3)', () => {
  it('adds the privacy link of the website to every footer once the site URL is set', () => {
    expect(renderEmail('password_reset', 'en', 'https://app/x').text).not.toContain('/legal/privacy');
    setLegalSiteUrl('https://example.tn/');
    try {
      expect(renderEmail('password_reset', 'en', 'https://app/x').text).toContain('Privacy: https://example.tn/en/legal/privacy');
      expect(renderEmail('reward_unlocked', 'ar', 'https://card/x', { business: 'B', firstName: 'A', reward: 'R' }).text).toContain('https://example.tn/ar/legal/privacy');
    } finally {
      setLegalSiteUrl(null);
    }
  });
});
