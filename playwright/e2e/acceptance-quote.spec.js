import process from 'node:process';

import { expect, test } from './fixtures.js';

async function signIn(page, email) {
  await page.goto('/login');
  const retry = page.getByRole('button', { name: 'Réessayer la connexion', exact: true });
  await expect(page.getByLabel('Email').or(retry)).toBeVisible();
  if (await retry.isVisible()) await retry.click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill('Equime!2026');
  const signedIn = page
    .waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/auth/login') && response.request().method() === 'POST'
    )
    .then(async (response) => {
      expect(response.status()).toBe(200);
      return response.json();
    });
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  const { accessToken } = await signedIn;
  await expect(page).not.toHaveURL(/\/login/);
  return accessToken;
}

async function readAuthenticated(page, accessToken, path) {
  const response = await page.request.get(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  await response.dispose();
  return body;
}

test.beforeEach(() => {
  test.skip(process.env.EQUIME_ACCEPTANCE_REHEARSAL !== '1', 'Le jeu de la séance est requis');
});

test('le secrétariat modifie le tarif pendant que Lina garde son devis ouvert', async ({
  browser,
  page,
  request,
}) => {
  const publicSeasons = await request.get('/api/v1/public/school-seasons');
  expect(publicSeasons.ok()).toBeTruthy();
  const { seasons } = await publicSeasons.json();
  const season = seasons.find(({ name }) => name.startsWith('Recette devis'));
  expect(season).toBeDefined();
  const [offer] = season.offers;

  await signIn(page, 'lina@equime.local');
  await page.goto('/app/compte');
  await page.getByLabel('Saison', { exact: true }).selectOption(season.id);
  const emma = page.getByRole('group', { name: 'Emma Moreau', exact: true });
  const lucas = page.getByRole('group', { name: 'Lucas Moreau', exact: true });
  for (const [rider, count] of [
    [emma, '10'],
    [lucas, '3'],
  ]) {
    await rider.getByLabel('Formule et engagement').selectOption(offer.id);
    await rider.getByLabel('Paiement du forfait annuel').selectOption(count);
  }
  const preview = page.getByRole('button', { name: 'Vérifier le récapitulatif' });
  const recap = page.getByLabel('Récapitulatif de souscription');
  const confirm = recap.getByRole('button', { name: 'Confirmer les engagements' });
  await preview.click();
  await expect(recap).toContainText(/1\s080,00/);

  const admin = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  try {
    await signIn(admin, 'admin@equime.local');
    await admin.goto('/admin/facturation');
    await admin.getByLabel('Saison à configurer').selectOption(season.id);
    await admin.getByRole('button', { name: 'Reprendre la configuration' }).click();
    await admin.getByLabel('Formule du cavalier').selectOption(offer.plan.id);
    await admin.getByLabel('Prix total par cavalier (centimes)').fill('65000');
    await admin.getByLabel('Séances prévues pour cet engagement').fill('32');
    await admin.getByRole('button', { name: 'Enregistrer le tarif' }).click();
    await expect(admin.getByRole('status').filter({ hasText: 'Tarif enregistré' })).toBeVisible();
    await admin.getByRole('checkbox', { name: /J’ai vérifié les trois trimestres/ }).check();
    await admin.getByRole('button', { name: 'Publier la saison' }).click();
    await expect(admin.getByRole('button', { name: 'Reprendre la configuration' })).toBeVisible();
  } finally {
    await admin.close();
  }

  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('Le récapitulatif a changé');
  await expect(emma.getByLabel('Paiement du forfait annuel')).toHaveValue('10');
  await expect(lucas.getByLabel('Paiement du forfait annuel')).toHaveValue('3');
  await preview.click();
  await expect(recap).toContainText(/1\s170,00/);
  const created = page
    .waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/client/family/contracts') &&
        response.request().method() === 'POST'
    )
    .then(async (response) => {
      expect(response.status()).toBe(201);
      return response.json();
    });
  await confirm.click();
  const { contracts, invoice } = await created;
  expect(contracts).toHaveLength(2);
  expect(invoice.items).toHaveLength(2);
  expect(invoice.totalCents).toBe(117000);
  expect(invoice.installments.reduce((sum, installment) => sum + installment.amountCents, 0)).toBe(
    117000
  );
});

test('l’absence d’Emma rend sa séance et Chloé reprend la place', async ({ browser, page }) => {
  const title = 'Recette absence et place libérée';
  const contractsPath = '/api/v1/client/family/contracts';
  const home = '/app';
  const linaToken = await signIn(page, 'lina@equime.local');
  await page.goto(home);
  const { enrollments } = await readAuthenticated(
    page,
    linaToken,
    '/api/v1/courses/my-enrollments'
  );
  const before = (await readAuthenticated(page, linaToken, contractsPath)).contracts;
  const enrollment = enrollments.find(({ course }) => course.title === title);
  expect(enrollment).toBeDefined();
  const courseDay = new Date(enrollment.course.startAt).toLocaleDateString('en-CA', {
    timeZone: 'Europe/Paris',
  });
  const emmaContract = before.find(
    ({ riderId, startsOn, expiresOn }) =>
      riderId === enrollment.rider.id && startsOn <= courseDay && expiresOn >= courseDay
  );
  expect(emmaContract).toBeDefined();

  const alex = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  try {
    const alexToken = await signIn(alex, 'alex@equime.local');
    await alex.goto('/app/planning');
    const reserve = alex
      .getByRole('listitem')
      .filter({ hasText: title })
      .getByRole('button', { name: /^Réserver le cours / });
    await expect(alex.getByLabel('Cavalier', { exact: true })).toContainText('Chloé');
    const available = await readAuthenticated(alex, alexToken, '/api/v1/courses/enrollable');
    expect(available.courses.some(({ id }) => id === enrollment.courseId)).toBe(false);
    await expect(reserve).toHaveCount(0);

    await page
      .getByRole('button', { name: `Signaler une absence pour Emma au cours ${title}` })
      .click();
    const saved = page
      .waitForResponse(
        (response) =>
          response.url().endsWith(`/enrollments/${enrollment.id}/attendance`) &&
          response.request().method() === 'PATCH'
      )
      .then(async (response) => {
        expect(response.status()).toBe(200);
        return response.json();
      });
    await page.getByRole('button', { name: "Confirmer l'absence", exact: true }).click();
    const { enrollment: released } = await saved;
    expect(released).toMatchObject({ attendance: 'excused', horseId: null, quotaDebited: false });
    expect(released.releasedAt).toBeTruthy();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.goto('/app/compte');
    const { contracts: after } = await readAuthenticated(page, linaToken, contractsPath);
    for (const contract of before) {
      const expected = contract.remainingSessions + Number(contract.id === emmaContract.id);
      expect(after.find(({ id }) => id === contract.id)?.remainingSessions).toBe(expected);
    }

    await alex.reload();
    await expect(reserve).toBeEnabled();
    const booked = alex.waitForResponse(
      (response) =>
        response.url().endsWith(`/courses/${enrollment.courseId}/enrollments`) &&
        response.request().method() === 'POST'
    );
    await reserve.click();
    expect((await booked).status()).toBe(201);
    await expect(
      alex.getByRole('button', { name: `Signaler une absence pour Chloé au cours ${title}` })
    ).toBeVisible();
  } finally {
    await alex.close();
  }
});

test('le stage annule la facture impayée et le club consigne le remboursement du règlement simulé', async ({
  browser,
  page,
}, testInfo) => {
  const title = 'Recette annulation du stage';
  const alex = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  const admin = await browser.newPage({ baseURL: testInfo.project.use.baseURL });

  async function cancelStage(tab, email, rider, initialInvoiceStatus, finalInvoiceStatus) {
    const token = await signIn(tab, email);
    const registrations = () => readAuthenticated(tab, token, '/api/v1/events/mine');
    await tab.goto('/app/evenements');
    const registration = (await registrations()).registrations.find(
      ({ event }) => event.title === title
    );
    expect(registration).toMatchObject({
      status: 'confirmed',
      rider: { firstName: rider },
      invoiceItem: { invoice: { status: initialInvoiceStatus, refund: null } },
    });
    const row = tab.getByRole('listitem').filter({ hasText: title });
    await row.getByRole('button', { name: 'Annuler l’inscription', exact: true }).click();
    await tab
      .getByRole('dialog')
      .getByRole('button', { name: 'Annuler l’inscription', exact: true })
      .click();
    await expect(tab.getByRole('dialog')).toBeHidden();
    await expect(row).toContainText('Annulée');
    await tab.reload();
    const updated = (await registrations()).registrations.find(({ id }) => id === registration.id);
    expect(updated).toMatchObject({
      status: 'cancelled',
      invoiceItem: {
        invoice: {
          number: registration.invoiceItem.invoice.number,
          status: finalInvoiceStatus,
          refund: null,
        },
      },
    });
    return { row, registration };
  }

  try {
    await cancelStage(page, 'lina@equime.local', 'Emma', 'sent', 'cancelled');
    const { row, registration } = await cancelStage(
      alex,
      'alex@equime.local',
      'Chloé',
      'paid',
      'paid'
    );
    await expect(row).toContainText('remboursement manuel à demander au club');
    await signIn(admin, 'admin@equime.local');
    await admin.goto('/admin/evenements');
    const stage = admin
      .getByRole('listitem')
      .filter({ has: admin.getByText(title, { exact: true }) });
    await stage.getByRole('button', { name: 'Consigner le remboursement', exact: true }).click();
    const dialog = admin.getByRole('dialog');
    const reference = 'Remboursement fictif recette CDA';
    await dialog.getByLabel('Référence du remboursement').fill(reference);
    await dialog.getByLabel(/Je confirme que le remboursement intégral/).check();
    const recorded = admin
      .waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/events/${registration.eventId}/registrations/${registration.id}/refund`) &&
          response.request().method() === 'POST'
      )
      .then(async (response) => {
        expect(response.status()).toBe(200);
        return response.json();
      });
    await dialog.getByRole('button', { name: 'Enregistrer le remboursement', exact: true }).click();
    expect((await recorded).refund).toMatchObject({ amountCents: 4500, reference });
    await expect(dialog).toBeHidden();
    await alex.reload();
    await expect(row).toContainText('remboursement enregistré par le club');
  } finally {
    await Promise.all([alex.close(), admin.close()]);
  }
});

test('Camille reprend le cours de Julien, fait l’appel et le club résout son incident', async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(60000);
  const title = 'Recette appel et incident';
  const admin = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  const replacement = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  const family = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  try {
    const familyToken = await signIn(family, 'lina@equime.local');
    const before = (await readAuthenticated(family, familyToken, '/api/v1/client/family/contracts'))
      .contracts;
    const julienToken = await signIn(page, 'coach@equime.local');
    await page.goto('/moniteur/appel');
    const option = page
      .getByLabel('Cours', { exact: true })
      .locator('option')
      .filter({ hasText: title });
    await expect(option).toHaveCount(1);
    const courseId = await option.getAttribute('value');
    const original = (
      await readAuthenticated(page, julienToken, `/api/v1/courses/${courseId}/enrollments`)
    ).enrollments;
    expect(original).toHaveLength(1);
    expect(original[0].rider.firstName).toBe('Emma');

    await signIn(admin, 'admin@equime.local');
    await admin.goto('/admin/clients');
    const coach = admin.locator('li').filter({ hasText: 'coach@equime.local' });
    await coach.getByRole('button', { name: 'Suspendre', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Suspendre', exact: true }).click();
    await expect(coach.getByRole('button', { name: 'Réactiver', exact: true })).toBeVisible();
    await admin.goto('/admin');
    const attention = admin.getByRole('region', { name: 'Encadrement à vérifier', exact: true });
    const session = attention.getByRole('listitem').filter({ hasText: title });
    await session.getByLabel('Nouveau responsable').selectOption({ label: 'Camille Relais' });
    await session.getByRole('button', { name: 'Remplacer le responsable', exact: true }).click();
    await expect(session).toHaveCount(0);
    await admin.goto('/admin/clients');
    await coach.getByRole('button', { name: 'Réactiver', exact: true }).click();
    await expect(coach.getByRole('button', { name: 'Suspendre', exact: true })).toBeVisible();
    await signIn(page, 'coach@equime.local');
    await page.goto('/moniteur/appel');
    await expect(option).toHaveCount(0);

    const replacementToken = await signIn(replacement, 'remplacement@equime.local');
    await replacement.goto('/moniteur/appel');
    await replacement.getByLabel('Cours', { exact: true }).selectOption(courseId);
    const pupil = replacement.getByRole('listitem').filter({ hasText: 'Emma Moreau' });
    await expect(pupil).toContainText('Étoile de recette');
    const presence = replacement.waitForResponse(
      (response) =>
        response.url().endsWith(`/enrollments/${original[0].id}/attendance`) &&
        response.request().method() === 'PATCH'
    );
    await pupil.getByRole('button', { name: 'Présent', exact: true }).click();
    expect((await presence).status()).toBe(200);
    const roster = (
      await readAuthenticated(
        replacement,
        replacementToken,
        `/api/v1/courses/${courseId}/enrollments`
      )
    ).enrollments;
    expect(roster[0]).toMatchObject({
      id: original[0].id,
      horseId: original[0].horseId,
      riderContractId: original[0].riderContractId,
      quotaDebited: original[0].quotaDebited,
      attendance: 'present',
    });
    expect(
      (await readAuthenticated(family, familyToken, '/api/v1/client/family/contracts')).contracts
    ).toEqual(before);

    await replacement.goto('/moniteur/incidents');
    await replacement.getByLabel('Cours (optionnel)').selectOption(courseId);
    await replacement.getByLabel('Cavalier (optionnel)').selectOption({ label: 'Emma Moreau' });
    await replacement
      .getByLabel('Monture (optionnel)')
      .selectOption({ label: 'Étoile de recette' });
    const now = new Date()
      .toLocaleString('sv-SE', { timeZone: 'Europe/Paris' })
      .slice(0, 16)
      .replace(' ', 'T');
    await replacement.getByLabel('Date / heure (Marseille)').fill(now);
    const description = 'Incident fictif de la répétition CDA avec Emma et Étoile.';
    await replacement.getByLabel('Description').fill(description);
    await replacement.getByRole('button', { name: 'Déclarer', exact: true }).click();
    await expect(replacement.getByRole('status')).toContainText('Incident déclaré.');
    await admin.goto('/admin/incidents');
    const incident = admin.getByRole('listitem').filter({ hasText: description });
    await expect(incident).toContainText(title);
    await expect(incident).toContainText('Emma Moreau');
    await expect(incident).toContainText('Étoile de recette');
    await incident.getByRole('button', { name: 'Résoudre', exact: true }).click();
    await admin
      .getByRole('dialog')
      .getByRole('button', { name: 'Résoudre l’incident', exact: true })
      .click();
    await expect(incident).toHaveCount(0);
    await admin.reload();
    await admin.getByLabel('Statut', { exact: true }).selectOption('resolved');
    await expect(incident).toContainText('Résolu le');
  } finally {
    await Promise.all([admin.close(), replacement.close(), family.close()]);
  }
});
