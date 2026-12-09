import { randomUUID } from 'node:crypto';
import process from 'node:process';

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
          email: `${role}-stage-resources-${tag}@browser-test.local`,
          firstName: role === 'instructor' ? 'Moniteur' : role,
          lastName: tag,
          passwordHash,
          role,
        },
      })
    );
  const family = await prisma.family.create({ data: { userId: users[2].id } });
  const rider = await prisma.rider.create({
    data: { familyId: family.id, firstName: 'Cavalier stage', lastName: 'Fictif' },
  });
  const space = await prisma.space.create({
    data: { name: `Espace encadrement ${tag}`, type: 'indoor', capacity: 6 },
  });
  const startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  const course = await prisma.course.create({
    data: {
      title: `Cours encadrement ${tag}`,
      instructorId: users[1].id,
      spaceId: space.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      capacity: 6,
      status: 'scheduled',
    },
  });
  const horse = await prisma.horse.create({ data: { name: `Monture encadrement ${tag}` } });
  fixture = { tag, users, family, rider, space, course, horse, eventIds: [] };
});
test.beforeEach(async () => {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
});
test.afterAll(async () => {
  if (fixture) {
    const userIds = fixture.users.map((user) => user.id);
    await prisma.horseReassignmentTask.deleteMany({
      where: { kind: 'event', parentId: { in: fixture.eventIds } },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.eventRegistration.deleteMany({ where: { eventId: { in: fixture.eventIds } } });
    await prisma.event.deleteMany({ where: { id: { in: fixture.eventIds } } });
    await prisma.course.delete({ where: { id: fixture.course.id } });
    await prisma.horse.delete({ where: { id: fixture.horse.id } });
    await prisma.rider.delete({ where: { id: fixture.rider.id } });
    await prisma.family.delete({ where: { id: fixture.family.id } });
    await prisma.space.delete({ where: { id: fixture.space.id } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});
async function login(page, user) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  const response = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(user.role === 'admin' ? /\/admin$/ : /\/moniteur$/);
}
const localInput = (page, value) =>
  page.evaluate((iso) => {
    const date = new Date(iso);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }, new Date(value).toISOString());

test('le stage refuse une ressource occupée puis son moniteur reçoit et consulte l’alerte de monture', async ({
  page,
}) => {
  await login(page, fixture.users[0]);
  await page.goto('/admin/evenements');
  const title = `Stage encadrement ${fixture.tag.replaceAll('-', '')}${'W'.repeat(65)}`;
  await page.getByLabel('Titre', { exact: true }).fill(title);
  await page.getByLabel('Moniteur responsable', { exact: true }).selectOption(fixture.users[1].id);
  await page.getByLabel('Espace réservé', { exact: true }).selectOption(fixture.space.id);
  await page.getByLabel('Capacité', { exact: true }).fill('6');
  await page
    .getByLabel('Début', { exact: true })
    .fill(await localInput(page, fixture.course.startAt));
  await page.getByLabel('Fin', { exact: true }).fill(await localInput(page, fixture.course.endAt));
  const post = () =>
    page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/events') && res.request().method() === 'POST'
    );
  let response = post();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  expect((await response).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText('déjà réservé par un cours');
  await expect(page.getByLabel('Titre', { exact: true })).toHaveValue(title);
  await page
    .getByLabel('Début', { exact: true })
    .fill(await localInput(page, fixture.course.endAt));
  await page
    .getByLabel('Fin', { exact: true })
    .fill(await localInput(page, new Date(fixture.course.endAt.getTime() + 3600000)));
  response = post();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  const created = await response;
  expect(created.status()).toBe(201);
  const event = (await created.json()).event;
  fixture.eventIds.push(event.id);
  await prisma.eventRegistration.create({
    data: {
      eventId: event.id,
      riderId: fixture.rider.id,
      horseId: fixture.horse.id,
      status: 'confirmed',
    },
  });
  await page.goto(`/admin/cavalerie/${fixture.horse.id}`);
  const status = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/v1/horses/${fixture.horse.id}`) && res.request().method() === 'PATCH'
  );
  await page.getByLabel('Statut', { exact: true }).selectOption('rest');
  expect((await status).status()).toBe(200);
  await expect
    .poll(() =>
      prisma.notification.count({
        where: { userId: fixture.users[1].id, type: 'horse_assignment_attention' },
      })
    )
    .toBe(1);
  const menu = page.getByRole('button', { name: 'Ouvrir le menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  const loggedOut = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/logout') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  expect((await loggedOut).status()).toBe(204);
  await login(page, fixture.users[1]);
  await page.goto('/moniteur/notifications');
  await expect(page.getByText('Remplacement de monture à terminer', { exact: true })).toBeVisible();
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  const link = page.locator('a[href="/moniteur/evenements"]').filter({ hasText: 'Ouvrir le lien' });
  await link.click();
  await expect(
    page.getByRole('heading', { name: 'Mes stages et événements', exact: true })
  ).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(page.getByText(/Cavalier stage Fictif.*Monture à attribuer/)).toBeVisible();
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});
