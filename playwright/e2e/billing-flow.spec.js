import { expect, test } from './fixtures.js';
import { clickSidebarLink, loginAs } from './helpers.js';

test('un client peut payer une facture et l’admin voit le statut mis à jour', async ({
  browser,
  page,
}) => {
  // Sans STRIPE_SECRET_KEY (CI / stack locale) : paiement simulé POST …/pay.
  // Avec Stripe test : le bouton redirige vers Checkout — hors parcours CI.
  await loginAs(page, {
    email: 'lina@equime.local',
    password: 'Equime!2026',
    landingHeading: /Bonjour, Lina/,
  });

  await clickSidebarLink(page, 'Facturation');
  await expect(page.getByRole('heading', { name: 'Historique & facturation' })).toBeVisible();

  const unpaidRow = page
    .locator('li')
    .filter({ has: page.getByRole('button', { name: /^Payer 80,10/ }) });
  await expect(unpaidRow).toBeVisible();
  const invoiceNumber = (
    await unpaidRow.getByRole('button', { name: /^Ouvrir la facture / }).textContent()
  ).trim();
  const invoiceRow = page.locator('li').filter({ hasText: invoiceNumber });

  const payButton = invoiceRow.getByRole('button', { name: /^Payer / });
  await expect(payButton).toBeVisible();
  await payButton.click();
  await expect(invoiceRow.getByText('Payée')).toBeVisible();

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();

  await loginAs(adminPage, {
    email: 'admin@equime.local',
    password: 'Equime!2026',
    landingHeading: "Vue d'ensemble",
  });

  await clickSidebarLink(adminPage, 'Facturation');
  await expect(adminPage.getByRole('heading', { name: 'Facturation & engagements' })).toBeVisible();

  const adminInvoiceRow = adminPage.locator('li').filter({ hasText: invoiceNumber }).first();
  await expect(adminInvoiceRow).toBeVisible();
  await expect(adminInvoiceRow.getByText('Payée')).toBeVisible();

  await adminContext.close();
});
