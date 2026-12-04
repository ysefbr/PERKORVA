import { expect, test } from '@playwright/test';
import { CARD } from '../env.js';
import { apiBusinessWithCustomer, apiCall, openContext } from '../helpers.js';

/**
 * §26.10 PWA tests on the built card app with its service worker: offline display, the 7-day QR rule,
 * the 30-day removal, the 410 purge, "Remove from this device" and the progress display.
 */
const DAY = 86_400_000;

async function openOnline(browser: import('@playwright/test').Browser, url: string) {
  const w = await openContext(browser, 'en');
  await w.page.goto(url);
  await expect(w.page.getByText('Hello Nour')).toBeVisible();
  // The service worker takes control after its first install; reload once so the shell is cached.
  await w.page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await w.page.reload();
  await expect(w.page.getByText('Hello Nour')).toBeVisible();
  return w;
}

test('offline after one online load: the card shows with the offline badge', async ({ browser }) => {
  const b = await apiBusinessWithCustomer();
  const w = await openOnline(browser, b.cardLinkUrl);
  await w.context.setOffline(true);
  await w.page.reload();
  await expect(w.page.getByText('Hello Nour')).toBeVisible();
  await expect(w.page.getByText(/Offline/).first()).toBeVisible();
  await expect(w.page.getByRole('img', { name: 'My loyalty QR code' })).toBeVisible();
  expect(w.problems).toEqual([]);
  await w.context.close();
});

test('clock +8 days offline: QR hidden; +31 days: the card leaves the device', async ({ browser }) => {
  const b = await apiBusinessWithCustomer();
  const w = await openOnline(browser, b.cardLinkUrl);
  await w.context.setOffline(true);
  await w.page.clock.install({ time: new Date(Date.now() + 8 * DAY) });
  await w.page.reload();
  await expect(w.page.getByText('Hello Nour')).toBeVisible();
  await expect(w.page.getByRole('img', { name: 'My loyalty QR code' })).toHaveCount(0);
  await expect(w.page.getByText('The QR code will show again once the card refreshes.')).toBeVisible();

  await w.page.clock.install({ time: new Date(Date.now() + 31 * DAY) });
  await w.page.goto(`${CARD}/`);
  await expect(w.page.getByText('Open your card from the link the business gave you.')).toBeVisible();
  await expect(w.page.getByText(/PWA pwa-/)).toHaveCount(0);
  await w.context.close();
});

test('a 410 from the server purges the cached card and the list entry', async ({ browser }) => {
  const b = await apiBusinessWithCustomer();
  const w = await openOnline(browser, b.cardLinkUrl);
  await apiCall(`/t/${b.slug}/customers/${b.customerId}/deactivate`, b.s, 'POST', { reason: 'customer moved away' });
  await w.page.reload();
  await expect(w.page.getByText('This card is no longer active. Please ask the business.')).toBeVisible();
  await w.page.goto(`${CARD}/`);
  await expect(w.page.getByText(/PWA pwa-/)).toHaveCount(0);
  expect(await w.page.evaluate(async () => (await caches.keys()).length === 0 || (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).filter((r) => r.url.includes('/api/')).length))).every((n) => n === 0))).toBe(true);
  await w.context.close();
});

test('"Remove from this device" purges the card', async ({ browser }) => {
  const b = await apiBusinessWithCustomer();
  const w = await openOnline(browser, b.cardLinkUrl);
  await w.page.getByRole('button', { name: 'Remove from this device' }).click();
  await w.page.getByRole('button', { name: 'Yes, remove' }).click();
  // The app returns to the device list once the removal is done.
  await w.page.waitForURL(`${CARD}/`);
  await expect(w.page.getByText('Open your card from the link the business gave you.')).toBeVisible();
  await expect(w.page.getByText(/PWA pwa-/)).toHaveCount(0);
  await w.page.reload();
  await expect(w.page.getByText(/PWA pwa-/)).toHaveCount(0);
  await w.context.close();
});

test('progress: dots up to 20 points, a bar above', async ({ browser }) => {
  const small = await apiBusinessWithCustomer(8);
  const large = await apiBusinessWithCustomer(30);
  const w = await openContext(browser, 'en');
  await w.page.goto(small.cardLinkUrl);
  await expect(w.page.locator('[aria-hidden=true] > span.rounded-full')).toHaveCount(8);
  await w.page.goto(large.cardLinkUrl);
  await expect(w.page.locator('.h-3.rounded-full')).toHaveCount(1);
  await expect(w.page.locator('[aria-hidden=true] > span.rounded-full')).toHaveCount(0);
  await w.context.close();
});
