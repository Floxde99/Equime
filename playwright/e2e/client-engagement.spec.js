import { URL } from 'node:url';

import { expect, test } from './fixtures.js';
import { clickSidebarLink, loginAs, selectOptionByLabel } from './helpers.js';

test('un client peut consulter les stages et inscrire Emma au stage vacances', async ({ page }) => {
  await loginAs(page, {
    email: 'lina@equime.local',
    password: 'Equime!2026',
    landingHeading: /Bonjour, Lina/,
  });

  await clickSidebarLink(page, 'Événements');
  await expect(page.getByRole('heading', { name: 'Inscriptions aux stages' })).toBeVisible();

  const stageHeading = page.getByRole('heading', { name: /Stage vacances/ });
  await expect(stageHeading).toBeVisible();

  const stageCard = page
    .locator('div')
    .filter({ has: stageHeading })
    .filter({ has: page.getByRole('button', { name: 'Inscrire' }) })
    .last();

  await selectOptionByLabel(stageCard, 'Cavalier', /Emma Moreau/);
  const created = page.waitForResponse(
    (response) =>
      /\/api\/v1\/events\/[^/]+\/registrations$/.test(new URL(response.url()).pathname) &&
      response.request().method() === 'POST'
  );
  await stageCard.getByRole('button', { name: 'Inscrire' }).click();
  expect((await created).status()).toBe(201);
  await expect(page.getByText(/Inscription confirmée/i)).toBeVisible({
    timeout: 15_000,
  });
});

test('un client parcourt messages, bénévolat, compte et notifications', async ({ page }) => {
  await loginAs(page, {
    email: 'lina@equime.local',
    password: 'Equime!2026',
    landingHeading: /Bonjour, Lina/,
  });

  await clickSidebarLink(page, 'Messages');
  await expect(page.getByRole('heading', { name: 'Messagerie' })).toBeVisible();

  await clickSidebarLink(page, 'Bénévolat');
  await expect(page.getByRole('heading', { name: 'Espace bénévole' })).toBeVisible();

  await clickSidebarLink(page, 'Mon compte');
  await expect(page.getByRole('heading', { name: 'Mon compte', exact: true })).toBeVisible();

  await clickSidebarLink(page, 'Notifications');
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
});
