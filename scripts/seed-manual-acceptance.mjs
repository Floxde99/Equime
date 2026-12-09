import assert from 'node:assert/strict';
import process from 'node:process';

import { schoolSeasonBodySchema } from '@equime/shared';

import { assertDemoSeedEnvironment } from '../apps/api/prisma/seed-safety.js';
import { demoTeachingStarts } from '../apps/api/prisma/seed-school.js';

assertDemoSeedEnvironment();
const { prisma } = await import('../apps/api/src/lib/prisma.js');
const { redis } = await import('../apps/api/src/lib/redis.js');
const { payInvoice } = await import('../apps/api/src/services/billingService.js');
const { createCourse, enrollRider, listEnrollableCourses, overrideHorse } =
  await import('../apps/api/src/services/courseService.js');
const { createEvent, registerRider } = await import('../apps/api/src/services/eventService.js');
const { quoteClientContracts } = await import('../apps/api/src/services/contractService.js');
const { createSchoolSeason, publishSchoolSeason, saveSeasonOffer } =
  await import('../apps/api/src/services/seasonService.js');

try {
  const [existing, plan] = await Promise.all([
    prisma.schoolSeason.findFirstOrThrow({ orderBy: { endOn: 'desc' }, select: { endOn: true } }),
    prisma.subscriptionPlan.findUniqueOrThrow({ where: { name: 'Découverte' } }),
  ]);
  const year = existing.endOn.getUTCFullYear();
  const tenDays = Array.from({ length: 10 }, (_, index) => {
    const month = 8 + index;
    return `${year + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-10`;
  });
  const season = await createSchoolSeason(
    schoolSeasonBodySchema.parse({
      name: `Recette devis ${year}–${year + 1}`,
      schoolZone: 'B',
      startOn: `${year}-09-05`,
      endOn: `${year + 1}-06-25`,
      firstTermEndsOn: `${year}-12-18`,
      secondTermEndsOn: `${year + 1}-04-16`,
      closures: [
        {
          label: 'Fermeture fictive de recette',
          startOn: `${year}-10-18`,
          resumeOn: `${year}-11-03`,
        },
      ],
      paymentSchedules: [
        { installments: 3, dueDays: [tenDays[0], tenDays[4], tenDays[7]] },
        { installments: 10, dueDays: tenDays },
      ],
    })
  );
  const offer = await saveSeasonOffer(season.id, {
    planId: plan.id,
    period: 0,
    priceCents: 60000,
    sessionCount: 32,
  });
  await publishSchoolSeason(season.id);

  const [mainSeason, family, admin, coach, space] = await Promise.all([
    prisma.schoolSeason.findFirstOrThrow({
      orderBy: { startOn: 'asc' },
      include: { closures: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { email: 'lina@equime.local' },
      include: { family: { include: { riders: true } } },
    }),
    prisma.user.findUniqueOrThrow({ where: { email: 'admin@equime.local' } }),
    prisma.user.findUniqueOrThrow({ where: { email: 'coach@equime.local' } }),
    prisma.space.create({ data: { name: 'Manège de recette', type: 'indoor', capacity: 4 } }),
  ]);
  const rider = family.family?.riders.find(({ firstName }) => firstName === 'Emma');
  const lucas = family.family?.riders.find(({ firstName }) => firstName === 'Lucas');
  if (!rider || !lucas) throw new Error('Cavaliers de recette introuvables');
  const quote = await quoteClientContracts(family.id, {
    seasonId: season.id,
    selections: [
      { riderId: rider.id, offerId: offer.id, paymentCount: 10 },
      { riderId: lucas.id, offerId: offer.id, paymentCount: 3 },
    ],
  });
  assert.deepEqual(
    quote.lines.map(({ paymentCount }) => paymentCount).sort((a, b) => a - b),
    [3, 10]
  );
  assert.equal(quote.totalCents, 108000);
  process.stdout.write(
    `Saison prête pour le devis : ${season.name}, famille Lina, formule Découverte.\n`
  );
  // À 11 h, les cours habituels du mercredi et du samedi sont terminés ou n’ont pas commencé.
  // Le dimanche reste réservé au concours de démonstration.
  const now = new Date();
  const startAt = [1, 2, 3, 4, 5, 6]
    .flatMap((weekday) => demoTeachingStarts(mainSeason, weekday, 11))
    .sort((a, b) => a - b)
    .find((start) => start > now);
  if (!startAt) throw new Error('Aucun créneau ouvert pour la recette des moniteurs');
  const [replacement, horse] = await Promise.all([
    prisma.user.create({
      data: {
        email: 'remplacement@equime.local',
        passwordHash: coach.passwordHash,
        firstName: 'Camille',
        lastName: 'Relais',
        role: 'instructor',
      },
    }),
    prisma.horse.create({
      data: { name: 'Étoile de recette', minLevel: 'initiation', maxLevel: 'galop_7' },
    }),
  ]);
  const course = await createCourse({
    title: 'Recette appel et incident',
    instructorId: coach.id,
    spaceId: space.id,
    startAt,
    endAt: new Date(startAt.getTime() + 3600000),
    capacity: 4,
    minLevel: 'galop_2',
    maxLevel: 'galop_4',
    status: 'scheduled',
  });
  const enrollment = await enrollRider(family.id, course.id, rider.id);
  await overrideHorse(course.id, enrollment.id, horse.id, admin);
  process.stdout.write(
    `Cours prêt pour l’appel et l’incident : ${course.title}, ${rider.firstName} et ${horse.name}. Monitrice de remplacement : ${replacement.firstName} ${replacement.lastName}.\n`
  );

  const alex = await prisma.user.findUniqueOrThrow({ where: { email: 'alex@equime.local' } });
  const alexRider = await prisma.rider.findFirstOrThrow({
    where: { firstName: 'Chloé', family: { userId: alex.id } },
  });
  const chloe = await prisma.rider.update({
    where: { id: alexRider.id },
    data: { licenseStatus: 'approved' },
  });
  const absenceStart = new Date(startAt.getTime() + 2 * 3600000);
  const absenceCourse = await createCourse({
    title: 'Recette absence et place libérée',
    instructorId: replacement.id,
    spaceId: space.id,
    startAt: absenceStart,
    endAt: new Date(absenceStart.getTime() + 3600000),
    capacity: 1,
    minLevel: 'galop_3',
    maxLevel: 'galop_5',
    status: 'scheduled',
  });
  const proposals = await listEnrollableCourses(alex.id);
  assert(proposals.find(({ id }) => id === absenceCourse.id)?.eligibleRiderIds.includes(chloe.id));
  const absenceEnrollment = await enrollRider(family.id, absenceCourse.id, rider.id);
  assert(absenceEnrollment.quotaDebited);
  await overrideHorse(absenceCourse.id, absenceEnrollment.id, horse.id, admin);

  const stageStart = new Date(startAt.getTime() + 4 * 3600000);
  const stage = await createEvent({
    title: 'Recette annulation du stage',
    type: 'stage',
    instructorId: replacement.id,
    spaceId: space.id,
    startAt: stageStart,
    endAt: new Date(stageStart.getTime() + 3600000),
    capacity: 2,
    priceCents: 4500,
  });
  const unpaidRegistration = await registerRider(family.id, stage.id, rider.id);
  const paidRegistration = await registerRider(alex.id, stage.id, chloe.id);
  const paidLine = await prisma.invoiceItem.findUniqueOrThrow({
    where: { eventRegistrationId: paidRegistration.id },
  });
  assert.equal((await payInvoice(alex.id, paidLine.invoiceId)).status, 'paid');
  const unpaidLine = await prisma.invoiceItem.findUniqueOrThrow({
    where: { eventRegistrationId: unpaidRegistration.id },
    include: { invoice: { select: { status: true } } },
  });
  assert.equal(unpaidLine.invoice.status, 'sent');
  process.stdout.write(
    `Séances prêtes : ${absenceCourse.title} (Lina puis Alex) et ${stage.title} (Lina impayé, Alex payé en simulation).\n`
  );
} finally {
  redis.disconnect();
  await prisma.$disconnect();
}
