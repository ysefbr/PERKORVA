import { describe, expect, it } from 'vitest';
import { COPIES, renderEmail, TEMPLATE_KEYS } from '../../src/core/email/templates.js';
import { isoWeek, scheduleOutsideQuietHours } from '../../src/modules/notifications/notifications.service.js';

/** §16: templates per locale, opt-out on customer messages, quiet hours, digest week key. */
describe('email templates', () => {
  it('every template exists in fr, ar and en with a subject, lines and no unreplaced placeholder', () => {
    expect(TEMPLATE_KEYS).toHaveLength(13);
    const params = { business: 'Atlas', firstName: 'Sami', reward: 'Free wash', date: '12 Dec 2026', untilDate: '12 Dec 2026', count: '3', old: '2', invoiceNumber: 'INV-2026-000001', totalMinor: '71210', currency: 'TND', name: 'Amel', businessName: 'Salon', category: '—', phone: '—', email: 'a@b.tn', locale: 'fr', message: 'Bonjour', reason: 'Aucun virement reçu' };
    for (const locale of ['fr', 'ar', 'en'] as const) {
      for (const key of TEMPLATE_KEYS) {
        expect(COPIES[locale][key].subject.length, `${locale} ${key}`).toBeGreaterThan(3);
        const r = renderEmail(key, locale, 'https://x.test/a?b=1&c=2', params);
        expect(r.text, `${locale} ${key}`).not.toMatch(/\{\w+\}/);
        expect(r.subject).not.toMatch(/\{\w+\}/);
        expect(r.html).toContain(`lang="${locale}"`);
      }
    }
    expect(renderEmail('billing_invoice_issued', 'fr', 'l', params).text).toContain('71,210 TND');
    expect(renderEmail('billing_payment_report_rejected', 'en', 'l', params).text).toContain('Reason: Aucun virement reçu');
  });

  it('customer messages say how to stop them; staff messages do not; HTML escapes parameters', () => {
    const unlocked = renderEmail('reward_unlocked', 'en', 'https://card.test/', { business: 'Atlas <Spa>', firstName: 'Sami', reward: 'Free wash', untilDate: '12 Dec 2026' });
    expect(unlocked.subject).toBe('Atlas <Spa>: your reward is ready!');
    expect(unlocked.text).toContain('Show your QR code at the counter to use it before 12 Dec 2026.');
    expect(unlocked.text).toContain('turn off “Offers and news”');
    expect(unlocked.html).toContain('Atlas &lt;Spa&gt;');
    expect(unlocked.html).not.toContain('<Spa>');
    expect(renderEmail('review_digest', 'en', 'l', { business: 'A', count: '3', old: '1' }).text).not.toContain('Offers and news');
    expect(renderEmail('reward_unlocked', 'ar', 'l', { business: 'A', firstName: 'س', reward: 'r' }).html).toContain('dir="rtl"');
  });
});

describe('quiet hours (21:00–09:00 business time)', () => {
  it('sends at once during the day; defers to 09:00 local at night', () => {
    // Africa/Tunis is UTC+1 all year.
    const day = new Date('2026-12-04T10:00:00Z'); // 11:00 Tunis
    expect(scheduleOutsideQuietHours(day, 'Africa/Tunis')).toEqual(day);
    expect(scheduleOutsideQuietHours(new Date('2026-12-04T21:30:00Z'), 'Africa/Tunis').toISOString()).toBe('2026-12-05T08:00:00.000Z'); // 22:30 → 09:00
    expect(scheduleOutsideQuietHours(new Date('2026-12-04T06:15:00Z'), 'Africa/Tunis').toISOString()).toBe('2026-12-04T08:00:00.000Z'); // 07:15 → 09:00
    expect(scheduleOutsideQuietHours(new Date('2026-12-04T20:00:00Z'), 'Africa/Tunis').toISOString()).toBe('2026-12-05T08:00:00.000Z'); // 21:00 exactly
    expect(scheduleOutsideQuietHours(new Date('2026-12-04T08:00:00Z'), 'Africa/Tunis').toISOString()).toBe('2026-12-04T08:00:00.000Z'); // 09:00 exactly
  });
});

describe('digest week', () => {
  it('is the ISO week in the business time zone', () => {
    expect(isoWeek(new Date('2026-12-04T10:00:00Z'), 'Africa/Tunis')).toBe('2026-W49');
    expect(isoWeek(new Date('2026-01-01T10:00:00Z'), 'Africa/Tunis')).toBe('2026-W01');
    expect(isoWeek(new Date('2027-01-01T10:00:00Z'), 'Africa/Tunis')).toBe('2026-W53');
    expect(isoWeek(new Date('2026-12-27T23:30:00Z'), 'Africa/Tunis')).toBe('2026-W53'); // Monday 00:30 local
  });
});
