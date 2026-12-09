import { randomUUID } from 'node:crypto';
import process from 'node:process';

import { clubCivilTime, clubInstantFromCivil } from '@equime/shared';
import { expect, test } from '@playwright/test';
import { Redis } from 'ioredis';

if (
  process.env.DATABASE_URL !==
    'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' ||
  process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1'
)
  throw new Error('Ces fixtures exigent PostgreSQL et Redis isolés');
const { prisma } = await import('../../apps/api/src/lib/prisma.js');
const { hashPassword } = await import('../../apps/api/src/lib/passwords.js');
const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
let fixture;

test.beforeAll(async () => {
  const tag = randomUUID();
  const passwordHash = await hashPassword('MotDePasse123');
  const users = [];
  for (const role of ['admin', 'instructor', 'client'])
    users.push(
      await prisma.user.create({
        data: {
          email: `${role}-readiness-${tag}@browser-test.local`,
          firstName: role === 'client' ? 'Famille' : role,
          lastName: 'Fictive',
          role,
          passwordHash,
          address: 'Adresse fictive de facturation',
        },
      })
    );
  const family = await prisma.family.create({ data: { userId: users[2].id } });
  const rider = await prisma.rider.create({
    data: {
      familyId: family.id,
      firstName: 'Cavalier',
      lastName: 'Régularisation',
      birthdate: new Date('2012-01-01'),
      level: 'galop_2',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  const space = await prisma.space.create({
    data: { name: `Espace régularisation ${tag}`, type: 'indoor', capacity: 6 },
  });
  const horse = await prisma.horse.create({ data: { name: `Monture régularisation ${tag}` } });
  const day = Math.floor(clubCivilTime(new Date(Date.now() + 14 * 86400000)) / 86400000) * 86400000;
  // Historique incomplet volontaire : le CRUD courant refuserait de créer ce séjour.
  const event = await prisma.event.create({
    data: {
      title: `Stage à régulariser ${tag}`,
      type: 'stage',
      startAt: clubInstantFromCivil(day + 9 * 3600000),
      endAt: clubInstantFromCivil(day + 2 * 86400000 + 12 * 3600000),
      capacity: 2,
      priceCents: 4500,
    },
  });
  fixture = { users, family, rider, space, horse, event };
});
test.beforeEach(async () => {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
});
test.afterAll(async () => {
  if (fixture) {
    const ids = fixture.users.map((user) => user.id);
    await prisma.horseReassignmentTask.deleteMany({
      where: { kind: 'event', parentId: fixture.event.id },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: ids } } });
    await prisma.invoiceItem.deleteMany({ where: { invoice: { familyId: fixture.family.id } } });
    await prisma.invoice.deleteMany({ where: { familyId: fixture.family.id } });
    await prisma.eventRegistration.deleteMany({ where: { eventId: fixture.event.id } });
    await prisma.event.delete({ where: { id: fixture.event.id } });
    await prisma.rider.delete({ where: { id: fixture.rider.id } });
    await prisma.family.delete({ where: { id: fixture.family.id } });
    await prisma.horse.delete({ where: { id: fixture.horse.id } });
    await prisma.space.delete({ where: { id: fixture.space.id } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});
async function login(page, user) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  const accepted = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await accepted).status()).toBe(200);
  await expect(
    page.getByRole('heading', {
      name: user.role === 'admin' ? "Vue d'ensemble" : /Bonjour, Famille/,
    })
  ).toBeVisible();
}
async function logout(page) {
  const menu = page.getByRole('button', { name: 'Ouvrir le menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  const response = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/logout') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  expect((await response).status()).toBe(204);
  await expect(page.getByRole('heading', { name: 'Connexion', exact: true })).toBeVisible();
}

test('la famille attend l’organisation du stage puis peut s’inscrire après sa réparation par le club', async ({
  page,
}) => {
  await login(page, fixture.users[2]);
  await page.goto('/app/evenements');
  const card = () =>
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: fixture.event.title, exact: true }) });
  await card().getByLabel('Cavalier', { exact: true }).selectOption(fixture.rider.id);
  await expect(card().getByRole('button', { name: 'Inscrire', exact: true })).toBeDisabled();
  await expect(card()).toContainText(
    'Les inscriptions ouvriront après confirmation de l’organisation par le club.'
  );
  expect(await prisma.eventRegistration.count({ where: { eventId: fixture.event.id } })).toBe(0);
  expect(await prisma.invoice.count({ where: { familyId: fixture.family.id } })).toBe(0);
  await logout(page);
  await login(page, fixture.users[0]);
  await page.goto('/admin/evenements');
  const row = page.getByRole('listitem').filter({ hasText: fixture.event.title });
  await expect(row).toContainText('Organisation à compléter');
  await row.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByLabel('Moniteur responsable', { exact: true }).selectOption(fixture.users[1].id);
  await page.getByLabel('Espace réservé', { exact: true }).selectOption(fixture.space.id);
  await page.getByRole('button', { name: 'Ajouter une plage de travail', exact: true }).click();
  const period = page.getByRole('group', { name: 'Plage de travail 1', exact: true });
  await period.getByLabel('Début de travail', { exact: true }).fill('09:00');
  await period.getByLabel('Fin de travail', { exact: true }).fill('12:00');
  const updated = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/v1/events/${fixture.event.id}`) && res.request().method() === 'PATCH'
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await updated).status()).toBe(200);
  await expect(row).not.toContainText('Organisation à compléter');
  await logout(page);
  await login(page, fixture.users[2]);
  await page.goto('/app/evenements');
  await card().getByLabel('Cavalier', { exact: true }).selectOption(fixture.rider.id);
  await expect(card().getByRole('button', { name: 'Inscrire', exact: true })).toBeEnabled();
  const refreshed = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/events') && res.request().method() === 'GET'
  );
  await page.getByRole('button', { name: 'Actualiser les disponibilités', exact: true }).click();
  expect((await refreshed).status()).toBe(200);
  const registered = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/v1/events/${fixture.event.id}/registrations`) &&
      res.request().method() === 'POST'
  );
  await card().getByRole('button', { name: 'Inscrire', exact: true }).click();
  expect((await registered).status()).toBe(201);
  await expect(page.getByText('Inscription confirmée.', { exact: true })).toBeVisible();
  const registration = await prisma.eventRegistration.findUniqueOrThrow({
    where: { eventId_riderId: { eventId: fixture.event.id, riderId: fixture.rider.id } },
    include: { invoiceItem: { include: { invoice: true } } },
  });
  expect(registration.horseId).toBe(fixture.horse.id);
  expect(registration.invoiceItem.invoice.totalCents).toBe(4500);
  await page.reload();
  await expect(page.getByText(new RegExp(`Cavalier Régularisation.*Confirmée`))).toBeVisible();
  expect(await prisma.invoice.count({ where: { familyId: fixture.family.id } })).toBe(1);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});
