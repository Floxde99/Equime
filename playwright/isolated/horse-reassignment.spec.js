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
// Chaque fichier possède sa connexion : Playwright peut réutiliser un worker dont un autre
// afterAll a fermé le singleton API. Ne pas dépendre de l'ordre ou d'un redémarrage du worker.
const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
let fixture;

test.beforeAll(async () => {
  const tag = randomUUID();
  const passwordHash = await hashPassword('MotDePasse123');
  const admin = await prisma.user.create({
    data: {
      email: `admin-reassignment-${tag}@browser-test.local`,
      passwordHash,
      firstName: 'Admin',
      lastName: 'Fictif',
      role: 'admin',
    },
  });
  const user = await prisma.user.create({
    data: {
      email: `family-reassignment-${tag}@browser-test.local`,
      passwordHash,
      firstName: 'Famille',
      lastName: 'Fictive',
      role: 'client',
    },
  });
  const family = await prisma.family.create({ data: { userId: user.id } });
  const rider = await prisma.rider.create({
    data: {
      familyId: family.id,
      firstName: 'Cavalier',
      lastName: 'Fictif',
      birthdate: new Date('2012-01-01'),
      level: 'galop_2',
    },
  });
  const space = await prisma.space.create({
    data: { name: `Manège remplacement ${tag}`, type: 'indoor', capacity: 8 },
  });
  const startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  const course = await prisma.course.create({
    data: {
      title: `Cours remplacement ${tag}`,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      instructorId: admin.id,
      spaceId: space.id,
      status: 'scheduled',
      capacity: 8,
    },
  });
  const original = await prisma.horse.create({ data: { name: `Original ${tag}` } });
  const replacement = await prisma.horse.create({ data: { name: `Remplaçant ${tag}` } });
  const enrollment = await prisma.courseEnrollment.create({
    data: {
      courseId: course.id,
      riderId: rider.id,
      horseId: original.id,
      horseAssignedAt: new Date(),
    },
  });
  fixture = { admin, user, family, rider, space, course, original, replacement, enrollment };
});
test.beforeEach(async () => {
  const rateKeys = await redis.keys('rl:*');
  if (rateKeys.length) await redis.del(...rateKeys);
  await prisma.horseReassignmentTask.deleteMany({
    where: { kind: 'course', parentId: fixture.course.id },
  });
  await prisma.notification.deleteMany({ where: { userId: fixture.admin.id } });
  await prisma.horse.updateMany({
    where: { id: { in: [fixture.original.id, fixture.replacement.id] } },
    data: { status: 'fit' },
  });
  await prisma.courseEnrollment.update({
    where: { id: fixture.enrollment.id },
    data: { horseId: fixture.original.id, horseAssignedAt: new Date() },
  });
});
test.afterAll(async () => {
  if (fixture) {
    const ids = [fixture.admin.id, fixture.user.id];
    await prisma.horseReassignmentTask.deleteMany({
      where: { kind: 'course', parentId: fixture.course.id },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: ids } } });
    await prisma.courseEnrollment.deleteMany({ where: { courseId: fixture.course.id } });
    await prisma.course.delete({ where: { id: fixture.course.id } });
    await prisma.horse.deleteMany({
      where: { id: { in: [fixture.original.id, fixture.replacement.id] } },
    });
    await prisma.rider.delete({ where: { id: fixture.rider.id } });
    await prisma.family.delete({ where: { id: fixture.family.id } });
    await prisma.space.delete({ where: { id: fixture.space.id } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});
async function restHorse(page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(fixture.admin.email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  const login = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await login).status()).toBe(200);
  await expect(page.getByRole('heading', { name: "Vue d'ensemble", exact: true })).toBeVisible();
  await page.goto(`/admin/cavalerie/${fixture.original.id}`);
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/v1/horses/${fixture.original.id}`) &&
      res.request().method() === 'PATCH'
  );
  await page.getByLabel('Statut', { exact: true }).selectOption('rest');
  const updated = await response;
  expect(updated.status()).toBe(200);
  expect((await updated.json()).horse.reassignment.futureCount).toBe(1);
  await expect(
    page.getByRole('status').filter({ hasText: 'remplacement automatique en cours' })
  ).toBeVisible();
}

test('la mise au repos remplace automatiquement la monture du cours futur sans désinscrire le cavalier', async ({
  page,
}) => {
  await restHorse(page);
  await expect
    .poll(
      async () =>
        (await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: fixture.enrollment.id } }))
          .horseId
    )
    .toBe(fixture.replacement.id);
  expect(
    (await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: fixture.enrollment.id } }))
      .releasedAt
  ).toBeNull();
  expect(
    await prisma.notification.count({
      where: { userId: fixture.admin.id, type: 'horse_assignment_attention' },
    })
  ).toBe(0);
  await page.reload();
  await expect(page.getByLabel('Statut', { exact: true })).toHaveValue('rest');
});

test('sans monture disponible la cloche conserve une alerte lisible et les inscriptions du cours', async ({
  page,
}) => {
  await prisma.horse.update({
    where: { id: fixture.replacement.id },
    data: { status: 'unavailable' },
  });
  await restHorse(page);
  await expect
    .poll(
      async () =>
        (
          await prisma.horseReassignmentTask.findUnique({
            where: { kind_parentId: { kind: 'course', parentId: fixture.course.id } },
          })
        )?.outcome
    )
    .toBe('needs_action');
  expect(
    (await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: fixture.enrollment.id } }))
      .horseId
  ).toBeNull();
  await page.goto('/admin/notifications');
  await expect(page.getByText('Remplacement de monture à terminer', { exact: true })).toBeVisible();
  await expect(page.getByText(/Les inscriptions sont conservées/)).toBeVisible();
  expect(await prisma.courseEnrollment.count({ where: { courseId: fixture.course.id } })).toBe(1);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});
