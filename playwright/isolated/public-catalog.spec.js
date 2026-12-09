import { expect, test } from '@playwright/test';

// Le fuseau du visiteur ne doit pas déplacer le jour/heure du club.
test.use({ timezoneId: 'America/Los_Angeles' });

async function otherCatalogs(page) {
  await page.route('**/api/v1/public/plans', (route) => route.fulfill({ json: { plans: [] } }));
  await page.route('**/api/v1/public/courses', (route) => route.fulfill({ json: { courses: [] } }));
}
const published = {
  id: 'event-fixture',
  title: 'Stage publié du club',
  planningReady: true,
  registrationOpen: true,
  registrationNotice: null,
  startAt: '2027-01-01T23:30:00Z',
  location: 'Manège',
  description: 'Événement de test',
  priceCents: 4500,
};

test('la vitrine distingue le chargement d’un calendrier vide sans événement fictif', async ({
  page,
}) => {
  await otherCatalogs(page);
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/events', async (route) => {
    await pending;
    await route.fulfill({ json: { events: [] } });
  });
  try {
    await page.goto('/');
    const section = page.locator('#evenements');
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByRole('heading', { name: 'Événements à venir' })).toBeVisible();
    await expect(section.getByText(/Aucun événement/)).toHaveCount(0);
    await expect(section.getByText('Stage de printemps')).toHaveCount(0);
    release();
    await expect(
      section.getByText(/Aucun événement n’est programmé|Aucun événement n'est programmé/)
    ).toBeVisible();
    await expect(section.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(section.getByText('Spring Hunter Derby')).toHaveCount(0);
    await expect(section.getByRole('link', { name: "S'inscrire", exact: true })).toHaveCount(0);
  } finally {
    release();
  }
});

test('une erreur du catalogue permet de réessayer et affiche ensuite le véritable événement au jour du club', async ({
  page,
}) => {
  await otherCatalogs(page);
  let unavailable = true;
  await page.route('**/api/v1/events', (route) =>
    route.fulfill(
      unavailable
        ? {
            status: 503,
            json: {
              error: { code: 'UNAVAILABLE', message: 'Calendrier momentanément indisponible' },
            },
          }
        : { json: { events: [published] } }
    )
  );
  await page.goto('/');
  const section = page.locator('#evenements');
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('alert')).toContainText('Calendrier momentanément indisponible');
  await expect(section.getByText(/Aucun événement/)).toHaveCount(0);
  await expect(section.getByRole('heading', { level: 3 })).toHaveCount(0);
  unavailable = false;
  await section.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(section.getByRole('heading', { name: published.title })).toBeVisible();
  await expect(section.getByText('02', { exact: true })).toBeVisible();
  await expect(section.getByText('JANV', { exact: true })).toBeVisible();
  await expect(section.getByText(/45,00/)).toBeVisible();
  await expect(section.getByRole('alert')).toHaveCount(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});

test.describe('dates civiles des forfaits', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });
  test('le visiteur à UTC+14 voit les mêmes bornes de saison que le club', async ({ page }) => {
    await page.route('**/api/v1/public/plans', (route) =>
      route.fulfill({
        json: {
          plans: [
            {
              id: 'plan-fixture',
              name: 'Forfait saison publié',
              sessionsPerWeek: 1,
              offers: [
                {
                  id: 'offer-fixture',
                  seasonName: 'Saison 2026–2027',
                  period: 0,
                  priceCents: 50000,
                  sessionCount: 32,
                  startsOn: '2026-09-01',
                  endsOn: '2027-06-30',
                },
              ],
            },
          ],
        },
      })
    );
    await page.route('**/api/v1/public/courses', (route) =>
      route.fulfill({ json: { courses: [] } })
    );
    await page.route('**/api/v1/events', (route) => route.fulfill({ json: { events: [] } }));
    await page.goto('/');
    const section = page.locator('#formules');
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByRole('heading', { name: 'Forfait saison publié' })).toBeVisible();
    await expect(section).toContainText('01/09/2026');
    await expect(section).toContainText('30/06/2027');
    await expect(section).not.toContainText('02/09/2026');
    await expect(section).not.toContainText('01/07/2027');
  });
});
