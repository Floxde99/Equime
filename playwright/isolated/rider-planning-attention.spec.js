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
let fixtureTag;
test.beforeAll(async ({ request }) => {
  const tag = randomUUID();
  fixtureTag = tag;
  const passwordHash = await hashPassword('MotDePasse123');
  const users = [];
  for (const role of ['admin', 'instructor', 'client'])
    users.push(
      await prisma.user.create({
        data: {
          email: `rider-level-${role}-${tag}@browser-test.local`,
          firstName: role,
          lastName: 'Niveaux fictifs',
          address: 'Adresse fictive de facturation',
          role,
          passwordHash,
        },
      })
    );
  const family = await prisma.family.create({ data: { userId: users[2].id } });
  const rider = await prisma.rider.create({
    data: {
      familyId: family.id,
      firstName: 'Cavalier',
      lastName: `Niveau-${tag}`,
      birthdate: new Date('2012-01-01'),
      level: 'galop_3',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  const space = await prisma.space.create({
    data: { name: `Lieu niveaux ${tag}`, type: 'indoor', capacity: 8 },
  });
  const horse = await prisma.horse.create({
    data: { name: `Monture niveaux ${tag}`, minLevel: 'galop_2', maxLevel: 'galop_3' },
  });
  let startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  if (
    [6, 7].includes(startAt.getUTCMonth()) ||
    (startAt.getUTCMonth() === 5 && startAt.getUTCDate() > 1)
  )
    startAt = new Date(`${startAt.getUTCFullYear()}-09-05T10:00:00Z`);
  const year = startAt.getUTCFullYear() - (startAt.getUTCMonth() < 8 ? 1 : 0);
  const season = await prisma.schoolSeason.create({
    data: {
      name: `__rider_levels_${tag}`,
      schoolZone: 'B',
      startOn: new Date(`${year}-09-01`),
      endOn: new Date(`${year + 1}-06-30`),
      publishedAt: new Date(),
    },
  });
  const plan = await prisma.subscriptionPlan.create({
    data: { name: `__rider_levels_${tag}`, priceCents: 10000, sessionsPerWeek: 1 },
  });
  const offer = await prisma.seasonOffer.create({
    data: { seasonId: season.id, planId: plan.id, period: 0, priceCents: 10000, sessionCount: 10 },
  });
  const contract = await prisma.riderContract.create({
    data: {
      riderId: rider.id,
      seasonId: season.id,
      offerId: offer.id,
      period: 0,
      planName: plan.name,
      sessionsPerWeek: 1,
      startsOn: season.startOn,
      endsOn: season.endOn,
      expiresOn: season.endOn,
      priceCents: 10000,
      discountCents: 0,
      totalCents: 10000,
      sessionCount: 10,
      remainingSessions: 10,
      paymentCount: 10,
    },
  });
  const course = await prisma.course.create({
    data: {
      title: `Cours niveaux ${tag}`,
      instructorId: users[1].id,
      spaceId: space.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      minLevel: 'galop_2',
      maxLevel: 'galop_3',
      capacity: 6,
      status: 'scheduled',
    },
  });
  const event = await prisma.event.create({
    data: {
      title: `Stage niveaux ${tag}`,
      type: 'stage',
      instructorId: users[1].id,
      spaceId: space.id,
      startAt: new Date(startAt.getTime() + 2 * 3600000),
      endAt: new Date(startAt.getTime() + 3 * 3600000),
      priceCents: 4900,
      capacity: 6,
    },
  });
  // Recette de panne opt-in : vérifier le teardown avant la création de fixture.
  // Le fichier exige déjà les adresses exactes PostgreSQL/Redis jetables.
  if (process.env.E2E_RIDER_SETUP_FAILURE === 'after-event')
    throw new Error('Panne de setup de niveaux injectée après les écritures de fixture');
  const login = await request.post('/api/v1/auth/login', {
    data: { email: users[2].email, password: 'MotDePasse123' },
  });
  expect(login.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  const booking = await request.post(`/api/v1/courses/${course.id}/enrollments`, {
    headers,
    data: { riderId: rider.id },
  });
  expect(booking.status()).toBe(201);
  const enrollment = await prisma.courseEnrollment.update({
    where: { id: (await booking.json()).enrollment.id },
    data: { horseId: horse.id },
  });
  const registered = await request.post(`/api/v1/events/${event.id}/registrations`, {
    headers,
    data: { riderId: rider.id },
  });
  expect(registered.status()).toBe(201);
  const registration = await prisma.eventRegistration.update({
    where: { id: (await registered.json()).registration.id },
    data: { horseId: horse.id },
  });
  const item = await prisma.invoiceItem.findUniqueOrThrow({
    where: { eventRegistrationId: registration.id },
  });
  const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } });
  fixture = {
    users,
    family,
    rider,
    space,
    horse,
    season,
    plan,
    contract,
    course,
    event,
    enrollment,
    registration,
    invoice,
  };
});
test.beforeEach(async () => {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
});
test.afterAll(async () => {
  try {
    if (!fixtureTag) return;
    // Disponible dès le début du setup, même si celui-ci échoue avant fixture = ….
    const emails = ['admin', 'instructor', 'client'].map(
      (role) => `rider-level-${role}-${fixtureTag}@browser-test.local`
    );
    const ids = (
      await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } })
    ).map((user) => user.id);
    const userIds = { in: ids };
    const family = { userId: userIds };
    const rider = { family };
    // Lot atomique, sans dépendre de la complétude des objets en mémoire.
    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { userId: userIds } }),
      prisma.notificationPreference.deleteMany({ where: { userId: userIds } }),
      prisma.invoiceItem.deleteMany({ where: { invoice: { family } } }),
      prisma.invoice.deleteMany({ where: { family } }),
      prisma.eventRegistration.deleteMany({ where: { event: { instructorId: userIds } } }),
      prisma.event.deleteMany({ where: { instructorId: userIds } }),
      prisma.courseEnrollment.deleteMany({ where: { course: { instructorId: userIds } } }),
      prisma.course.deleteMany({ where: { instructorId: userIds } }),
      prisma.riderContract.deleteMany({ where: { rider } }),
      prisma.schoolSeason.deleteMany({ where: { name: `__rider_levels_${fixtureTag}` } }),
      prisma.subscriptionPlan.deleteMany({ where: { name: `__rider_levels_${fixtureTag}` } }),
      prisma.horse.deleteMany({ where: { name: `Monture niveaux ${fixtureTag}` } }),
      prisma.rider.deleteMany({ where: { family } }),
      prisma.family.deleteMany({ where: family }),
      prisma.space.deleteMany({ where: { name: `Lieu niveaux ${fixtureTag}` } }),
      prisma.refreshToken.deleteMany({ where: { userId: userIds } }),
      prisma.user.deleteMany({ where: { id: userIds } }),
    ]);
  } finally {
    await prisma.$disconnect();
    redis.disconnect();
  }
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
  await expect(page).toHaveURL(user.role === 'admin' ? /\/admin$/ : /\/app$/);
}
test('corriger le niveau conserve séance, monture et facture et signale les incompatibilités au club', async ({
  page,
}) => {
  await login(page, fixture.users[2]);
  await page.goto('/app/cavaliers');
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByLabel('Niveau', { exact: true }).selectOption('galop_1');
  const updated = page.waitForResponse(
    (res) => res.url().endsWith(`/riders/${fixture.rider.id}`) && res.request().method() === 'PATCH'
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await updated).status()).toBe(200);
  await expect(page.getByRole('status')).toContainText(
    'Les réservations existantes sont conservées'
  );
  await page.reload();
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(page.getByLabel('Niveau', { exact: true })).toHaveValue('galop_1');
  const menu = page.getByRole('button', { name: 'Ouvrir le menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  const logout = page.waitForResponse(
    (res) => res.url().endsWith('/auth/logout') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  expect((await logout).status()).toBe(204);
  await login(page, fixture.users[0]);
  const panel = page.getByRole('region', { name: 'Encadrement à vérifier', exact: true });
  await expect(panel).toContainText('Participations : 2');
  await panel.getByLabel('Type de suivi', { exact: true }).selectOption('rider');
  await expect(panel.getByText(fixture.course.title, { exact: true })).toBeVisible();
  await expect(panel.getByText(fixture.event.title, { exact: true })).toBeVisible();
  await expect(panel).toContainText('hors de la plage du cours');
  await expect(panel).toContainText('inférieur au minimum');
  await expect(
    panel.getByRole('button', { name: 'Remplacer le responsable', exact: true })
  ).toHaveCount(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await page.screenshot({ path: test.info().outputPath('niveaux-a-verifier.png'), fullPage: true });
  await page.goto('/admin/planning');
  const audited = page.waitForResponse(
    (res) => res.url().endsWith('/admin/compatibility-audit') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: "Lancer l'audit compatibilité", exact: true }).click();
  expect((await audited).status()).toBe(200);
  await expect(page.getByText("Rapport d'audit", { exact: true })).toBeVisible();
  await expect(page.getByText(/Niveau du cavalier hors de la plage du cours/)).toBeVisible();
  await expect(page.getByText(/Cavalier sous le niveau minimum du cheval/)).toBeVisible();
  expect(
    await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: fixture.enrollment.id } })
  ).toEqual(fixture.enrollment);
  expect(
    await prisma.eventRegistration.findUniqueOrThrow({ where: { id: fixture.registration.id } })
  ).toEqual(fixture.registration);
  expect(
    (await prisma.riderContract.findUniqueOrThrow({ where: { id: fixture.contract.id } }))
      .remainingSessions
  ).toBe(9);
  expect(await prisma.invoice.findUniqueOrThrow({ where: { id: fixture.invoice.id } })).toEqual(
    fixture.invoice
  );
});
