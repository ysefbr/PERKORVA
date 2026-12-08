import { expect, test } from '@playwright/test';
import { WEB } from '../env.js';
import type { Page } from '@playwright/test';
import { apiBusinessWithCustomer, apiCall, expectDialogCentred, openContext, PASSWORD, q } from '../helpers.js';

async function signIn(page: Page, email: string) {
  await page.goto(`${WEB}/sign-in`);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('form button[type=submit]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}

/**
 * ADR 0022: online payment is off, so the owner pays by bank transfer and says "I've paid". French: the
 * report is sent and the invoice shows it waiting. Arabic (RTL): after the billing team rejects it, the
 * owner sees the reason and can report again.
 */
test('owner reports a bank transfer (fr), sees the rejection (ar)', async ({ browser }, info) => {
  const b = await apiBusinessWithCustomer();
  await apiCall(`/t/${b.slug}/billing/checkout`, b.s, 'POST', { planCode: 'pro', interval: 'month', method: 'manual_transfer' }, true);
  const [inv] = await q<{ id: string; number: string }>(`select id, number from invoices where tenant_id = $1 and status = 'issued'`, [b.tenantId]);
  expect(inv).toBeDefined();

  // French: online payment is hidden; "J'ai payé" sends the report.
  const fr = await openContext(browser, 'fr');
  await signIn(fr.page, b.email);
  await fr.page.goto(`${WEB}/t/${b.slug}/billing`);
  await expect(fr.page.getByText('bientôt', { exact: false })).toHaveCount(0);
  await fr.page.getByRole('button', { name: 'J’ai payé' }).click();
  await expectDialogCentred(fr.page);
  await fr.page.locator('#rp-reference').fill(`VIR-${inv!.number}`);
  await fr.page.locator('#rp-amount').fill('1');
  await fr.page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(fr.page.getByText('Merci. L’équipe facturation va confirmer votre virement.')).toBeVisible();
  const [report] = await q<{ id: string; status: string; reference: string; reported_by_user_id: string }>(`select id, status, reference, reported_by_user_id from payment_reports where invoice_id = $1`, [inv!.id]);
  expect(report).toMatchObject({ status: 'waiting', reference: `VIR-${inv!.number}` });
  await fr.page.reload();
  await expect(fr.page.getByText('en attente de confirmation', { exact: false })).toBeVisible();
  await expect(fr.page.getByRole('button', { name: 'J’ai payé' })).toHaveCount(0);
  await info.attach('billing-fr-waiting', { body: await fr.page.screenshot({ fullPage: true }), contentType: 'image/png' });
  expect(fr.problems).toEqual([]);
  await fr.context.close();

  // The billing team rejects it (admin console; its API path is covered by the database tests).
  await q(`update payment_reports set status = 'rejected', reject_reason = 'Aucun virement reçu', reviewed_at = now(), reviewed_by_user_id = $2 where id = $1`, [report!.id, report!.reported_by_user_id]);

  // Arabic: right-to-left, the reason is shown and "I've paid" is offered again.
  const ar = await openContext(browser, 'ar');
  await signIn(ar.page, b.email);
  await ar.page.goto(`${WEB}/t/${b.slug}/billing`);
  await expect(ar.page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(ar.page.getByText('لم يتم تأكيد التحويل الذي أبلغت عنه: Aucun virement reçu')).toBeVisible();
  await expect(ar.page.getByRole('button', { name: 'لقد دفعت' })).toBeVisible();
  await info.attach('billing-ar-rejected', { body: await ar.page.screenshot({ fullPage: true }), contentType: 'image/png' });
  expect(ar.problems).toEqual([]);
  await ar.context.close();
});
