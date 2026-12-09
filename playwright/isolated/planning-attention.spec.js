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
  for (const [name, role] of [
    ['Admin', 'admin'],
    ['Moniteur suspendu', 'instructor'],
    ['Remplaçant libre', 'instructor'],
    ['Remplaçant occupé', 'instructor'],
    ['Famille', 'client'],
  ])
    users.push(
      await prisma.user.create({
        data: {
          email: `attention-${users.length}-${tag}@browser-test.local`,
          firstName: name,
          lastName: tag,
          role,
          passwordHash,
        },
      })
    );
  const family = await prisma.family.create({ data: { userId: users[4].id } });
  const rider = await prisma.rider.create({
    data: { familyId: family.id, firstName: 'Cavalier', lastName: 'Attention fictif' },
  });
  const spaces = [];
  for (const name of ['Manège suivi', 'Carrière occupée'])
    spaces.push(
      await prisma.space.create({ data: { name: `${name} ${tag}`, type: 'indoor', capacity: 8 } })
    );
  const horse = await prisma.horse.create({ data: { name: `Monture conservée ${tag}` } });
  const startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  const title = `Cours-${tag.replaceAll('-', '')}-${'W'.repeat(70)}`;
  const course = await prisma.course.create({
    data: {
      title,
      instructorId: users[1].id,
      spaceId: spaces[0].id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      status: 'scheduled',
      capacity: 6,
    },
  });
  const busy = await prisma.course.create({
    data: {
      title: `Indisponibilité ${tag}`,
      instructorId: users[3].id,
      spaceId: spaces[1].id,
      startAt,
      endAt: course.endAt,
      status: 'scheduled',
      capacity: 6,
    },
  });
  const event = await prisma.event.create({
    data: {
      title: `Stage suivi ${tag}`,
      type: 'stage',
      instructorId: users[1].id,
      spaceId: spaces[0].id,
      startAt: new Date(startAt.getTime() + 2 * 3600000),
      endAt: new Date(startAt.getTime() + 3 * 3600000),
      capacity: 6,
    },
  });
  const enrollment = await prisma.courseEnrollment.create({
    data: { courseId: course.id, riderId: rider.id, horseId: horse.id },
  });
  const registration = await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, horseId: horse.id, status: 'confirmed' },
  });
  fixture = { users, family, rider, spaces, horse, course, busy, event, enrollment, registration };
});
test.beforeEach(async () => {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
});
test.afterAll(async () => {
  if (fixture) {
    const ids = fixture.users.map((user) => user.id);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: ids } } });
    await prisma.eventRegistration.delete({ where: { id: fixture.registration.id } });
    await prisma.event.delete({ where: { id: fixture.event.id } });
    await prisma.courseEnrollment.delete({ where: { id: fixture.enrollment.id } });
    await prisma.course.deleteMany({ where: { id: { in: [fixture.course.id, fixture.busy.id] } } });
    await prisma.horse.delete({ where: { id: fixture.horse.id } });
    await prisma.rider.delete({ where: { id: fixture.rider.id } });
    await prisma.family.delete({ where: { id: fixture.family.id } });
    await prisma.space.deleteMany({
      where: { id: { in: fixture.spaces.map((space) => space.id) } },
    });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});

test('suspendre un moniteur signale ses séances et permet un remplacement sans altérer les inscrits', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(fixture.users[0].email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  const loggedIn = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await loggedIn).status()).toBe(200);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/clients');
  const member = page
    .locator('li')
    .filter({ has: page.getByText(fixture.users[1].email, { exact: false }) });
  await member.getByRole('button', { name: 'Suspendre', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Aucune séance n’est annulée automatiquement');
  const banned = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/admin/members/${fixture.users[1].id}/ban`) &&
      res.request().method() === 'POST'
  );
  await dialog.getByRole('button', { name: 'Suspendre', exact: true }).click();
  expect((await banned).status()).toBe(204);
  await page.getByRole('link', { name: 'Vérifier l’encadrement', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Encadrement à vérifier', exact: true });
  await expect(panel.getByText(fixture.course.title, { exact: true })).toBeVisible();
  await expect(panel).toContainText('1 inscription(s) active(s)');
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  const select = panel.getByLabel('Nouveau responsable', { exact: true });
  expect((await select.boundingBox()).width).toBeGreaterThan(180);
  await select.selectOption(fixture.users[3].id);
  const patchedCourse = () =>
    page.waitForResponse(
      (res) =>
        res.url().endsWith(`/courses/${fixture.course.id}`) && res.request().method() === 'PATCH'
    );
  let response = patchedCourse();
  await panel.getByRole('button', { name: 'Remplacer le responsable', exact: true }).click();
  expect((await response).status()).toBe(409);
  await expect(panel.getByRole('alert')).toContainText('encadre déjà un cours');
  await expect(select).toHaveValue(fixture.users[3].id);
  await page.screenshot({
    path: test.info().outputPath('encadrement-conflit.png'),
    fullPage: true,
  });
  await select.selectOption(fixture.users[2].id);
  response = patchedCourse();
  await panel.getByRole('button', { name: 'Remplacer le responsable', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(panel).toContainText('Aucune séance à vérifier');
  await expect(panel).toContainText('Cours : 0 · Stages et événements : 1');
  await panel.getByLabel('Type de suivi', { exact: true }).selectOption('event');
  await expect(panel.getByText(fixture.event.title, { exact: true })).toBeVisible();
  await panel.getByLabel('Nouveau responsable', { exact: true }).selectOption(fixture.users[2].id);
  const patchedEvent = page.waitForResponse(
    (res) => res.url().endsWith(`/events/${fixture.event.id}`) && res.request().method() === 'PATCH'
  );
  await panel.getByRole('button', { name: 'Remplacer le responsable', exact: true }).click();
  expect((await patchedEvent).status()).toBe(200);
  await expect(panel).toContainText('Aucune séance à vérifier');
  expect(
    await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: fixture.enrollment.id } })
  ).toEqual(fixture.enrollment);
  expect(
    await prisma.eventRegistration.findUniqueOrThrow({ where: { id: fixture.registration.id } })
  ).toEqual(fixture.registration);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Encadrement à vérifier' })).toContainText(
    'Aucune séance à vérifier'
  );
});
