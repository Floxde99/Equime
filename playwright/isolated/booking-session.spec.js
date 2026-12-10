import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { URL, URLSearchParams } from 'node:url';

import { clubCivilTime, clubInstantFromCivil } from '@equime/shared';
import { expect, test } from '@playwright/test';

if (
  process.env.DATABASE_URL !==
  'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test'
) {
  throw new Error('Ces fixtures exigent la base de test locale isolée');
}
const { prisma } = await import('../../apps/api/src/lib/prisma.js');
const { hashPassword } = await import('../../apps/api/src/lib/passwords.js');
const { hashToken, issueTokenPair } = await import('../../apps/api/src/services/tokenService.js');
const { updateMe } = await import('../../apps/api/src/services/authService.js');
const { redis } = await import('../../apps/api/src/lib/redis.js');
const { invalidatePlanningCache } = await import('../../apps/api/src/services/planningCache.js');
const { horseWeek } = await import('../../apps/api/src/lib/horseWeeks.js');
const { resetRateLimits } = await import('../../apps/api/src/tests/helpers.js');
const { createBookingContract, nextSchoolCourseStart } =
  await import('../../apps/api/src/tests/coreHelpers.js');
const { createSchoolSeason, saveSeasonOffer, publishSchoolSeason, unpublishSchoolSeason } =
  await import('../../apps/api/src/services/seasonService.js');
const { quoteFamilyContracts, createFamilyContracts } =
  await import('../../apps/api/src/services/contractService.js');
const { createVolunteerMission, signupVolunteerMission } =
  await import('../../apps/api/src/services/volunteerService.js');

let fixture;
const invalidQueryResults = new WeakMap();
test.beforeEach(async ({ page }) => {
  await resetRateLimits();
  invalidQueryResults.set(page, 0);
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Query data cannot be undefined')) {
      invalidQueryResults.set(page, invalidQueryResults.get(page) + 1);
    }
  });
});
test.afterEach(async ({ page }) => {
  expect(
    invalidQueryResults.get(page),
    'Aucune requête TanStack ne doit résoudre à undefined'
  ).toBe(0);
});
test.beforeAll(async () => {
  await resetRateLimits();
  const tag = randomUUID();
  const passwordHash = await hashPassword('MotDePasse123');
  const users = await Promise.all(
    ['A', 'B', 'Admin', 'Moniteur'].map((label) =>
      prisma.user.create({
        data: {
          email: `${label.toLowerCase()}-${tag}@browser-test.local`,
          firstName: label === 'A' ? 'Alice' : label === 'B' ? 'Bruno' : 'Admin',
          lastName: 'Navigateur',
          address: 'Adresse fictive navigateur',
          passwordHash,
          role: label === 'Admin' ? 'admin' : label === 'Moniteur' ? 'instructor' : 'client',
        },
      })
    )
  );
  const [familyA, familyB] = await Promise.all(
    users.slice(0, 2).map((user, index) =>
      prisma.family.create({
        data: { userId: user.id, sessionQuota: index === 0 ? 7 : 2 },
      })
    )
  );
  const riders = await Promise.all(
    [familyA, familyB].map((family, index) =>
      prisma.rider.create({
        data: {
          familyId: family.id,
          firstName: index === 0 ? 'Camille' : 'Bastien',
          lastName: 'Navigateur',
          birthdate: new Date('2012-06-01'),
          level: 'galop_2',
          medicalCertificateStatus: 'approved',
          licenseStatus: 'approved',
        },
      })
    )
  );
  const space = await prisma.space.create({
    data: { name: `Manège ${tag}`, type: 'indoor', capacity: 6 },
  });
  const startAt = nextSchoolCourseStart(2);
  startAt.setUTCHours(10, 0, 0, 0);
  const course = await prisma.course.create({
    data: {
      title: `Cours navigateur ${tag.slice(0, 8)}`,
      instructorId: users[2].id,
      spaceId: space.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      capacity: 1,
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
      status: 'scheduled',
    },
  });
  const plan = await prisma.subscriptionPlan.create({
    data: { name: `Formule navigateur ${tag.slice(0, 8)}`, priceCents: 4900, sessionsPerWeek: 1 },
  });
  const initialContracts = [];
  for (const [index, rider] of riders.entries())
    initialContracts.push(await createBookingContract(rider.id, startAt, index === 0 ? 7 : 2));
  const bookingOffer = await prisma.seasonOffer.findUniqueOrThrow({
    where: { id: initialContracts[0].offerId },
  });
  fixture = {
    users,
    families: [familyA, familyB],
    riders,
    space,
    course,
    plan,
    seasonName: `Saison navigateur ${tag}`,
    bookingSeasonId: initialContracts[0].seasonId,
    bookingPlanId: bookingOffer.planId,
    extraCourseIds: [],
    extraSpaceIds: [],
    horseIds: [],
    missionIds: [],
    eventIds: [],
    extraSeasonIds: [],
  };
});

test.afterAll(async () => {
  if (fixture) {
    const userIds = fixture.users.map((user) => user.id);
    const familyIds = fixture.families.map((family) => family.id);
    const courseIds = [fixture.course.id, ...fixture.extraCourseIds];
    await prisma.incident.deleteMany({ where: { reportedById: { in: userIds } } });
    await prisma.horseReassignmentTask.deleteMany({
      where: {
        OR: [
          { kind: 'course', parentId: { in: courseIds } },
          { kind: 'event', parentId: { in: fixture.eventIds } },
        ],
      },
    });
    await prisma.adminAuditLog.deleteMany({
      where: { riderId: { in: fixture.riders.map((rider) => rider.id) } },
    });
    await prisma.volunteerSignup.deleteMany({ where: { missionId: { in: fixture.missionIds } } });
    await prisma.volunteerMission.deleteMany({ where: { id: { in: fixture.missionIds } } });
    await prisma.courseEnrollment.deleteMany({ where: { courseId: { in: courseIds } } });
    await prisma.invoiceItem.deleteMany({ where: { invoice: { familyId: { in: familyIds } } } });
    await prisma.invoice.deleteMany({ where: { familyId: { in: familyIds } } });
    await prisma.eventRegistration.deleteMany({ where: { eventId: { in: fixture.eventIds } } });
    await prisma.event.deleteMany({ where: { id: { in: fixture.eventIds } } });
    await prisma.horse.deleteMany({ where: { id: { in: fixture.horseIds } } });
    await prisma.riderContract.deleteMany({ where: { rider: { familyId: { in: familyIds } } } });
    await prisma.schoolSeason.deleteMany({ where: { name: fixture.seasonName } });
    await prisma.schoolSeason.deleteMany({ where: { id: { in: fixture.extraSeasonIds } } });
    await prisma.schoolSeason.delete({ where: { id: fixture.bookingSeasonId } });
    await prisma.subscriptionPlan.delete({ where: { id: fixture.bookingPlanId } });
    await prisma.subscriptionPlan.delete({ where: { id: fixture.plan.id } });
    await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.rider.deleteMany({
      where: { id: { in: fixture.riders.map((rider) => rider.id) } },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.passwordResetToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.family.deleteMany({
      where: { id: { in: fixture.families.map((family) => family.id) } },
    });
    await prisma.space.deleteMany({
      where: { id: { in: [fixture.space.id, ...fixture.extraSpaceIds] } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});

async function login(page, user, checkInvalidPassword = false) {
  // Après logout, le formulaire est déjà affiché : conserver le document et ses caches.
  if (new URL(page.url()).pathname !== '/login') await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  if (checkInvalidPassword) {
    await page.getByLabel('Mot de passe').fill('incorrect');
    const rejected = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    expect((await rejected).status()).toBe(401);
    await expect(page.getByRole('alert')).toContainText('Email ou mot de passe incorrect');
    await expect(page.getByLabel('Email')).toHaveValue(user.email);
  }
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  const accepted = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await accepted).status()).toBe(200);
  await expect(
    page.getByRole('heading', {
      name: user.role === 'admin' ? "Vue d'ensemble" : new RegExp(`Bonjour, ${user.firstName}`),
    })
  ).toBeVisible();
}

/** Stage nominal avec ressources propres, pour isoler les parcours financiers et cavaliers. */
async function createBrowserStage(data) {
  const tag = randomUUID();
  const coach = await prisma.user.create({
    data: {
      email: `stage-${tag}@browser-test.local`,
      firstName: 'Responsable',
      lastName: 'Stage',
      role: 'instructor',
      passwordHash: fixture.users[3].passwordHash,
    },
  });
  fixture.users.push(coach);
  const space = await prisma.space.create({
    data: { name: `Stage navigateur ${tag}`, type: 'indoor', capacity: data.capacity },
  });
  fixture.extraSpaceIds.push(space.id);
  return prisma.event.create({ data: { ...data, instructorId: coach.id, spaceId: space.id } });
}

async function openMenuIfMobile(page) {
  const opener = page.getByRole('button', { name: 'Ouvrir le menu', exact: true });
  if (await opener.isVisible()) await opener.click();
}

async function logout(page) {
  await openMenuIfMobile(page);
  const response = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/logout') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  expect((await response).status()).toBe(204);
  await expect(page.getByRole('heading', { name: 'Connexion', exact: true })).toBeVisible();
}

/** Préconditions propres à chaque parcours, créées par les services métier réels. */
async function contractScenario(
  offsetYears,
  subscribed = false,
  billingAddress = 'Adresse fictive contrats'
) {
  const year = new Date().getUTCFullYear() + offsetYears;
  const user = await prisma.user.create({
    data: {
      email: `contracts-${randomUUID()}@browser-test.local`,
      firstName: 'Contrats',
      lastName: 'Navigateur',
      address: billingAddress,
      role: 'client',
      passwordHash: fixture.users[0].passwordHash,
    },
  });
  fixture.users.push(user);
  const family = await prisma.family.create({ data: { userId: user.id, sessionQuota: 0 } });
  fixture.families.push(family);
  const riders = [];
  for (const firstName of ['Camille', 'Léa']) {
    const rider = await prisma.rider.create({
      data: {
        familyId: family.id,
        firstName,
        lastName: 'Navigateur',
        birthdate: new Date('2012-06-01'),
        level: 'galop_2',
        medicalCertificateStatus: 'approved',
        licenseStatus: 'approved',
      },
    });
    riders.push(rider);
    fixture.riders.push(rider);
  }
  const threeDays = [`${year}-09-05`, `${year + 1}-01-05`, `${year + 1}-04-05`];
  const tenDays = Array.from({ length: 10 }, (_, index) => {
    const month = 8 + index;
    return `${year + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-05`;
  });
  const season = await createSchoolSeason({
    name: `Précondition contrats ${randomUUID()}`,
    schoolZone: 'B',
    startOn: `${year}-09-05`,
    endOn: `${year + 1}-06-25`,
    firstTermEndsOn: `${year}-12-18`,
    secondTermEndsOn: `${year + 1}-03-20`,
    closures: [{ label: 'Vacances de test', startOn: `${year}-10-18`, resumeOn: `${year}-11-03` }],
    paymentSchedules: [
      { installments: 3, dueDays: threeDays },
      { installments: 10, dueDays: tenDays },
    ],
  });
  fixture.extraSeasonIds.push(season.id);
  const offer = await saveSeasonOffer(season.id, {
    planId: fixture.plan.id,
    period: 0,
    priceCents: 99900,
    sessionCount: 32,
  });
  const published = await publishSchoolSeason(season.id);
  const selections = riders.map((rider, index) => ({
    riderId: rider.id,
    offerId: offer.id,
    paymentCount: index === 0 ? 10 : 3,
  }));
  let result;
  if (subscribed) {
    const input = { seasonId: season.id, selections };
    const quote = await quoteFamilyContracts(family.id, input);
    expect(quote.totalCents).toBe(199800);
    result = await createFamilyContracts(family.id, {
      ...input,
      expectedTotalCents: quote.totalCents,
      expectedQuoteFingerprint: quote.fingerprint,
    });
  }
  return { year, user, family, riders, season: published, ...result };
}

async function volunteerScenario(signedUp = false) {
  const startAt = new Date(Date.now() + 7 * 86400000);
  const mission = await createVolunteerMission({
    title: `Mission navigateur ${randomUUID()}`,
    startAt,
    endAt: new Date(startAt.getTime() + 3600000),
    slots: 1,
  });
  fixture.missionIds.push(mission.id);
  if (signedUp) await signupVolunteerMission(mission.id, fixture.users[0].id);
  return mission;
}

async function navigate(page, name) {
  await openMenuIfMobile(page);
  await page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
}

function quotaPanel(page) {
  return page.locator('section').filter({ hasText: 'Séances par cavalier' });
}

test.describe('horloge des incidents à Marseille', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('le moniteur déclare un incident et le club le retrouve après résolution', async ({
    page,
  }) => {
    const courseId = fixture.course.id;
    const horse = await prisma.horse.create({ data: { name: 'Monture de déclaration' } });
    fixture.horseIds.push(horse.id);
    const enrollment = await prisma.courseEnrollment.create({
      data: { courseId, riderId: fixture.riders[0].id, horseId: horse.id },
    });
    await prisma.course.update({
      where: { id: courseId },
      data: {
        instructorId: fixture.users[3].id,
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
      },
    });
    await invalidatePlanningCache();
    try {
      await login(page, fixture.users[3]);
      await page.goto('/moniteur/incidents');
      const course = page.getByLabel('Cours (optionnel)');
      await course.selectOption(courseId);
      const rider = page.getByLabel('Cavalier (optionnel)');
      await rider.selectOption({ label: 'Camille Navigateur' });
      await page.getByLabel('Monture (optionnel)').selectOption({ label: horse.name });
      const time = page.getByLabel('Date / heure (Marseille)');
      await time.fill('2026-03-29T02:30');
      await page.getByLabel('Description').fill('Signalement synthétique pendant la séance.');
      const declare = page.getByRole('button', { name: 'Déclarer', exact: true });
      await declare.click();
      await expect(
        page.getByText('Cette heure n’existe pas à Marseille à cette date.')
      ).toBeVisible();
      expect(await prisma.incident.count({ where: { courseId } })).toBe(0);

      await time.fill('2026-10-25T02:30');
      await declare.click();
      await expect(page.getByText('Précisez à quel passage', { exact: false })).toBeVisible();
      await page.getByLabel('Passage de l’heure à Marseille').selectOption('1');
      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/v1/incidents') && response.request().method() === 'POST'
      );
      await declare.click();
      expect((await saved).status()).toBe(201);
      await expect(page.getByRole('status')).toContainText('Incident déclaré.');
      await expect(course).toHaveValue('');
      const incident = await prisma.incident.findFirstOrThrow({ where: { courseId } });
      expect(incident).toMatchObject({
        riderId: fixture.riders[0].id,
        horseId: horse.id,
        reportedById: fixture.users[3].id,
        occurredAt: new Date('2026-10-25T01:30:00.000Z'),
      });

      await logout(page);
      await login(page, fixture.users[2]);
      await page.goto('/admin/incidents');
      const row = page.getByRole('listitem').filter({ hasText: incident.description });
      await expect(row).toContainText(fixture.course.title);
      await expect(row).toContainText('Camille Navigateur');
      await expect(row).toContainText(horse.name);
      await expect(row.locator('time').first()).toContainText('02:30');
      const severity = page.getByLabel('Gravité', { exact: true });
      await severity.selectOption('critical');
      await expect(page.getByText('Aucun incident pour ces filtres.')).toBeVisible();
      await severity.selectOption('medium');
      await row.getByRole('button', { name: 'Résoudre', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Confirmer la résolution' });
      await dialog.getByRole('button', { name: 'Annuler' }).click();
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: 'Résoudre', exact: true }).click();
      await dialog.getByRole('button', { name: 'Résoudre l’incident' }).click();
      await expect(page.getByRole('status')).toContainText('Incident résolu.');
      await expect(row).toHaveCount(0);
      await page.getByLabel('Statut', { exact: true }).selectOption('resolved');
      await expect(row).toContainText('Résolu le');
      await page.reload();
      await page.getByLabel('Statut', { exact: true }).selectOption('resolved');
      await expect(row).toContainText(horse.name);
      const resolved = await prisma.incident.findUniqueOrThrow({ where: { id: incident.id } });
      expect(resolved.status).toBe('resolved');
      await expect(row.locator('time').last()).toHaveAttribute(
        'datetime',
        resolved.resolvedAt.toISOString()
      );
    } finally {
      await prisma.courseEnrollment.delete({ where: { id: enrollment.id } });
      await prisma.course.update({
        where: { id: courseId },
        data: {
          instructorId: fixture.course.instructorId,
          startAt: fixture.course.startAt,
          endAt: fixture.course.endAt,
        },
      });
      await invalidatePlanningCache();
    }
  });
});

test('l’appel explique un changement de moniteur et actualise les séances', async ({ page }) => {
  const courseId = fixture.course.id;
  const assigned = fixture.users[3].id;
  await prisma.course.update({ where: { id: courseId }, data: { instructorId: assigned } });
  await invalidatePlanningCache();
  try {
    await login(page, fixture.users[3]);
    await page.goto('/moniteur/appel');
    const selector = page.getByLabel('Cours', { exact: true });
    const option = selector.locator(`option[value="${courseId}"]`);
    await expect(option).toHaveCount(1);

    await prisma.course.update({
      where: { id: courseId },
      data: { instructorId: fixture.users[2].id },
    });
    await invalidatePlanningCache();
    const denied = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/courses/${courseId}/enrollments`) && response.status() === 404
    );
    await selector.selectOption(courseId);
    await denied;
    await expect(page.getByRole('alert')).toContainText('Cette séance ne vous est plus accessible');
    await expect(page.getByText('Aucun cavalier inscrit sur cette séance.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
    await expect(option).toHaveCount(0);
    await expect(selector).toHaveValue('');
  } finally {
    await prisma.course.update({
      where: { id: courseId },
      data: { instructorId: fixture.users[2].id },
    });
    await invalidatePlanningCache();
  }
});

test.describe('grille du planning à Marseille', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('le planning structure réserve les commandes aux cours du moniteur', async ({ page }) => {
    const civilDay = new Date(clubCivilTime(new Date())).toISOString().slice(0, 10);
    const startAt = clubInstantFromCivil(Date.parse(`${civilDay}T10:00Z`));
    const endAt = new Date(startAt.getTime() + 3600000);
    const own = await prisma.course.create({
      data: {
        title: 'Cours affecté au moniteur',
        instructorId: fixture.users[3].id,
        spaceId: fixture.space.id,
        startAt,
        endAt,
        capacity: 4,
        status: 'scheduled',
      },
    });
    fixture.extraCourseIds.push(own.id);
    const other = await prisma.course.create({
      data: {
        title: 'Cours d’un autre responsable',
        instructorId: fixture.users[2].id,
        spaceId: fixture.space.id,
        startAt,
        endAt,
        capacity: 4,
        status: 'scheduled',
      },
    });
    fixture.extraCourseIds.push(other.id);

    await login(page, fixture.users[3]);
    await page.goto('/moniteur/planning');
    const selector = page.getByLabel('Séance', { exact: true });
    const ownOption = selector.locator(`option[value="${own.id}"]`);
    await expect(ownOption).toHaveCount(1);
    await expect(ownOption).toContainText('10:00');
    const calendar = page.locator('.equime-fc-wrap');
    await expect(calendar).toContainText('Horaires de Marseille');
    await expect(calendar.locator('[aria-label^="Cours affecté au moniteur"]')).toHaveAttribute(
      'aria-label',
      /10:00.*11:00/
    );
    const structure = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith('/courses/planning') && url.searchParams.get('scope') === 'all';
    });
    await page.getByRole('button', { name: 'Structure', exact: true }).click();
    const { events } = await (await structure).json();
    expect(events.map(({ id }) => id)).toEqual(expect.arrayContaining([own.id, other.id]));
    await expect(page.getByRole('button', { name: 'Structure', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(ownOption).toHaveCount(1);
    await expect(selector.locator(`option[value="${other.id}"]`)).toHaveCount(0);
    await selector.selectOption(own.id);
    await expect(page.getByRole('button', { name: 'Attribution automatique' })).toBeEnabled();
  });
});

test('le menu mobile garde le focus et le restitue après fermeture', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, fixture.users[0]);
  const opener = page.locator('button[aria-label="Ouvrir le menu"]');
  const menu = page.getByRole('dialog', { name: 'Navigation famille' });
  const close = menu.getByRole('button', { name: 'Fermer le menu' });
  const logout = menu.getByRole('button', { name: 'Se déconnecter' });

  await opener.press('Enter');
  await expect(menu).toBeVisible();
  await expect(opener).toHaveAttribute('aria-expanded', 'true');
  await expect(close).toBeFocused();
  await opener.evaluate((button) => button.focus());
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(logout).toBeFocused();
  await expect(logout).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('link', { name: 'Accueil', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(310, 160);
  await expect(menu).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.press('Enter');
  await menu.getByRole('link', { name: 'Mon compte' }).press('Enter');
  await expect(page).toHaveURL(/\/app\/compte$/);
  await expect(menu).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.press('Enter');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(menu).toBeHidden();
  await expect(
    page
      .getByRole('navigation', { name: 'Navigation famille' })
      .getByRole('link', { name: 'Mon compte' })
  ).toBeFocused();
});

test('la cavalerie affiche la semaine de Marseille sans cumuler les autres semaines ni le compteur historique', async ({
  page,
  request,
}) => {
  const scenario = await contractScenario(12);
  const horse = await prisma.horse.create({
    data: { name: `Charge datée ${randomUUID()}`, weeklyLoadHours: 9999, maxWeeklyLoadHours: 12 },
  });
  fixture.horseIds.push(horse.id);
  const week = horseWeek(new Date());
  for (const [start, hours] of [
    [week.startAt, 4],
    [week.endAt, 5],
  ]) {
    const startAt = new Date(start.getTime() + 9 * 3600000);
    const event = await prisma.event.create({
      data: {
        title: `Charge navigateur ${randomUUID()}`,
        type: 'stage',
        startAt,
        endAt: new Date(startAt.getTime() + hours * 3600000),
        capacity: 1,
      },
    });
    fixture.eventIds.push(event.id);
    await prisma.eventRegistration.create({
      data: {
        eventId: event.id,
        riderId: scenario.riders[0].id,
        horseId: horse.id,
        status: 'confirmed',
      },
    });
  }
  const { accessToken } = await issueTokenPair(fixture.users[2]);
  const fetched = await request.get('/api/v1/horses', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(fetched.status()).toBe(200);
  const record = (await fetched.json()).horses.find((entry) => entry.id === horse.id);
  expect(record.weeklyLoadHours).toBe(4);
  expect(record.loadWeekStart).toBe(week.key);
  await login(page, fixture.users[2]);
  await page.goto('/admin/cavalerie');
  const row = page.getByRole('listitem').filter({ hasText: horse.name });
  await expect(row).toContainText('Cette semaine : 4h / 12h');
  await row.getByRole('link').click();
  await expect(
    page.getByText('Charge planifiée cette semaine (Marseille)', { exact: true })
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('4h / 12h', { exact: true })).toBeVisible();
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});

test.describe('stages en heure de Marseille', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('le club renseigne les mêmes plages de travail chaque jour du stage et les retrouve après rechargement', async ({
    page,
  }) => {
    await login(page, fixture.users[2]);
    await page.goto('/admin/evenements');
    const year = new Date().getUTCFullYear() + 2;
    const title = `Stage heures quotidiennes ${randomUUID()}`;
    await page.getByLabel('Titre', { exact: true }).fill(title);
    await page
      .getByLabel('Moniteur responsable', { exact: true })
      .selectOption(fixture.users[3].id);
    await page.getByLabel('Espace réservé', { exact: true }).selectOption(fixture.space.id);
    await page.getByLabel('Capacité', { exact: true }).fill('6');
    await page.getByLabel('Début', { exact: true }).fill(`${year}-04-12T09:00`);
    await page.getByLabel('Fin', { exact: true }).fill(`${year}-04-14T12:00`);
    await page.getByRole('button', { name: 'Créer', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Renseignez les horaires de travail quotidiens'
    );
    await expect(page.getByLabel('Titre', { exact: true })).toHaveValue(title);
    expect(await prisma.event.count({ where: { title } })).toBe(0);
    for (const [index, period] of [
      { start: '09:00', end: '10:00' },
      { start: '11:00', end: '12:00' },
    ].entries()) {
      await page.getByRole('button', { name: 'Ajouter une plage de travail', exact: true }).click();
      const group = page.getByRole('group', { name: `Plage de travail ${index + 1}`, exact: true });
      await group.getByLabel('Début de travail', { exact: true }).fill(period.start);
      await group.getByLabel('Fin de travail', { exact: true }).fill(period.end);
    }
    const response = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/events') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Créer', exact: true }).click();
    const created = await response;
    expect(created.status()).toBe(201);
    const event = (await created.json()).event;
    fixture.eventIds.push(event.id);
    expect(event.startAt).toBe(`${year}-04-12T07:00:00.000Z`);
    expect(event.endAt).toBe(`${year}-04-14T10:00:00.000Z`);
    expect(event.instructorId).toBe(fixture.users[3].id);
    expect(event.spaceId).toBe(fixture.space.id);
    expect(event.dailyWorkPeriods).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '11:00', end: '12:00' },
    ]);
    await page.reload();
    const row = page.getByRole('listitem').filter({ hasText: title });
    await expect(row).toContainText('09:00–10:00 · 11:00–12:00');
    await row.getByRole('button', { name: 'Modifier', exact: true }).click();
    await expect(page.getByLabel('Début', { exact: true })).toHaveValue(`${year}-04-12T09:00`);
    await expect(page.getByLabel('Fin', { exact: true })).toHaveValue(`${year}-04-14T12:00`);
    await expect(page.getByLabel('Moniteur responsable', { exact: true })).toHaveValue(
      fixture.users[3].id
    );
    await expect(page.getByLabel('Espace réservé', { exact: true })).toHaveValue(fixture.space.id);
    await expect(
      page
        .getByRole('group', { name: 'Plage de travail 2', exact: true })
        .getByLabel('Début de travail', { exact: true })
    ).toHaveValue('11:00');
    expect(
      await page.locator('html').evaluate((element) => element.scrollWidth)
    ).toBeLessThanOrEqual(page.viewportSize().width);
  });
});

async function textContrast(locator) {
  return locator.evaluate((element) => {
    function luminance(color) {
      const canvas = element.ownerDocument.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [red, green, blue] = Array.from(ctx.getImageData(0, 0, 1, 1).data).map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }

    const view = element.ownerDocument.defaultView;
    const text = view.getComputedStyle(element).color;
    const background = view.getComputedStyle(
      element.closest('[role="status"], main')
    ).backgroundColor;
    const levels = [luminance(text), luminance(background)];
    return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
  });
}

test('les champs d’inscription restent utilisables au clavier et à 320 px', async ({
  page,
}, testInfo) => {
  const narrow = testInfo.project.name === 'mobile';
  if (narrow) await page.setViewportSize({ width: 320, height: 640 });

  await page.goto('/register');
  const firstName = page.getByLabel('Prénom', { exact: true });
  const lastName = page.getByLabel('Nom', { exact: true });
  if (narrow) {
    expect(
      await page.locator('html').evaluate((element) => element.scrollWidth)
    ).toBeLessThanOrEqual(320);
    const first = await firstName.boundingBox();
    const last = await lastName.boundingBox();
    expect(first.width).toBeGreaterThanOrEqual(200);
    expect(last.y).toBeGreaterThan(first.y);
  }

  await page.getByRole('button', { name: 'Créer mon compte', exact: true }).press('Enter');
  await expect(firstName).toBeFocused();
  await expect(firstName).toHaveAccessibleDescription('Le prénom est requis');
  await page.keyboard.press('Tab');
  await expect(lastName).toBeFocused();
  await expect(lastName).toHaveAccessibleDescription('Le nom est requis');
  expect(
    await textContrast(page.getByText('Le nom est requis', { exact: true }))
  ).toBeGreaterThanOrEqual(4.5);
});

test('la récupération exige une confirmation, révoque les sessions et refuse un lien déjà utilisé', async ({
  page,
}) => {
  const scenario = await contractScenario(9);
  const oldSession = await issueTokenPair(scenario.user);
  await page.goto('/mot-de-passe-oublie');
  await page.getByLabel('Email', { exact: true }).fill(scenario.user.email);
  const requested = page.waitForResponse(
    (response) =>
      response.url().endsWith('/auth/forgot-password') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Envoyer le lien', exact: true }).click();
  expect((await requested).status()).toBe(200);
  const sent = page.getByRole('status').filter({ hasText: 'Si un compte existe' });
  await expect(sent).toBeFocused();
  expect(await textContrast(sent)).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Retour à la connexion' })).toBeFocused();
  expect(await prisma.passwordResetToken.count({ where: { userId: scenario.user.id } })).toBe(1);
  // Le mail n'est pas livré dans la recette : insérer le lien fictif contrôlé reçu par le scénario.
  const token = `recuperation-navigateur-${randomUUID()}`;
  await prisma.passwordResetToken.create({
    data: {
      userId: scenario.user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const resetLink = `/reinitialisation#token=${encodeURIComponent(token)}`;
  const documentResponse = await page.goto(resetLink);
  expect(documentResponse.url()).toMatch(/\/reinitialisation$/);
  await expect(page).toHaveURL(/\/reinitialisation#token=/);
  await page.reload();
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('NouveauMotDePasse123');
  await page
    .getByLabel('Confirmer le nouveau mot de passe', { exact: true })
    .fill('AutreMotDePasse123');
  await page.getByRole('button', { name: 'Mettre à jour', exact: true }).click();
  await expect(
    page.getByText('Les mots de passe ne correspondent pas', { exact: true })
  ).toBeVisible();
  const confirmation = page.getByLabel('Confirmer le nouveau mot de passe', { exact: true });
  await expect(confirmation).toBeFocused();
  await expect(confirmation).toHaveAccessibleDescription('Les mots de passe ne correspondent pas');
  expect(
    (await prisma.user.findUniqueOrThrow({ where: { id: scenario.user.id } })).passwordHash
  ).toBe(scenario.user.passwordHash);
  await page
    .getByLabel('Confirmer le nouveau mot de passe', { exact: true })
    .fill('NouveauMotDePasse123');
  const reset = page.waitForResponse(
    (response) =>
      response.url().endsWith('/auth/reset-password') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Mettre à jour', exact: true }).click();
  expect((await reset).status()).toBe(200);
  const done = page.getByRole('status').filter({ hasText: 'Mot de passe mis à jour' });
  await expect(done).toBeFocused();
  await expect(page).toHaveURL(/\/reinitialisation$/);
  expect(
    await prisma.passwordResetToken.count({ where: { userId: scenario.user.id, usedAt: null } })
  ).toBe(0);
  const revoked = await page.request.get('/api/v1/auth/me', {
    headers: { Authorization: `Bearer ${oldSession.accessToken}` },
  });
  expect(revoked.status()).toBe(401);
  await page.keyboard.press('Tab');
  const returnToLogin = page.getByRole('link', { name: 'Se connecter', exact: true });
  await expect(returnToLogin).toBeFocused();
  await returnToLogin.press('Enter');
  await page.getByLabel('Email', { exact: true }).fill(scenario.user.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill('NouveauMotDePasse123');
  const loginResult = page.waitForResponse(
    (response) => response.url().endsWith('/auth/login') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await loginResult).status()).toBe(200);
  await expect(page.getByRole('heading', { name: /Bonjour, Contrats/ })).toBeVisible();
  await logout(page);
  await page.goto(`/reinitialisation?token=${encodeURIComponent(token)}`);
  for (const label of ['Nouveau mot de passe', 'Confirmer le nouveau mot de passe'])
    await page.getByLabel(label, { exact: true }).fill('NouveauMotDePasse123');
  const reused = page.waitForResponse(
    (response) =>
      response.url().endsWith('/auth/reset-password') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Mettre à jour', exact: true }).click();
  expect((await reused).status()).toBe(400);
  await expect(page.getByRole('alert')).toContainText('invalide ou expiré');
  await page.getByRole('link', { name: 'Demander un nouveau lien', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Mot de passe oublié', exact: true })
  ).toBeVisible();

  const legacyToken = `recuperation-ancienne-${randomUUID()}`;
  await prisma.passwordResetToken.create({
    data: {
      userId: scenario.user.id,
      tokenHash: hashToken(legacyToken),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  await page.goto(`/reinitialisation?token=${encodeURIComponent(legacyToken)}`);
  for (const label of ['Nouveau mot de passe', 'Confirmer le nouveau mot de passe'])
    await page.getByLabel(label, { exact: true }).fill('AncienFormat123');
  await page.getByRole('button', { name: 'Mettre à jour', exact: true }).click();
  await expect(done).toBeFocused();
  await expect(page).toHaveURL(/\/reinitialisation$/);
});

test('une naissance effacée reste inconnue et ne permet pas une déclaration de santé implicite', async ({
  page,
}) => {
  // Précondition historique : l'API de création exige une naissance explicite.
  const rider = await prisma.rider.create({
    data: {
      familyId: fixture.families[0].id,
      firstName: 'Date',
      lastName: 'Inconnue',
      birthdate: null,
    },
  });
  fixture.riders.push(rider);
  await login(page, fixture.users[0]);
  await navigate(page, 'Famille');
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Date Inconnue', exact: true }) })
    .last();
  await expect(card).toContainText('La date de naissance est inconnue.');
  await expect(card.getByRole('button', { name: 'Déclarer', exact: true })).toBeDisabled();
  await card.getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(page.getByLabel('Date de naissance', { exact: true })).toHaveValue('');
  await page.getByLabel('Date de naissance', { exact: true }).fill('2012-05-10');
  const savedBirthdate = page.waitForResponse(
    (res) => res.url().endsWith(`/riders/${rider.id}`) && res.request().method() === 'PATCH'
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await savedBirthdate).status()).toBe(200);
  await expect(card).not.toContainText('La date de naissance est inconnue.');
  await card.getByRole('checkbox', { name: /questionnaire de santé/ }).check();
  await card.getByLabel('Valable jusqu’au', { exact: true }).fill('2027-12-31');
  const declared = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/riders/${rider.id}/medical-declaration`) &&
      res.request().method() === 'PUT'
  );
  await card.getByRole('button', { name: 'Déclarer', exact: true }).click();
  expect((await declared).status()).toBe(200);
  const persisted = await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } });
  expect(persisted.birthdate.toISOString()).toBe('2012-05-10T00:00:00.000Z');
  expect(persisted.medicalCertificateStatus).toBe('pending');
  expect(persisted.medicalDeclaredAt).not.toBeNull();
});

test('la famille modifie son profil et retrouve ses coordonnées après rechargement', async ({
  page,
}) => {
  const scenario = await contractScenario(6, true, 'Adresse de facturation initiale fictive');
  await login(page, scenario.user);
  await page.goto('/app/compte');
  await page.getByLabel('Prénom', { exact: true }).fill('Profil');
  await page.getByLabel('Nom', { exact: true }).fill('Fictif');
  await page.getByLabel('Adresse postale', { exact: true }).fill('Adresse entièrement fictive');
  const saved = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/me') && res.request().method() === 'PATCH'
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: 'Profil mis à jour' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Prénom', { exact: true })).toHaveValue('Profil');
  await expect(page.getByLabel('Nom', { exact: true })).toHaveValue('Fictif');
  await expect(page.getByLabel('Adresse postale', { exact: true })).toHaveValue(
    'Adresse entièrement fictive'
  );
});

/** Précondition réelle : le formulaire est testé séparément, sans répéter ce long parcours. */
async function changedContractProfile(offsetYears) {
  const scenario = await contractScenario(
    offsetYears,
    true,
    'Adresse de facturation initiale fictive'
  );
  const user = await updateMe(scenario.user.id, {
    firstName: 'Profil',
    lastName: 'Fictif',
    address: 'Adresse entièrement fictive',
  });
  return { ...scenario, user };
}

test('la famille retrouve les coordonnées d’émission après une modification de profil', async ({
  page,
}) => {
  const scenario = await changedContractProfile(10);
  await login(page, scenario.user);
  await page.goto('/app/factures');
  await page
    .getByRole('button', { name: `Voir la facture ${scenario.invoice.number}`, exact: true })
    .click();
  const invoiceDialog = page.getByRole('dialog');
  await expect(invoiceDialog).toContainText('Contrats Navigateur');
  await expect(invoiceDialog).toContainText('Adresse de facturation initiale fictive');
  await expect(invoiceDialog).not.toContainText('Adresse entièrement fictive');
  await invoiceDialog.getByRole('button', { name: 'Fermer', exact: true }).click();
});

test('la famille supprime son compte avec effacement des cavaliers et révocation sans altérer sa facture', async ({
  page,
}) => {
  const scenario = await changedContractProfile(11);
  await login(page, scenario.user);
  await page.goto('/app/compte');
  const deletion = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Supprimer mon compte', exact: true }),
  });
  await expect(deletion).toContainText('peuvent encore contenir des données personnelles');
  await expect(
    deletion.getByRole('link', { name: 'politique de confidentialité' })
  ).toHaveAttribute('href', '/confidentialite');
  await page
    .getByLabel('Tapez « SUPPRIMER MON COMPTE » pour confirmer')
    .fill('SUPPRIMER MON COMPTE');
  const erased = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/me') && res.request().method() === 'DELETE'
  );
  await page.getByRole('button', { name: 'Supprimer définitivement', exact: true }).click();
  expect((await erased).status()).toBe(204);
  await expect(page.getByRole('heading', { name: 'Connexion', exact: true })).toBeVisible();
  const account = await prisma.user.findUniqueOrThrow({ where: { id: scenario.user.id } });
  expect(account.anonymizedAt).not.toBeNull();
  expect(account.firstName).toBe('Utilisateur');
  expect(account.address).toBeNull();
  expect(account.sessionVersion).toBe(1);
  const riders = await prisma.rider.findMany({ where: { familyId: scenario.family.id } });
  expect(riders).toHaveLength(2);
  for (const rider of riders) {
    expect(rider.birthdate).toBeNull();
    expect(rider.licenseNumber).toBeNull();
    expect(rider.medicalDeclaredAt).toBeNull();
  }
  expect(await prisma.invoice.count({ where: { familyId: scenario.family.id } })).toBe(1);
  const retainedInvoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: scenario.invoice.id },
  });
  expect(retainedInvoice.billingIdentity).toEqual(scenario.invoice.billingIdentity);
  expect(
    await prisma.refreshToken.count({
      where: { userId: scenario.user.id, revokedAt: null },
    })
  ).toBe(0);
  await page.getByLabel('Email').fill(scenario.user.email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  const denied = page.waitForResponse(
    (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  expect((await denied).status()).toBe(401);
  await expect(page.getByRole('alert')).toContainText('Email ou mot de passe incorrect');
});

test.describe('dates de validité des cavaliers', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('le club valide la santé et refuse une licence avec deux décisions journalisées', async ({
    page,
  }) => {
    const scenario = await contractScenario(7);
    const rider = scenario.riders[0];
    await prisma.rider.update({
      where: { id: rider.id },
      data: {
        firstName: 'Journal',
        lastName: 'Fictif',
        medicalCertificateStatus: 'pending',
        medicalDeclaredAt: new Date(),
        licenseStatus: 'pending',
      },
    });
    await login(page, fixture.users[2]);
    await page.goto('/admin/clients');
    const card = page
      .locator('section')
      .filter({
        has: page.getByText('Journal Fictif', { exact: true }),
      })
      .last();
    const medical = card.getByRole('listitem').filter({ hasText: 'Certificat médical' });
    await medical.getByLabel('Date d’expiration', { exact: true }).fill('2027-12-31');
    const decisionResponse = () =>
      page.waitForResponse(
        (res) =>
          res.url().endsWith(`/admin/riders/${rider.id}/review-document`) &&
          res.request().method() === 'POST'
      );
    const approved = decisionResponse();
    await medical.getByRole('button', { name: 'Valider', exact: true }).click();
    expect((await approved).status()).toBe(200);
    await expect(medical).toHaveCount(0);
    const license = card.getByRole('listitem').filter({ hasText: /Licence\s+—/ });
    await license.getByRole('button', { name: 'Refuser', exact: true }).click();
    await license
      .getByLabel('Motif du refus', { exact: true })
      .fill('Justificatif fictif illisible');
    const refused = decisionResponse();
    await license.getByRole('button', { name: 'Confirmer le refus', exact: true }).click();
    expect((await refused).status()).toBe(200);
    await expect(card).toHaveCount(0);
    const stored = await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } });
    expect(stored.medicalCertificateStatus).toBe('approved');
    expect(stored.medicalCertificateExpiresAt.toISOString()).toBe('2027-12-31T00:00:00.000Z');
    expect(stored.licenseStatus).toBe('rejected');
    expect(stored.licenseRejectionReason).toBe('Justificatif fictif illisible');
    const logs = await prisma.adminAuditLog.findMany({
      where: { riderId: rider.id },
      orderBy: { action: 'asc' },
    });
    expect(logs).toHaveLength(2);
    expect(logs.every((log) => log.adminId === fixture.users[2].id)).toBe(true);
    expect(logs.map((log) => [log.action, log.details])).toEqual([
      ['medical_document_reviewed', 'approved'],
      ['license_document_reviewed', 'rejected'],
    ]);
    await logout(page);
    await login(page, scenario.user);
    await page.goto('/app/cavaliers');
    await expect(page.getByText(/31\/12\/2027/)).toBeVisible();
  });
});

test('une adresse oubliée bloque le stage puis une opposition explicite permet sa facture', async ({
  page,
}) => {
  const scenario = await contractScenario(8, false, null);
  const startAt = new Date(Date.now() + 21 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  const event = await createBrowserStage({
    title: `Stage opposition ${scenario.family.id}`,
    type: 'stage',
    startAt,
    endAt: new Date(startAt.getTime() + 3600000),
    capacity: 2,
    priceCents: 4500,
  });
  fixture.eventIds.push(event.id);
  await login(page, scenario.user);
  await page.goto('/app/evenements');
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: event.title, exact: true }) });
  await card.getByLabel('Cavalier').selectOption(scenario.riders[0].id);
  const refused = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/events/${event.id}/registrations`) && res.request().method() === 'POST'
  );
  await card.getByRole('button', { name: 'Inscrire', exact: true }).click();
  expect((await refused).status()).toBe(400);
  await expect(page.getByRole('alert')).toContainText('adresse postale');
  await expect(card.getByLabel('Cavalier')).toHaveValue(scenario.riders[0].id);
  expect(await prisma.eventRegistration.count({ where: { eventId: event.id } })).toBe(0);
  expect(await prisma.invoice.count({ where: { familyId: scenario.family.id } })).toBe(0);
  await page.getByRole('link', { name: 'Mes informations', exact: true }).click();
  const opposition = page.getByRole('checkbox', {
    name: 'Je m’oppose à la présence de mon adresse postale sur mes nouvelles factures.',
  });
  await opposition.check();
  const saved = page.waitForResponse(
    (res) => res.url().endsWith('/auth/me') && res.request().method() === 'PATCH'
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(opposition).toBeChecked();
  await page.goto('/app/evenements');
  await card.getByLabel('Cavalier').selectOption(scenario.riders[0].id);
  const accepted = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/events/${event.id}/registrations`) && res.request().method() === 'POST'
  );
  await card.getByRole('button', { name: 'Inscrire', exact: true }).click();
  expect((await accepted).status()).toBe(201);
  const invoice = await prisma.invoice.findFirstOrThrow({
    where: { familyId: scenario.family.id },
  });
  expect(invoice.billingIdentity.recipient).toMatchObject({
    address: null,
    billingAddressOpposed: true,
  });
  await page.goto('/app/factures');
  await page.getByRole('button', { name: `Voir la facture ${invoice.number}` }).click();
  await expect(page.getByRole('dialog')).toContainText('Adresse omise à la demande du client');
});

test('le stage conserve son inscription et applique l’annulation impayée ou le remboursement manuel', async ({
  page,
}) => {
  const startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  const event = await createBrowserStage({
    title: `Stage navigateur ${fixture.plan.id}`,
    type: 'stage',
    startAt,
    endAt: new Date(startAt.getTime() + 3600000),
    capacity: 2,
    priceCents: 4500,
  });
  fixture.eventIds.push(event.id);
  await login(page, fixture.users[1]);
  await page.goto('/app/evenements');
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: event.title, exact: true }) });
  await expect(card).toContainText('45,00');
  await card.getByLabel('Cavalier').selectOption(fixture.riders[1].id);
  await card.getByRole('button', { name: 'Inscrire', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Inscription confirmée');
  await page.reload();
  const mine = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Mes inscriptions', exact: true }) });
  await expect(mine).toContainText(event.title);
  const row = mine.getByRole('listitem').filter({ hasText: event.title });
  async function cancelFromUi() {
    await row.getByRole('button', { name: 'Annuler l’inscription', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Annuler l’inscription', exact: true })
      .click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(row).toContainText('Annulée');
  }
  await cancelFromUi();
  let registration = await prisma.eventRegistration.findUniqueOrThrow({
    where: { eventId_riderId: { eventId: event.id, riderId: fixture.riders[1].id } },
    include: { invoiceItem: { include: { invoice: true } } },
  });
  expect(registration.invoiceItem.invoice.status).toBe('cancelled');
  await card.getByLabel('Cavalier').selectOption(fixture.riders[1].id);
  await card.getByRole('button', { name: 'Inscrire', exact: true }).click();
  await expect(row).toContainText('Confirmée');
  registration = await prisma.eventRegistration.findUniqueOrThrow({
    where: { id: registration.id },
    include: { invoiceItem: true },
  });
  // Fixture locale : simule un paiement déjà reçu, sans appel Stripe.
  await prisma.invoice.update({
    where: { id: registration.invoiceItem.invoiceId },
    data: { status: 'paid', paidAt: new Date() },
  });
  await page.reload();
  await cancelFromUi();
  await expect(row).toContainText('remboursement manuel');
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await logout(page);
  await login(page, fixture.users[2]);
  await page.goto('/admin/evenements');
  await expect(page.getByText(/remboursement manuel à traiter/)).toBeVisible();
  await page.getByRole('button', { name: 'Consigner le remboursement', exact: true }).click();
  const refundDialog = page.getByRole('dialog');
  await expect(refundDialog).toContainText('ne transfère aucun argent');
  await refundDialog
    .getByRole('button', { name: 'Enregistrer le remboursement', exact: true })
    .click();
  await expect(refundDialog).toContainText('La référence du remboursement est requise');
  expect(
    await prisma.invoiceRefund.count({ where: { invoiceId: registration.invoiceItem.invoiceId } })
  ).toBe(0);
  await refundDialog.getByLabel('Référence du remboursement').fill('Virement navigateur fictif');
  await refundDialog.getByLabel(/Je confirme que le remboursement intégral/).check();
  await refundDialog
    .getByRole('button', { name: 'Enregistrer le remboursement', exact: true })
    .click();
  await expect(refundDialog).not.toBeVisible();
  await expect(page.getByText(/remboursement enregistré \(/)).toBeVisible();
  const recorded = await prisma.invoiceRefund.findUniqueOrThrow({
    where: { invoiceId: registration.invoiceItem.invoiceId },
  });
  expect(recorded.amountCents).toBe(4500);
  expect(recorded.recordedById).toBe(fixture.users[2].id);
  await logout(page);
  await login(page, fixture.users[1]);
  await page.goto('/app/evenements');
  await expect(row).toContainText('remboursement enregistré par le club');
  await card.getByLabel('Cavalier').selectOption(fixture.riders[1].id);
  await card.getByRole('button', { name: 'Inscrire', exact: true }).click();
  await expect(row).toContainText('Confirmée');
  const after = await prisma.eventRegistration.findUniqueOrThrow({
    where: { id: registration.id },
    include: { invoiceItem: true },
  });
  expect(after.invoiceItem.invoiceId).not.toBe(recorded.invoiceId);
});

test('le dialogue de remboursement reste utilisable à 320 px et au clavier', async ({
  page,
}, testInfo) => {
  const { registerRider, cancelRegistration } =
    await import('../../apps/api/src/services/eventService.js');
  const startAt = new Date(Date.now() + 8 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  const event = await createBrowserStage({
    title: `Remboursement étroit ${randomUUID()}`,
    type: 'stage',
    startAt,
    endAt: new Date(startAt.getTime() + 3600000),
    capacity: 2,
    priceCents: 4500,
  });
  fixture.eventIds.push(event.id);
  await registerRider(fixture.users[1].id, event.id, fixture.riders[1].id);
  const registration = await prisma.eventRegistration.findUniqueOrThrow({
    where: { eventId_riderId: { eventId: event.id, riderId: fixture.riders[1].id } },
    include: { invoiceItem: true },
  });
  // Paiement fictif local uniquement ; préparation par les vrais services métier.
  await prisma.invoice.update({
    where: { id: registration.invoiceItem.invoiceId },
    data: { status: 'paid', paidAt: new Date() },
  });
  await cancelRegistration(fixture.users[1].id, event.id, registration.id);
  await login(page, fixture.users[2]);
  await page.goto('/admin/evenements');
  const opener = page.getByRole('button', { name: 'Consigner le remboursement', exact: true });
  await opener.click();
  await page.setViewportSize({ width: 320, height: 640 });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expect(
    await dialog.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return (
        element.scrollWidth <= element.clientWidth + 1 &&
        [...element.querySelectorAll('button')].every((button) => {
          const rect = button.getBoundingClientRect();
          return rect.left >= bounds.left && rect.right <= bounds.right;
        })
      );
    })
  ).toBe(true);
  await dialog.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(
    dialog.getByRole('button', { name: 'Enregistrer le remboursement', exact: true })
  ).toBeFocused();
  await dialog.screenshot({ path: testInfo.outputPath('refund-dialog-320.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
  expect(
    await prisma.invoiceRefund.count({ where: { invoiceId: registration.invoiceItem.invoiceId } })
  ).toBe(0);
});

test('réserver puis annoncer une absence actualise le quota et rend la place', async ({
  page,
}, testInfo) => {
  await login(page, fixture.users[0], true);
  await expect(quotaPanel(page).getByText('7', { exact: true })).toBeVisible();
  await navigate(page, 'Réservations');
  const booked = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/courses/${fixture.course.id}/enrollments`) &&
      response.request().method() === 'POST'
  );
  const reserve = page.getByRole('button', {
    name: `Réserver le cours ${fixture.course.title} du`,
  });
  await reserve.focus();
  await page.keyboard.press('Enter');
  expect((await booked).status()).toBe(201);
  const bookingFeedback = page
    .getByRole('status')
    .filter({ hasText: /Réservation confirmée pour Camille/ });
  await expect(bookingFeedback).toContainText(fixture.course.title);
  await expect(bookingFeedback).toBeFocused();
  await expect(
    page.getByRole('button', { name: /Signaler une absence pour Camille/ })
  ).toBeVisible();
  await navigate(page, 'Accueil');
  await expect(quotaPanel(page).getByText('6', { exact: true })).toBeVisible();
  const excuse = page.getByRole('button', { name: /Signaler une absence pour Camille/ });
  await excuse.focus();
  await page.keyboard.press('Enter');
  const absenceDialog = page.getByRole('dialog', { name: 'Signaler une absence' });
  await expect(absenceDialog.getByRole('button', { name: 'Annuler' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(excuse).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(
    absenceDialog.getByRole('button', { name: "Confirmer l'absence", exact: true })
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(absenceDialog).not.toBeVisible();
  const absenceFeedback = page
    .getByRole('status')
    .filter({ hasText: /Absence enregistrée pour Camille/ });
  await expect(absenceFeedback).toContainText(fixture.course.title);
  await expect(absenceFeedback).toBeFocused();
  await expect(quotaPanel(page).getByText('7', { exact: true })).toBeVisible();
  await navigate(page, 'Réservations');
  await expect(page.getByRole('button', { name: /^Réserver le cours / })).toBeVisible();
  expect(
    await prisma.courseEnrollment.count({
      where: { courseId: fixture.course.id, releasedAt: null },
    })
  ).toBe(0);
  const viewportWidth = page.viewportSize().width;
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    viewportWidth
  );
  await page.screenshot({ path: testInfo.outputPath('planning.png'), fullPage: true });
});

test('les écrans de réservation bloquent un justificatif expiré à minuit à Marseille sans rechargement', async ({
  page,
}) => {
  const rider = fixture.riders[0];
  const civil = new Date(clubCivilTime(new Date()));
  const expiresAt = new Date(`${civil.toISOString().slice(0, 10)}T00:00:00Z`);
  civil.setUTCHours(24, 0, 0, 0);
  const midnight = clubInstantFromCivil(civil.getTime());
  const event = await createBrowserStage({
    title: `Stage justificatif ${fixture.plan.id}`,
    type: 'stage',
    startAt: fixture.course.startAt,
    endAt: fixture.course.endAt,
    capacity: 2,
    priceCents: 0,
  });
  fixture.eventIds.push(event.id);
  await prisma.rider.update({ where: { id: rider.id }, data: { licenseExpiresAt: expiresAt } });
  try {
    await login(page, fixture.users[0]);
    await page.clock.install({ time: new Date(midnight.getTime() - 60000) });
    await navigate(page, 'Réservations');
    const reserve = page
      .getByRole('listitem')
      .filter({ hasText: fixture.course.title })
      .getByRole('button', { name: /^Réserver le cours / });
    await expect(reserve).toBeEnabled();
    await page.clock.fastForward(60000);
    await expect(reserve).toBeDisabled();

    await page.clock.setSystemTime(new Date(midnight.getTime() - 60000));
    await navigate(page, 'Événements');
    const stage = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: event.title, exact: true }) });
    await stage.getByLabel('Cavalier').selectOption(rider.id);
    const register = stage.getByRole('button', { name: 'Inscrire', exact: true });
    await expect(register).toBeEnabled();
    await page.clock.fastForward(60000);
    await expect(register).toBeDisabled();
  } finally {
    await prisma.rider.update({
      where: { id: rider.id },
      data: { licenseExpiresAt: rider.licenseExpiresAt },
    });
  }
});

test('une inscription au stage retire le cours en conflit et son annulation rend la proposition', async ({
  page,
}) => {
  const event = await createBrowserStage({
    title: `Stage créneau ${fixture.plan.id}`,
    type: 'stage',
    startAt: fixture.course.startAt,
    endAt: fixture.course.endAt,
    capacity: 2,
    priceCents: 0,
  });
  fixture.eventIds.push(event.id);
  await login(page, fixture.users[0]);
  await navigate(page, 'Réservations');
  const courseRow = page.getByRole('listitem').filter({ hasText: fixture.course.title });
  await expect(courseRow.getByRole('button', { name: /^Réserver le cours / })).toBeVisible();
  await navigate(page, 'Événements');
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: event.title, exact: true }) });
  await card.getByLabel('Cavalier').selectOption(fixture.riders[0].id);
  await card.getByRole('button', { name: 'Inscrire', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Inscription confirmée');
  const unavailable = page.waitForResponse(
    (res) => res.url().endsWith('/courses/enrollable') && res.request().method() === 'GET'
  );
  await navigate(page, 'Réservations');
  const response = await unavailable;
  expect(response.status()).toBe(200);
  expect((await response.json()).courses.map((row) => row.id)).not.toContain(fixture.course.id);
  // L'historique de l'absence reste visible ; seule la proposition de réserver disparaît.
  await expect(courseRow.getByRole('button', { name: /^Réserver le cours / })).toHaveCount(0);
  await navigate(page, 'Événements');
  const row = page.getByRole('listitem').filter({ hasText: event.title });
  await row.getByRole('button', { name: 'Annuler l’inscription', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Annuler l’inscription', exact: true })
    .click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await navigate(page, 'Réservations');
  await expect(courseRow.getByRole('button', { name: /^Réserver le cours / })).toBeVisible();
});

test('déconnexion, autre compte et rechargement isolent les données de famille', async ({
  page,
}) => {
  await login(page, fixture.users[0]);
  await navigate(page, 'Famille');
  await expect(page.getByText('Camille Navigateur', { exact: true }).first()).toBeVisible();
  await logout(page);
  // Le même document et les mêmes caches mémoire sont conservés entre les deux connexions.
  await page.getByLabel('Email').fill(fixture.users[1].email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Bonjour, Bruno/ })).toBeVisible();
  await expect(quotaPanel(page).getByText('2', { exact: true })).toBeVisible();
  await navigate(page, 'Famille');
  await expect(page.getByText('Bastien Navigateur', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Camille Navigateur', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Bastien Navigateur', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Camille Navigateur', { exact: true })).toHaveCount(0);
});

test('une panne temporaire du refresh propose de réessayer sans perdre le cookie de session', async ({
  page,
}) => {
  await login(page, fixture.users[0]);
  await page.route(
    '**/api/v1/auth/refresh',
    (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'UNAVAILABLE' } }),
      }),
    { times: 1 }
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('momentanément indisponible');
  const retry = page.getByRole('button', { name: 'Réessayer la connexion', exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Connexion', exact: true })).toHaveCount(0);
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/auth/refresh') && response.status() === 200
  );
  await retry.click();
  await responsePromise;
  await expect(retry).toHaveCount(0);
  await expect(quotaPanel(page).getByText('7', { exact: true })).toBeVisible();
  await navigate(page, 'Famille');
  await expect(page.getByText('Camille Navigateur', { exact: true }).first()).toBeVisible();
});

test('publier, reprendre et republier le calendrier conserve les tarifs et dates', async ({
  page,
}, testInfo) => {
  const year = new Date().getUTCFullYear() + 1;
  await login(page, fixture.users[2]);
  await page.goto('/admin/facturation');
  await expect(
    page.getByRole('heading', { name: 'Calendrier et tarifs saisonniers' })
  ).toBeVisible();
  await page.getByLabel('Nom de la saison', { exact: true }).fill(fixture.seasonName);
  await page.getByLabel('Zone scolaire', { exact: true }).selectOption('B');
  await page.getByLabel('Premier jour de la saison').fill('2026-09-05');
  const prefill = page.getByRole('button', { name: 'Préremplir les vacances 2026–2027, zone B' });
  await prefill.click();
  await expect(page.getByLabel('Fermeture 1', { exact: true })).toHaveValue('Toussaint');
  await expect(page.getByLabel('Reprise 3', { exact: true })).toHaveValue('2027-03-08');
  await expect(prefill).toBeDisabled();
  // L'aide ne peut pas écraser les fermetures déjà saisies.
  for (let index = 0; index < 5; index++) {
    await page.getByRole('button', { name: 'Supprimer la fermeture 1', exact: true }).click();
  }
  await page.getByLabel('Premier jour de la saison').fill('2027-09-05');
  const nextPrefill = page.getByRole('button', {
    name: 'Préremplir les vacances 2027–2028, zone B',
  });
  await nextPrefill.click();
  await expect(page.getByLabel('Reprise 3', { exact: true })).toHaveValue('2028-02-21');
  await expect(page.getByLabel('Reprise 5', { exact: true })).toHaveValue('2028-05-28');
  await expect(nextPrefill).toBeDisabled();
  for (let index = 0; index < 5; index++) {
    await page.getByRole('button', { name: 'Supprimer la fermeture 1', exact: true }).click();
  }
  await page.getByLabel('Premier jour de la saison').fill(`${year}-09-05`);
  await page.getByLabel('Dernier jour de la saison').fill(`${year + 1}-06-25`);
  await page.getByLabel('Dernier jour du trimestre 1').fill(`${year}-12-18`);
  await page.getByLabel('Dernier jour du trimestre 2').fill(`${year + 1}-03-20`);
  await page.getByRole('button', { name: 'Ajouter une fermeture' }).click();
  await page.getByLabel('Fermeture 1', { exact: true }).fill('Vacances de test');
  await page.getByLabel('Début de fermeture 1').fill(`${year}-10-18`);
  await page.getByLabel('Reprise 1').fill(`${year}-11-03`);
  await page
    .getByRole('button', { name: 'Ajouter les trois dates trimestrielles', exact: true })
    .click();
  for (const [index, day] of [
    `${year}-09-05`,
    `${year + 1}-01-05`,
    `${year + 1}-04-05`,
  ].entries()) {
    await page.getByLabel(`Échéance ${index + 1} du paiement en 3 fois`, { exact: true }).fill(day);
  }
  await page.getByLabel('Première échéance pour le paiement en dix fois').fill(`${year}-09-05`);
  await page
    .getByRole('button', { name: 'Préparer les dix dates mensuelles', exact: true })
    .click();
  await expect(page.getByLabel('Échéance 10 du paiement en 10 fois', { exact: true })).toHaveValue(
    `${year + 1}-06-05`
  );
  await page.getByRole('button', { name: 'Enregistrer le calendrier', exact: true }).click();
  await expect(page.getByLabel('Formule du cavalier')).toBeVisible();
  await page.getByLabel('Formule du cavalier').selectOption(fixture.plan.id);
  await page.getByLabel('Durée d’engagement').selectOption('0');
  await page.getByLabel('Prix total par cavalier (€)').fill('950');
  await page.getByLabel('Séances prévues pour cet engagement').fill('32');
  await page.getByRole('button', { name: 'Enregistrer le tarif', exact: true }).click();
  await expect(page.getByText(/950,00.*par cavalier, 32 séance/)).toBeVisible();
  const confirmation = page.getByRole('checkbox', { name: /J’ai vérifié les trois trimestres/ });
  await expect(confirmation).toBeEnabled();
  await page.getByLabel('Prix total par cavalier (€)').fill('1000');
  await expect(confirmation).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Publier la saison' })).toBeDisabled();
  await page.getByRole('button', { name: 'Enregistrer le tarif', exact: true }).click();
  await expect(confirmation).toBeEnabled();
  await confirmation.check();
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await page.screenshot({ path: testInfo.outputPath('season-form.png'), fullPage: true });
  await page.getByRole('button', { name: 'Publier la saison', exact: true }).click();
  await expect(page.getByText(/Calendrier et tarifs publiés/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enregistrer le tarif' })).toHaveCount(0);
  const stored = await prisma.schoolSeason.findUniqueOrThrow({
    where: { name: fixture.seasonName },
    include: { offers: true, terms: true, paymentSchedules: true },
  });
  expect(stored.publishedAt).toBeTruthy();
  expect(stored.offers[0].priceCents).toBe(100000);
  expect(stored.offers[0].sessionCount).toBe(32);
  expect(stored.terms).toHaveLength(3);
  expect(
    stored.paymentSchedules.find((schedule) => schedule.installments === 10).dueDays
  ).toHaveLength(10);
  await page.reload();
  await page.getByLabel('Saison à configurer').selectOption(stored.id);
  await expect(page.getByText(/Calendrier et tarifs publiés/)).toBeVisible();
  await page.getByRole('button', { name: 'Reprendre la configuration', exact: true }).click();
  await expect(page.getByLabel('Prix total par cavalier (€)')).toBeVisible();
  expect(
    (await prisma.schoolSeason.findUniqueOrThrow({ where: { id: stored.id } })).publishedAt
  ).toBeNull();
  await page.getByLabel('Formule du cavalier').selectOption(fixture.plan.id);
  await page.getByLabel('Prix total par cavalier (€)').fill('999');
  await page.getByLabel('Séances prévues pour cet engagement').fill('32');
  await page.getByRole('button', { name: 'Enregistrer le tarif', exact: true }).click();
  await confirmation.check();
  await page.getByRole('button', { name: 'Publier la saison', exact: true }).click();
  await expect(page.getByText(/Calendrier et tarifs publiés/)).toBeVisible();
  expect(
    (await prisma.seasonOffer.findUniqueOrThrow({ where: { id: stored.offers[0].id } })).priceCents
  ).toBe(99900);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await page.screenshot({ path: testInfo.outputPath('season.png'), fullPage: true });
});

test('une famille souscrit pour deux cavaliers et conserve sa facture après rechargement', async ({
  page,
}, testInfo) => {
  const scenario = await contractScenario(2);
  const { season: stored } = scenario;
  await login(page, scenario.user);
  await page.goto('/app/compte');
  await expect(page.getByRole('heading', { name: 'Engagements des cavaliers' })).toBeVisible();
  await page.getByLabel('Saison', { exact: true }).selectOption(stored.id);
  const camille = page.getByRole('group', { name: 'Camille Navigateur', exact: true });
  const lea = page.getByRole('group', { name: 'Léa Navigateur', exact: true });
  await camille.getByLabel('Formule et engagement').selectOption(stored.offers[0].id);
  await lea.getByLabel('Formule et engagement').selectOption(stored.offers[0].id);
  await lea.getByLabel('Paiement du forfait annuel').selectOption('3');
  await page.getByRole('button', { name: 'Vérifier le récapitulatif' }).click();
  const recap = page.getByLabel('Récapitulatif de souscription');
  await expect(recap).toContainText('1 998,00');
  await expect(recap).toContainText('32 séances');
  await expect(recap.getByRole('button', { name: 'Confirmer les engagements' })).toBeVisible();
  // Une capture pleine page après le scroll automatique du clic place sinon
  // l'en-tête fixe au milieu du document dans la preuve destinée au dossier.
  await page.evaluate(() => globalThis.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => globalThis.scrollY)).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('contract-quote.png'), fullPage: true });
  await recap.screenshot({ path: testInfo.outputPath('contract-quote-detail.png') });
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await recap.getByRole('button', { name: 'Confirmer les engagements' }).click();
  await expect(page.getByRole('status')).toContainText('Engagements enregistrés');
  await expect(page.getByRole('list', { name: 'Engagements existants' })).toContainText(
    '32 séance(s) restante(s) sur 32'
  );
  const invoices = await prisma.invoice.findMany({
    where: { familyId: scenario.family.id },
    include: { items: true, installments: true },
  });
  expect(invoices).toHaveLength(1);
  expect(invoices[0].totalCents).toBe(199800);
  expect(invoices[0].items).toHaveLength(2);
  expect(invoices[0].installments.reduce((sum, item) => sum + item.amountCents, 0)).toBe(199800);
  expect(invoices[0].installments).toHaveLength(10);
  await page.reload();
  await expect(page.getByRole('list', { name: 'Engagements existants' })).toContainText(
    'Léa Navigateur'
  );
  await expect(page.getByRole('list', { name: 'Engagements existants' })).toContainText(
    '10 paiement(s)'
  );
});

for (const catalogUnavailable of [false, true]) {
  const condition = catalogUnavailable
    ? 'après une panne du catalogue'
    : 'sans ressaisir ses choix';
  test(`la famille recalcule un devis modifié par le club ${condition}`, async ({ page }) => {
    const scenario = await contractScenario(catalogUnavailable ? 21 : 20);
    const { season, family } = scenario;
    const [offer] = season.offers;
    await login(page, scenario.user);
    await page.goto('/app/compte');
    await page.getByLabel('Saison', { exact: true }).selectOption(season.id);
    const camille = page.getByRole('group', { name: 'Camille Navigateur', exact: true });
    const lea = page.getByRole('group', { name: 'Léa Navigateur', exact: true });
    const camilleOffer = camille.getByLabel('Formule et engagement');
    const leaOffer = lea.getByLabel('Formule et engagement');
    const leaPayment = lea.getByLabel('Paiement du forfait annuel');
    await camilleOffer.selectOption(offer.id);
    await leaOffer.selectOption(offer.id);
    await leaPayment.selectOption('3');
    const preview = page.getByRole('button', { name: 'Vérifier le récapitulatif' });
    const recap = page.getByLabel('Récapitulatif de souscription');
    const confirm = recap.getByRole('button', { name: 'Confirmer les engagements' });
    const recapHeading = recap.getByRole('heading', { name: /Récapitulatif de souscription/ });
    await preview.focus();
    await page.keyboard.press('Enter');
    await expect(recap).toContainText('1 998,00');
    await expect(recapHeading).toBeFocused();

    await unpublishSchoolSeason(season.id);
    const updatedOffer = await saveSeasonOffer(season.id, {
      planId: offer.plan.id,
      period: 0,
      priceCents: 104900,
      sessionCount: 30,
    });
    expect(updatedOffer.id).toBe(offer.id);
    await publishSchoolSeason(season.id);

    const catalogRoute = '**/api/v1/public/school-seasons';
    if (catalogUnavailable) {
      await page.route(catalogRoute, (route) =>
        route.fulfill({ status: 503, json: { message: 'Catalogue temporairement indisponible' } })
      );
    }
    const confirmationResponse = () =>
      page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/v1/client/family/contracts') &&
          response.request().method() === 'POST'
      );
    const refused = confirmationResponse();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await refused).status()).toBe(409);
    const rejection = page.getByRole('alert').filter({ hasText: 'Le récapitulatif a changé' });
    await expect(rejection).toBeFocused();
    await expect(recap).toHaveCount(0);
    await expect(camilleOffer).toHaveValue(offer.id);
    await expect(leaOffer).toHaveValue(offer.id);
    await expect(leaPayment).toHaveValue('3');
    expect(await prisma.invoice.count({ where: { familyId: family.id } })).toBe(0);
    expect(await prisma.riderContract.count({ where: { rider: { familyId: family.id } } })).toBe(0);

    if (catalogUnavailable) {
      const retry = page.getByRole('button', { name: 'Actualiser le catalogue' });
      await expect(retry).toBeVisible();
      await expect(preview).toBeEnabled();
      await page.unroute(catalogRoute);
      await retry.focus();
      await page.keyboard.press('Enter');
      await expect(retry).toHaveCount(0);
      await expect(rejection).toBeFocused();
      await expect(leaPayment).toHaveValue('3');
    }
    await page.keyboard.press('Tab');
    await expect(preview).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(recap).toContainText('2 098,00');
    await expect(recapHeading).toBeFocused();
    await expect(recap).toContainText('30 séances');
    await expect(camilleOffer.locator('option:checked')).toContainText('30 séances');
    await expect(leaOffer.locator('option:checked')).toContainText('1 049,00');
    const accepted = confirmationResponse();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await accepted).status()).toBe(201);
    await expect(
      page.getByRole('status').filter({ hasText: 'Engagements enregistrés' })
    ).toBeFocused();
    const invoices = await prisma.invoice.findMany({
      where: { familyId: family.id },
      include: { items: true, installments: true },
    });
    expect(invoices).toHaveLength(1);
    expect(invoices[0].totalCents).toBe(209800);
    expect(invoices[0].items).toHaveLength(2);
    expect(invoices[0].installments).toHaveLength(10);
    const contracts = await prisma.riderContract.findMany({
      where: { rider: { familyId: family.id } },
      orderBy: { paymentCount: 'asc' },
      select: { sessionCount: true, paymentCount: true },
    });
    expect(contracts).toEqual([
      { sessionCount: 30, paymentCount: 3 },
      { sessionCount: 30, paymentCount: 10 },
    ]);
  });
}

test('les engagements saisonniers débitent une réservation et rendent la séance après absence', async ({
  page,
}) => {
  const scenario = await contractScenario(4, true);
  const { year, season: stored } = scenario;
  const contractCourse = await prisma.course.create({
    data: {
      title: `Cours de la nouvelle saison ${fixture.plan.id}`,
      instructorId: fixture.users[2].id,
      spaceId: fixture.space.id,
      startAt: new Date(`${year}-09-10T10:00:00Z`),
      endAt: new Date(`${year}-09-10T11:00:00Z`),
      capacity: 1,
      status: 'scheduled',
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
    },
  });
  fixture.extraCourseIds.push(contractCourse.id);
  await login(page, scenario.user);
  await page.goto('/app/planning');
  await page.getByLabel('Cavalier', { exact: true }).selectOption(scenario.riders[0].id);
  const courseRow = page.getByRole('listitem').filter({ hasText: contractCourse.title });
  await courseRow.getByRole('button', { name: /^Réserver le cours / }).click();
  await expect(
    page.getByRole('button', { name: /Signaler une absence pour Camille/ })
  ).toBeVisible();
  await page.goto('/app/compte');
  const camilleContract = page
    .getByRole('list', { name: 'Engagements existants' })
    .getByRole('listitem')
    .filter({ hasText: 'Camille Navigateur' });
  await expect(camilleContract).toContainText('31 séance(s) restante(s) sur 32');
  await page.goto('/app/planning');
  await page.getByRole('button', { name: /Signaler une absence pour Camille/ }).click();
  await page.getByRole('button', { name: "Confirmer l'absence", exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const storedBooking = await prisma.courseEnrollment.findUniqueOrThrow({
    where: { courseId_riderId: { courseId: contractCourse.id, riderId: scenario.riders[0].id } },
    include: { riderContract: true },
  });
  expect(storedBooking.riderContract.seasonId).toBe(stored.id);
  expect(storedBooking.riderContract.remainingSessions).toBe(32);
  expect(storedBooking.releasedAt).toBeTruthy();
  await page.goto('/app/compte');
  await expect(camilleContract).toContainText('32 séance(s) restante(s) sur 32');
});

test('le retour Checkout attend le règlement de l’échéance et ignore une confirmation sans cible', async ({
  page,
}) => {
  const { user, invoice } = await contractScenario(13, true);
  const installment = await prisma.invoiceInstallment.findFirstOrThrow({
    where: { invoiceId: invoice.id },
    orderBy: { dueOn: 'asc' },
  });
  let attempts = 0;
  await page.route('**/api/v1/public/payment-config', (route) =>
    route.fulfill({ json: { provider: 'stripe', mode: 'test' } })
  );
  await page.route('**/confirm-checkout', (route) => {
    attempts += 1;
    return route.fulfill({
      status: 503,
      json: { message: 'Vérification temporairement indisponible' },
    });
  });
  await login(page, user);
  const success = page.getByText('Paiement confirmé. Merci !', { exact: true });
  await page.goto('/app/factures?confirmed=1');
  await expect(page.getByText('0 / 10 échéances réglées')).toBeVisible();
  await expect(success).toHaveCount(0);

  await page.clock.install();
  const params = new URLSearchParams({
    paid: '1',
    invoice: invoice.id,
    installment: installment.id,
  });
  await page.goto(`/app/factures?${params}`);
  await expect(page.getByText('Paiement en cours de confirmation', { exact: false })).toBeVisible();
  await expect.poll(() => attempts).toBe(1);
  await expect(success).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Payer l’échéance / })).toBeDisabled();
  await page.getByRole('button', { name: `Voir la facture ${invoice.number}` }).click();
  const details = page.getByRole('dialog');
  await expect(
    details.getByRole('button', { name: 'Payer l’échéance 1', exact: true })
  ).toBeDisabled();
  await expect(
    details.getByRole('button', { name: 'Payer l’échéance 2', exact: true })
  ).toBeEnabled();
  await details.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.clock.fastForward(120_000);
  await expect(page.getByText('Le règlement reste en attente.', { exact: false })).toBeVisible();
  await prisma.invoiceInstallment.update({
    where: { id: installment.id },
    data: { paidAt: new Date() },
  });
  await page.getByRole('button', { name: 'Vérifier le règlement', exact: true }).click();
  await expect(success).toBeVisible();
  await expect(page.getByText('1 / 10 échéances réglées')).toBeVisible();
  await expect(page).toHaveURL(/confirmed=1/);
  expect(attempts).toBe(2);
});

test('le retour Checkout laisse réessayer une échéance en échec', async ({ page }) => {
  const { user, invoice } = await contractScenario(14, true);
  const installment = await prisma.invoiceInstallment.findFirstOrThrow({
    where: { invoiceId: invoice.id },
    orderBy: { dueOn: 'asc' },
  });
  const target = `**/invoices/${invoice.id}/installments/${installment.id}`;
  let newAttempts = 0;
  await page.route('**/api/v1/public/payment-config', (route) =>
    route.fulfill({ json: { provider: 'stripe', mode: 'test' } })
  );
  await page.route(`${target}/confirm-checkout`, (route) => route.fulfill({ json: {} }));
  await page.route(`${target}/checkout`, (route) => {
    newAttempts += 1;
    return route.fulfill({ status: 503, json: { message: 'Checkout indisponible en recette' } });
  });
  await login(page, user);
  const params = new URLSearchParams({
    paid: '1',
    invoice: invoice.id,
    installment: installment.id,
  });
  await page.goto(`/app/factures?${params}`);
  const pay = page.getByRole('button', { name: /^Payer l’échéance / });
  await expect(pay).toBeDisabled();
  await prisma.invoiceInstallment.update({
    where: { id: installment.id },
    data: { stripePaymentFailedAt: new Date() },
  });
  await expect(page.getByText('Le paiement a échoué.', { exact: false })).toBeVisible();
  await expect(page.getByText('0 / 10 échéances réglées')).toBeVisible();
  await expect(pay).toBeEnabled();
  await pay.click();
  await expect.poll(() => newAttempts).toBe(1);
});

test('les paiements partiels conservent les droits et les engagements sont consultables par le club', async ({
  page,
}) => {
  const scenario = await contractScenario(3, true);
  const invoices = [scenario.invoice];
  const contractId = scenario.contracts.find(
    (contract) => contract.riderId === scenario.riders[0].id
  ).id;
  await login(page, scenario.user);
  await page.goto('/app/factures');
  await expect(page.getByText('0 / 10 échéances réglées')).toBeVisible();
  await page.getByRole('button', { name: /^Payer l’échéance / }).click();
  await expect(page.getByText('1 / 10 échéances réglées')).toBeVisible();
  await page
    .getByRole('button', { name: 'Voir la facture ' + invoices[0].number, exact: true })
    .click();
  const invoiceDialog = page.getByRole('dialog');
  await expect(
    invoiceDialog.getByRole('heading', { name: 'Échéancier', exact: true })
  ).toBeVisible();
  await invoiceDialog.getByRole('button', { name: 'Payer l’échéance 2', exact: true }).click();
  await expect(
    invoiceDialog.getByRole('button', { name: 'Payer l’échéance 2', exact: true })
  ).toHaveCount(0);
  await expect(invoiceDialog.getByText('Réglée le', { exact: false })).toHaveCount(2);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  const partialInvoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoices[0].id },
    include: { installments: true },
  });
  expect(partialInvoice.status).toBe('sent');
  expect(partialInvoice.installments.filter((item) => item.paidAt)).toHaveLength(2);
  expect(
    (await prisma.riderContract.findUniqueOrThrow({ where: { id: contractId } })).remainingSessions
  ).toBe(32);
  await invoiceDialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await logout(page);
  await login(page, fixture.users[2]);
  await page.goto('/admin/clients');
  const memberRow = page.getByRole('listitem').filter({ hasText: scenario.user.email });
  await expect(memberRow).toBeVisible();
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await memberRow.getByRole('button', { name: 'Engagements' }).click();
  await expect(page.getByRole('dialog')).toContainText('Léa Navigateur');
  await expect(page.getByRole('dialog')).toContainText('32 séance(s) restante(s) sur 32');
});

test('le bénévolat conserve l’inscription personnelle et libère la place après désinscription', async ({
  page,
}) => {
  const mission = await volunteerScenario();
  await login(page, fixture.users[0]);
  await page.goto('/app/benevolat');
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: mission.title, exact: true }) });
  await card.getByRole('button', { name: "S'inscrire", exact: true }).click();
  await expect(card).toContainText('Vous êtes inscrit à cette mission.');
  await expect(card).toContainText('0 place(s) restante(s)');
  await page.reload();
  await expect(card.getByRole('button', { name: 'Se désinscrire', exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Se désinscrire', exact: true }).click();
  await expect(card.getByRole('button', { name: "S'inscrire", exact: true })).toBeEnabled();
  await expect(card).toContainText('1 place(s) restante(s)');
  expect(await prisma.volunteerSignup.count({ where: { missionId: mission.id } })).toBe(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
});

test('le bénévolat conserve la visibilité personnelle après un changement de compte', async ({
  page,
}) => {
  const mission = await volunteerScenario(true);
  await login(page, fixture.users[0]);
  await page.goto('/app/benevolat');
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: mission.title, exact: true }) });
  await expect(card).toContainText('Vous êtes inscrit à cette mission.');
  await logout(page);
  await login(page, fixture.users[1]);
  await page.goto('/app/benevolat');
  await expect(card.getByRole('button', { name: 'Mission complète', exact: true })).toBeDisabled();
  await expect(card).not.toContainText('Vous êtes inscrit à cette mission.');
  const signup = await prisma.volunteerSignup.findMany({ where: { missionId: mission.id } });
  expect(signup).toHaveLength(1);
  expect(signup[0].userId).toBe(fixture.users[0].id);
});

test.describe('horaires du bénévolat à Marseille', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('le bénévolat refuse la suppression admin d’une mission occupée et permet de fermer le dialogue', async ({
    page,
  }) => {
    const mission = await volunteerScenario(true);
    await login(page, fixture.users[2]);
    await page.goto('/admin/benevolat');
    const card = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: mission.title, exact: true }) });
    await card.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('bénévoles inscrits');
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(card).toBeVisible();
    expect(await prisma.volunteerSignup.count({ where: { missionId: mission.id } })).toBe(1);
    expect(await prisma.volunteerMission.findUnique({ where: { id: mission.id } })).not.toBeNull();
    await card.getByRole('button', { name: 'Modifier', exact: true }).click();
    const civilStart = new Date(clubCivilTime(mission.startAt)).toISOString().slice(0, 16);
    await expect(page.getByLabel('Début', { exact: true })).toHaveValue(civilStart);
    const newTitle = `${mission.title} modifiée`;
    await page.getByLabel('Titre', { exact: true }).fill(newTitle);
    await page.getByLabel('Fin', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Mission mise à jour');
    const updated = await prisma.volunteerMission.findUniqueOrThrow({ where: { id: mission.id } });
    expect(updated.startAt).toEqual(mission.startAt);
    expect(updated.endAt).toBeNull();
    await logout(page);
    await login(page, fixture.users[0]);
    await page.goto('/app/benevolat');
    const familyCard = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: newTitle, exact: true }) });
    await expect(familyCard).toContainText(civilStart.slice(11));
  });
});

test('la vitrine sert les cours et saisons sous une charge locale bornée', async ({
  request,
}, testInfo) => {
  const catalogue = [
    { path: '/api/v1/public/courses', collection: 'courses', id: fixture.course.id },
    { path: '/api/v1/public/school-seasons', collection: 'seasons', id: fixture.bookingSeasonId },
  ];
  const latencies = [];
  for (let batch = 0; batch < 5; batch += 1) {
    await Promise.all(
      Array.from({ length: 12 }, async (_, index) => {
        const { path, collection, id } = catalogue[index % catalogue.length];
        const startedAt = performance.now();
        const response = await request.get(path, { timeout: 5000 });
        expect(response.status()).toBe(200);
        const body = await response.json();
        latencies.push(performance.now() - startedAt);
        expect(body[collection]).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
        await response.dispose();
      })
    );
  }
  latencies.sort((a, b) => a - b);
  const result = {
    requests: latencies.length,
    concurrency: 12,
    medianMs: Math.round(latencies[Math.ceil(latencies.length * 0.5) - 1]),
    p95Ms: Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1]),
    maxMs: Math.round(latencies.at(-1)),
  };
  await testInfo.attach('charge-locale', {
    body: JSON.stringify(result),
    contentType: 'application/json',
  });
});

test('la vitrine affiche les forfaits publiés et l’admin crée une facture ponctuelle explicite', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const catalogue = page.locator('#formules');
  const initialSeason = await prisma.schoolSeason.findUniqueOrThrow({
    where: { id: fixture.bookingSeasonId },
  });
  await expect(catalogue).toContainText(initialSeason.name);
  await expect(catalogue).toContainText('100,00');
  await expect(catalogue).toContainText('par cavalier');
  await expect(catalogue).toContainText('Engagement annuel, payable en trois ou dix fois.');
  await expect(catalogue).not.toContainText('/ mois');
  const overflowElements = await page.locator('body').evaluate((body) =>
    [...body.querySelectorAll('*')]
      .map((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          className: element.className,
          right: Math.round(bounds.right),
          width: Math.round(bounds.width),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          wrap: globalThis.getComputedStyle(element).overflowWrap,
        };
      })
      .filter(
        (item) => item.right > globalThis.innerWidth + 1 || item.scrollWidth > item.clientWidth + 1
      )
      .slice(0, 20)
  );
  expect(
    await page.locator('html').evaluate((element) => element.scrollWidth),
    JSON.stringify(overflowElements)
  ).toBeLessThanOrEqual(page.viewportSize().width);

  await login(page, fixture.users[2]);
  await page.goto('/admin/facturation');
  await expect(page.getByRole('button', { name: /factures.*mois/ })).toHaveCount(0);
  await page.getByLabel('Famille', { exact: true }).selectOption(fixture.families[0].id);
  const firstItem = page.getByRole('group', { name: 'Prestation 1', exact: true });
  await firstItem.getByLabel('Libellé', { exact: true }).fill('Location de matériel');
  await firstItem.getByLabel('Quantité', { exact: true }).fill('2');
  await firstItem.getByLabel('Prix unitaire TTC (€)', { exact: true }).fill('12,34');
  await page.getByRole('button', { name: 'Ajouter une prestation', exact: true }).click();
  const secondItem = page.getByRole('group', { name: 'Prestation 2', exact: true });
  await secondItem.getByLabel('Libellé', { exact: true }).fill('Prestation ponctuelle');
  await secondItem.getByLabel('Prix unitaire TTC (€)', { exact: true }).fill('3');
  await expect(page.getByText('Total TTC : 27,68', { exact: false })).toBeVisible();
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/admin/invoices') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Générer', exact: true }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const result = await response.json();
  expect(result.invoice.totalCents).toBe(2768);
  await expect(page.getByText('Brouillon créé.', { exact: false })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: result.invoice.number });
  await row
    .getByRole('button', { name: 'Voir la facture ' + result.invoice.number, exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Location de matériel');
  await expect(page.getByRole('dialog')).toContainText('Prestation ponctuelle');
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  const persisted = await prisma.invoice.findUniqueOrThrow({
    where: { id: result.invoice.id },
    include: { installments: true, items: true },
  });
  expect(persisted.status).toBe('draft');
  expect(persisted.installments).toHaveLength(0);
  expect(persisted.items).toHaveLength(2);
  expect(persisted.items.find((item) => item.label === 'Location de matériel')?.unitCents).toBe(
    1234
  );
  expect(persisted.items.every((item) => item.riderContractId === null)).toBe(true);

  const dialog = page.getByRole('dialog');
  await dialog.getByText('Historique financier', { exact: true }).click();
  await expect(dialog.getByText('Aucun changement consigné pour cette facture.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  const sent = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/v1/admin/invoices/${persisted.id}/send`) &&
      res.request().method() === 'POST'
  );
  await row.getByRole('button', { name: 'Envoyer', exact: true }).click();
  expect((await sent).status()).toBe(200);
  const notificationWhere = {
    userId: fixture.users[0].id,
    type: 'invoice_created',
    body: { contains: persisted.number },
  };
  expect(await prisma.notification.count({ where: notificationWhere })).toBe(1);
  await expect
    .poll(() => prisma.billingEmail.count({ where: { invoiceId: persisted.id } }))
    .toBe(0);
  await row
    .getByRole('button', { name: `Voir la facture ${persisted.number}`, exact: true })
    .click();
  await dialog.getByText('Historique financier', { exact: true }).click();
  const journal = dialog.getByRole('list', { name: 'Changements financiers' });
  await expect(journal.getByRole('listitem')).toHaveCount(1);
  await expect(journal).toContainText('Facture émise');
  await expect(journal).toContainText('Brouillon → Envoyée');
  await journal.screenshot({ path: testInfo.outputPath('historique-financier.png') });

  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await logout(page);
  await login(page, fixture.users[0]);
  await page.goto('/app/factures');
  await expect(
    page.getByRole('button', { name: `Voir la facture ${persisted.number}`, exact: true })
  ).toBeVisible();
  await page.goto('/app/notifications');
  const notice = page.getByText('Nouvelle facture disponible', { exact: true });
  await expect(notice).toBeVisible();
  await expect(page.getByText(new RegExp(persisted.number))).toBeVisible();

  await page.route('**/api/v1/public/payment-config', (route) =>
    route.fulfill({ json: { provider: 'unavailable', mode: null } })
  );
  await page.goto('/app/factures');
  await expect(page.getByRole('status')).toContainText('Le paiement en ligne est indisponible');
  await expect(page.getByRole('button', { name: /^Payer/ })).toHaveCount(0);
  await page
    .getByRole('button', { name: `Voir la facture ${persisted.number}`, exact: true })
    .click();
  await expect(dialog).toContainText('Location de matériel');
  await expect(dialog.getByRole('button', { name: /^Payer/ })).toHaveCount(0);
});

test('le planning refuse un moniteur occupé, conserve la saisie et accepte le créneau suivant', async ({
  page,
}) => {
  const instructor = await prisma.user.create({
    data: {
      email: `coach-${fixture.plan.id}@browser-test.local`,
      passwordHash: await hashPassword('MotDePasse123'),
      firstName: 'Moniteur',
      lastName: 'Créneau navigateur',
      role: 'instructor',
    },
  });
  fixture.users.push(instructor);
  const otherSpace = await prisma.space.create({
    data: { name: `Carrière ${fixture.plan.id}`, type: 'outdoor', capacity: 8 },
  });
  fixture.extraSpaceIds.push(otherSpace.id);
  const startAt = new Date(fixture.course.startAt.getTime() + 14 * 86400000);
  startAt.setUTCSeconds(0, 0);
  const endAt = new Date(startAt.getTime() + 3600000);
  const existing = await prisma.course.create({
    data: {
      title: 'Cours du moniteur occupé',
      instructorId: instructor.id,
      spaceId: fixture.space.id,
      startAt,
      endAt,
      capacity: 6,
      status: 'scheduled',
    },
  });
  fixture.extraCourseIds.push(existing.id);
  await login(page, fixture.users[2]);
  await page.goto('/admin/planning');
  const title = `Créneau vérifié ${fixture.plan.id}`;
  const localInput = (instant) => new Date(clubCivilTime(instant)).toISOString().slice(0, 16);
  await page.getByLabel('Titre', { exact: true }).fill(title);
  await page.getByLabel('Moniteur', { exact: true }).selectOption(instructor.id);
  await page.getByLabel('Lieu de cours', { exact: true }).selectOption(otherSpace.id);
  await page.getByLabel('Capacité', { exact: true }).fill('6');
  await page.getByLabel('Début', { exact: true }).fill(localInput(startAt));
  await page.getByLabel('Fin', { exact: true }).fill(localInput(endAt));
  const responseForCreate = () =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/courses') && response.request().method() === 'POST'
    );
  const blocked = responseForCreate();
  await page.getByRole('button', { name: 'Créer le cours', exact: true }).click();
  expect((await blocked).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText('Le moniteur encadre déjà un cours');
  await expect(page.getByLabel('Titre', { exact: true })).toHaveValue(title);
  expect(await prisma.course.count({ where: { title } })).toBe(0);
  await page.getByLabel('Début', { exact: true }).fill(localInput(endAt));
  await page
    .getByLabel('Fin', { exact: true })
    .fill(localInput(new Date(endAt.getTime() + 3600000)));
  const accepted = responseForCreate();
  await page.getByRole('button', { name: 'Créer le cours', exact: true }).click();
  const response = await accepted;
  expect(response.status()).toBe(201);
  fixture.extraCourseIds.push((await response.json()).course.id);
  await expect(page.getByRole('status')).toContainText('créé');
  await expect(page.getByLabel('Titre', { exact: true })).toHaveValue('');
});

test.describe('cours ponctuels et fermetures à Marseille', () => {
  test.use({ timezoneId: 'Europe/Paris' });
  test('le planning refuse un cours ponctuel fermé, conserve la saisie et accepte le jour de reprise', async ({
    page,
  }) => {
    const scenario = await contractScenario(5);
    const instructor = await prisma.user.create({
      data: {
        email: `calendar-${randomUUID()}@browser-test.local`,
        passwordHash: fixture.users[0].passwordHash,
        firstName: 'Moniteur',
        lastName: 'Calendrier',
        role: 'instructor',
      },
    });
    fixture.users.push(instructor);
    await login(page, fixture.users[2]);
    await page.goto('/admin/planning');
    const title = `Cours ponctuel calendrier ${randomUUID()}`;
    await page.getByLabel('Titre', { exact: true }).fill(title);
    await page.getByLabel('Moniteur', { exact: true }).selectOption(instructor.id);
    await page.getByLabel('Lieu de cours', { exact: true }).selectOption(fixture.space.id);
    await page.getByLabel('Capacité', { exact: true }).fill('1');
    await page.getByLabel('Début', { exact: true }).fill(`${scenario.year}-10-20T10:00`);
    await page.getByLabel('Fin', { exact: true }).fill(`${scenario.year}-10-20T11:00`);
    const createdResponse = () =>
      page.waitForResponse(
        (res) => res.url().endsWith('/api/v1/courses') && res.request().method() === 'POST'
      );
    const blocked = createdResponse();
    await page.getByRole('button', { name: 'Créer le cours', exact: true }).click();
    expect((await blocked).status()).toBe(400);
    await expect(page.getByRole('alert')).toContainText('fermeture');
    await expect(page.getByLabel('Titre', { exact: true })).toHaveValue(title);
    await expect(page.getByLabel('Début', { exact: true })).toHaveValue(
      `${scenario.year}-10-20T10:00`
    );
    expect(await prisma.course.count({ where: { title } })).toBe(0);
    await page.getByLabel('Début', { exact: true }).fill(`${scenario.year}-11-03T10:00`);
    await page.getByLabel('Fin', { exact: true }).fill(`${scenario.year}-11-03T11:00`);
    const accepted = createdResponse();
    await page.getByRole('button', { name: 'Créer le cours', exact: true }).click();
    const response = await accepted;
    expect(response.status()).toBe(201);
    const id = (await response.json()).course.id;
    fixture.extraCourseIds.push(id);
    await expect(page.getByRole('status')).toContainText('créé');
    const stored = await prisma.course.findUniqueOrThrow({ where: { id } });
    expect(stored.startAt.toISOString()).toBe(`${scenario.year}-11-03T09:00:00.000Z`);
  });
});

test.describe('séries à heure de Marseille', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('le formulaire génère une série à la même heure locale après le changement d’heure', async ({
    page,
  }) => {
    const instructor = await prisma.user.create({
      data: {
        email: `season-coach-${fixture.plan.id}@browser-test.local`,
        passwordHash: await hashPassword('MotDePasse123'),
        firstName: 'Moniteur',
        lastName: 'Heure locale',
        role: 'instructor',
      },
    });
    fixture.users.push(instructor);
    await prisma.schoolClosure.create({
      data: {
        seasonId: fixture.bookingSeasonId,
        label: 'Toussaint test',
        startOn: new Date('2026-10-17'),
        resumeOn: new Date('2026-11-02'),
      },
    });
    await login(page, fixture.users[2]);
    await page.goto('/admin/planning');
    await page.getByLabel('Titre', { exact: true }).fill(`Série heure locale ${fixture.plan.id}`);
    await page.getByLabel('Moniteur', { exact: true }).selectOption(instructor.id);
    await page.getByLabel('Lieu de cours', { exact: true }).selectOption(fixture.space.id);
    await page.getByLabel('Capacité', { exact: true }).fill('6');
    await page.getByLabel('Début', { exact: true }).fill('2026-10-11T10:00');
    await page.getByLabel('Fin', { exact: true }).fill('2026-10-11T11:00');
    await page.getByLabel('Fin de récurrence', { exact: true }).fill('2026-11-15T10:00');
    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/courses') && response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Créer le cours', exact: true }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    const parent = (await response.json()).course;
    fixture.extraCourseIds.push(parent.id);
    const children = await prisma.course.findMany({
      where: { parentCourseId: parent.id },
      orderBy: { startAt: 'asc' },
    });
    fixture.extraCourseIds.push(...children.map((row) => row.id));
    expect(parent.startAt).toBe('2026-10-11T08:00:00.000Z');
    expect(children.map((row) => row.startAt.toISOString())).toEqual([
      '2026-11-08T09:00:00.000Z',
      '2026-11-15T09:00:00.000Z',
    ]);
    await expect(page.getByRole('status')).toContainText('créé');
    await expect(page.getByRole('status')).toContainText('3 occurrence(s) exclue(s)');
    await expect(page.getByLabel('Titre', { exact: true })).toHaveValue('');
  });
});
