import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { horseWeek } from '../lib/horseWeeks.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { getHorse } from '../services/horseService.js';

import {
  accessTokenFor,
  authHeader,
  createBookingContract,
  createUser,
  createHorseWorkFixture,
  familyIdOf,
  nextSchoolCourseStart,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
  createEventFixture,
} from './coreHelpers.js';

const app = createApp();
let adminToken, clientToken, rider, secondRider, course, event, horse;
async function reset() {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
}
beforeEach(async () => {
  await reset();
  const admin = await createUser({ role: 'admin', email: 'schedule-admin@test.fr' });
  const client = await createUser({ role: 'client', email: 'schedule-client@test.fr' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  const familyId = await familyIdOf(client.id);
  const riders = [];
  for (const firstName of ['Premier', 'Second'])
    riders.push(
      await prisma.rider.create({
        data: {
          familyId,
          firstName,
          lastName: 'Planning',
          birthdate: new Date('2012-01-01'),
          level: 'galop_2',
          medicalCertificateStatus: 'approved',
          licenseStatus: 'approved',
        },
      })
    );
  [rider, secondRider] = riders;
  const space = await prisma.space.create({
    data: { name: 'Manège planning', type: 'indoor', capacity: 12 },
  });
  const startAt = nextSchoolCourseStart();
  course = await prisma.course.create({
    data: {
      title: 'Cours planning',
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      instructorId: admin.id,
      spaceId: space.id,
      capacity: 2,
      status: 'scheduled',
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
    },
  });
  event = await createEventFixture({
    data: {
      title: 'Stage planning',
      type: 'stage',
      startAt,
      endAt: course.endAt,
      capacity: 2,
      priceCents: 4500,
    },
  });
  horse = await prisma.horse.create({
    data: {
      name: 'Monture unique',
      status: 'fit',
      minLevel: 'initiation',
      maxLevel: 'galop_7',
      weeklyLoadHours: 0,
      maxWeeklyLoadHours: 12,
    },
  });
  await createBookingContract(rider.id, startAt);
});
afterAll(async () => {
  await reset();
  await prisma.$disconnect();
  redis.disconnect();
});
function enroll(id = rider.id, slot = course.id, force = false) {
  return request(app)
    .post(`/api/v1/courses/${slot}/enrollments`)
    .set(authHeader(force ? adminToken : clientToken))
    .send({ riderId: id, force });
}
function register(id = rider.id, slot = event.id, force = false) {
  return request(app)
    .post(`/api/v1/events/${slot}/registrations`)
    .set(authHeader(force ? adminToken : clientToken))
    .send({ riderId: id, force });
}
function assign(slot = course.id) {
  return request(app)
    .post(`/api/v1/courses/${slot}/assign-horses`)
    .set(authHeader(adminToken))
    .send({});
}

it('refuse un stage chevauchant un cours, même en force, sans créer de facture', async () => {
  await enroll().expect(201);
  await register().expect(409);
  await register(rider.id, event.id, true).expect(409);
  expect(await prisma.invoice.count()).toBe(0);
  expect(await prisma.eventRegistration.count()).toBe(0);
});
it('refuse un cours chevauchant un stage sans débiter les droits et le retire des propositions', async () => {
  await register().expect(201);
  await enroll().expect(409);
  await enroll(rider.id, course.id, true).expect(409);
  expect(
    (await prisma.riderContract.findFirstOrThrow({ where: { riderId: rider.id } }))
      .remainingSessions
  ).toBe(10);
  const available = await request(app)
    .get('/api/v1/courses/enrollable')
    .set(authHeader(clientToken));
  expect(available.body.courses.map((row) => row.id)).not.toContain(course.id);
});
it('sérialise une réservation de cours et de stage simultanées pour le même cavalier', async () => {
  const results = await Promise.all([enroll(), register()]);
  expect(results.map((row) => row.status).sort()).toEqual([201, 409]);
  const courseCount = await prisma.courseEnrollment.count();
  const eventCount = await prisma.eventRegistration.count();
  expect(courseCount + eventCount).toBe(1);
  expect(await prisma.invoice.count()).toBe(eventCount);
  expect(
    (await prisma.riderContract.findFirstOrThrow({ where: { riderId: rider.id } }))
      .remainingSessions
  ).toBe(10 - courseCount);
});
it('refuse deux stages qui se chevauchent mais autorise deux créneaux contigus', async () => {
  await register().expect(201);
  const other = await createEventFixture({
    data: {
      title: 'Second stage',
      type: 'stage',
      startAt: event.startAt,
      endAt: event.endAt,
      capacity: 2,
    },
  });
  await register(rider.id, other.id).expect(409);
  await prisma.event.update({
    where: { id: other.id },
    data: { startAt: event.endAt, endAt: new Date(event.endAt.getTime() + 3600000) },
  });
  await register(rider.id, other.id).expect(201);
});
it('refuse le déplacement d’un cours inscrit sur un stage réservé au cavalier', async () => {
  await prisma.event.update({
    where: { id: event.id },
    data: { startAt: course.endAt, endAt: new Date(course.endAt.getTime() + 3600000) },
  });
  await register().expect(201);
  await enroll().expect(201);
  await request(app)
    .patch(`/api/v1/courses/${course.id}`)
    .set(authHeader(adminToken))
    .send({ startAt: course.endAt, endAt: new Date(course.endAt.getTime() + 3600000) })
    .expect(409);
});
it('garde la monture du premier cours et prévient le second cours au même horaire', async () => {
  const [coach, space] = await Promise.all([
    createUser({ role: 'instructor', email: 'schedule-second-coach@example.invalid' }),
    prisma.space.create({ data: { name: 'Second manège', type: 'indoor', capacity: 4 } }),
  ]);
  const secondCourse = await prisma.course.create({
    data: {
      title: 'Cours au même horaire',
      startAt: course.startAt,
      endAt: course.endAt,
      instructorId: coach.id,
      spaceId: space.id,
      capacity: 2,
      status: 'scheduled',
    },
  });
  await createBookingContract(secondRider.id, course.startAt);
  const first = (await enroll().expect(201)).body.enrollment;
  const second = (await enroll(secondRider.id, secondCourse.id).expect(201)).body.enrollment;
  expect((await assign().expect(200)).body.assignments).toHaveLength(1);
  const { body } = await assign(secondCourse.id).expect(200);
  expect(body.assignments).toHaveLength(0);
  expect(body.conflicts).toHaveLength(1);
  await request(app)
    .patch(`/api/v1/courses/${secondCourse.id}/enrollments/${second.id}/horse`)
    .set(authHeader(adminToken))
    .send({ horseId: horse.id })
    .expect(400);
  const saved = await prisma.courseEnrollment.findMany({
    where: { id: { in: [first.id, second.id] } },
  });
  expect(saved).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: first.id, horseId: horse.id }),
      expect.objectContaining({ id: second.id, horseId: null }),
    ])
  );
});

it('ne choisit pas au cours une monture déjà occupée au stage et refuse son override', async () => {
  const reg = await register(secondRider.id).expect(201);
  expect(reg.body.registration.horse.id).toBe(horse.id);
  const booking = await enroll().expect(201);
  const result = await assign().expect(200);
  expect(result.body.assignments).toHaveLength(0);
  expect(result.body.conflicts).toHaveLength(1);
  await request(app)
    .patch(`/api/v1/courses/${course.id}/enrollments/${booking.body.enrollment.id}/horse`)
    .set(authHeader(adminToken))
    .send({ horseId: horse.id })
    .expect(400);
});
it('ne choisit pas au stage une monture déjà occupée au cours, puis la rend disponible après absence', async () => {
  const booking = await enroll().expect(201);
  await assign().expect(200);
  const reg = await register(secondRider.id).expect(201);
  expect(reg.body.registration.horse).toBeNull();
  await request(app)
    .patch(`/api/v1/events/${event.id}/registrations/${reg.body.registration.id}/horse`)
    .set(authHeader(adminToken))
    .send({ horseId: horse.id })
    .expect(400);
  await request(app)
    .patch(`/api/v1/courses/${course.id}/enrollments/${booking.body.enrollment.id}/attendance`)
    .set(authHeader(clientToken))
    .send({ attendance: 'excused' })
    .expect(200);
  const assigned = await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  expect(assigned.body.assignments).toHaveLength(1);
});
it('ne double-attribue pas une monture lorsque cours et stage sont traités simultanément', async () => {
  const booking = await enroll().expect(201);
  await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: secondRider.id, status: 'confirmed' },
  });
  const results = await Promise.all([
    assign(),
    request(app)
      .post(`/api/v1/events/${event.id}/assign-horses`)
      .set(authHeader(adminToken))
      .send({}),
  ]);
  expect(results.map((row) => row.status)).toEqual([200, 200]);
  expect(results.reduce((count, row) => count + row.body.assignments.length, 0)).toBe(1);
  expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(1);
  expect(
    (await prisma.courseEnrollment.count({
      where: { id: booking.body.enrollment.id, horseId: horse.id },
    })) +
      (await prisma.eventRegistration.count({ where: { eventId: event.id, horseId: horse.id } }))
  ).toBe(1);
});
it('interdit une attribution dont la durée ferait dépasser le maximum et accepte la borne exacte', async () => {
  await enroll().expect(201);
  await prisma.horse.update({ where: { id: horse.id }, data: { weeklyLoadHours: 11.5 } });
  const work = await createHorseWorkFixture(horse.id, secondRider.id, course.startAt, 11.5);
  expect((await assign()).body.assignments).toHaveLength(0);
  await prisma.horse.update({ where: { id: horse.id }, data: { weeklyLoadHours: 11 } });
  await prisma.event.update({
    where: { id: work.id },
    data: { endAt: new Date(work.startAt.getTime() + 11 * 3600000) },
  });
  const result = await assign().expect(200);
  expect(result.body.assignments).toHaveLength(1);
  const booking = await prisma.courseEnrollment.findFirstOrThrow();
  await request(app)
    .patch(`/api/v1/courses/${course.id}/enrollments/${booking.id}/horse`)
    .set(authHeader(adminToken))
    .send({ horseId: horse.id })
    .expect(200);
  expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(12);
});

it('signale un conflit de monture déjà présent dans les données sans le masquer dans l’audit', async () => {
  const booking = await enroll().expect(201);
  await prisma.courseEnrollment.update({
    where: { id: booking.body.enrollment.id },
    data: { horseId: horse.id },
  });
  await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: secondRider.id, status: 'confirmed', horseId: horse.id },
  });
  const audit = await request(app)
    .post('/api/v1/admin/compatibility-audit')
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  expect(audit.body.report.find((row) => row.courseId === course.id).conflicts).toEqual([
    expect.objectContaining({
      enrollmentId: booking.body.enrollment.id,
      reason: 'Cheval déjà attribué à un autre cavalier sur ce créneau',
    }),
  ]);
  expect(
    (await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: booking.body.enrollment.id } }))
      .horseId
  ).toBe(horse.id);
});

const workPeriods = [
  { start: '09:00', end: '10:00' },
  { start: '11:00', end: '12:00' },
];
async function dailyStage(dailyWorkPeriods = workPeriods) {
  const year = new Date().getUTCFullYear() + 2;
  event = await prisma.event.update({
    where: { id: event.id },
    data: {
      startAt: new Date(`${year}-04-12T07:00:00Z`),
      endAt: new Date(`${year}-04-14T10:00:00Z`),
      dailyWorkPeriods,
      priceCents: 0,
    },
  });
  return event;
}
it('refuse la création d’un séjour sans horaires et conserve les plages quotidiennes valides', async () => {
  const dates = await dailyStage();
  const input = {
    title: 'Stage quotidien',
    instructorId: course.instructorId,
    spaceId: course.spaceId,
    type: 'stage',
    startAt: dates.startAt,
    endAt: dates.endAt,
    capacity: 8,
    priceCents: 0,
  };
  await request(app).post('/api/v1/events').set(authHeader(adminToken)).send(input).expect(400);
  const created = await request(app)
    .post('/api/v1/events')
    .set(authHeader(adminToken))
    .send({ ...input, dailyWorkPeriods: workPeriods })
    .expect(201);
  expect(created.body.event.dailyWorkPeriods).toEqual(workPeriods);
  expect(
    (await prisma.event.findUniqueOrThrow({ where: { id: created.body.event.id } }))
      .dailyWorkPeriods
  ).toEqual(workPeriods);
});
it('débite seulement les six heures de travail, sans double attribution ni double restitution', async () => {
  await dailyStage();
  const result = await register().expect(201);
  expect(result.body.registration.horse.id).toBe(horse.id);
  expect((await getHorse(horse.id, event.startAt)).weeklyLoadHours).toBe(6);
  await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  await request(app)
    .patch(`/api/v1/events/${event.id}/registrations/${result.body.registration.id}/horse`)
    .set(authHeader(adminToken))
    .send({ horseId: horse.id })
    .expect(200);
  expect((await getHorse(horse.id, event.startAt)).weeklyLoadHours).toBe(6);
  for (let index = 0; index < 2; index++)
    await request(app)
      .post(`/api/v1/events/${event.id}/registrations/${result.body.registration.id}/cancel`)
      .set(authHeader(clientToken))
      .expect(200);
  expect((await getHorse(horse.id, event.startAt)).weeklyLoadHours).toBe(0);
});
it('refuse la reprise des horaires attribués, puis la permet après annulation sans inscription fantôme', async () => {
  await dailyStage();
  const registration = (await register().expect(201)).body.registration;
  const change = {
    dailyWorkPeriods: [{ start: '09:00', end: '11:00' }],
    instructorId: course.instructorId,
    spaceId: course.spaceId,
  };
  await request(app)
    .patch(`/api/v1/events/${event.id}`)
    .set(authHeader(adminToken))
    .send(change)
    .expect(409);
  expect(
    (await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).dailyWorkPeriods
  ).toEqual(workPeriods);
  await request(app)
    .post(`/api/v1/events/${event.id}/registrations/${registration.id}/cancel`)
    .set(authHeader(clientToken))
    .expect(200);
  await request(app)
    .patch(`/api/v1/events/${event.id}`)
    .set(authHeader(adminToken))
    .send(change)
    .expect(200);
});
it('ne devine pas la charge d’un séjour historique et permet de renseigner ses heures avant attribution', async () => {
  await dailyStage([]);
  await register().expect(409);
  const registration = await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, status: 'confirmed' },
  });
  expect(registration.horseId).toBeNull();
  await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(409);
  await request(app)
    .patch(`/api/v1/events/${event.id}`)
    .set(authHeader(adminToken))
    .send({ title: 'Historique à compléter' })
    .expect(200);
  await request(app)
    .patch(`/api/v1/events/${event.id}`)
    .set(authHeader(adminToken))
    .send({
      dailyWorkPeriods: workPeriods,
      instructorId: course.instructorId,
      spaceId: course.spaceId,
    })
    .expect(200);
  const assigned = await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  expect(assigned.body.assignments).toHaveLength(1);
  expect(assigned.body.durationHours).toBe(6);
});
it.each([
  ['pause', '08:00:00', '09:00:00', true],
  ['travail', '09:00:00', '10:00:00', false],
  ['nuit', '20:00:00', '21:00:00', true],
])('respecte la disponibilité du cheval pendant %s', async (_name, start, end, available) => {
  const stage = await dailyStage();
  await register(secondRider.id).expect(201);
  const day = stage.startAt.toISOString().slice(0, 10);
  await prisma.course.update({
    where: { id: course.id },
    data: { startAt: new Date(`${day}T${start}Z`), endAt: new Date(`${day}T${end}Z`) },
  });
  await prisma.courseEnrollment.create({ data: { courseId: course.id, riderId: rider.id } });
  const result = await assign().expect(200);
  expect(result.body.assignments).toHaveLength(available ? 1 : 0);
});

it.each([
  ['pause', '08:00:00', '09:00:00', true],
  ['travail', '09:00:00', '10:00:00', false],
])(
  'respecte un cours déjà attribué pendant %s avant le stage',
  async (_name, start, end, available) => {
    const stage = await dailyStage();
    const day = stage.startAt.toISOString().slice(0, 10);
    await prisma.course.update({
      where: { id: course.id },
      data: { startAt: new Date(`${day}T${start}Z`), endAt: new Date(`${day}T${end}Z`) },
    });
    await prisma.courseEnrollment.create({ data: { courseId: course.id, riderId: rider.id } });
    await assign().expect(200);
    const registration = (await register(secondRider.id).expect(201)).body.registration;
    expect(registration.horse?.id ?? null).toBe(available ? horse.id : null);
  }
);
it('exclut une ancienne attribution annulée du calcul daté sans inventer des horaires', async () => {
  const stage = await dailyStage([]);
  const duration = (stage.endAt - stage.startAt) / 3600000;
  const registration = await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, horseId: horse.id, status: 'confirmed' },
  });
  await prisma.horse.update({ where: { id: horse.id }, data: { weeklyLoadHours: duration } });
  await request(app)
    .post(`/api/v1/events/${event.id}/registrations/${registration.id}/cancel`)
    .set(authHeader(clientToken))
    .expect(200);
  expect((await getHorse(horse.id, event.startAt)).weeklyLoadHours).toBe(0);
  expect(
    (await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).dailyWorkPeriods
  ).toEqual([]);
});

it('ignore le compteur historique pour attribuer une séance et présente la charge de la semaine datée', async () => {
  await prisma.horse.update({ where: { id: horse.id }, data: { weeklyLoadHours: 9999 } });
  await enroll().expect(201);
  expect((await assign().expect(200)).body.assignments).toHaveLength(1);
  expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(1);
  expect((await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } })).weeklyLoadHours).toBe(
    9999
  );
});
it('ne reporte pas les heures d’une autre semaine et retire la charge après absence', async () => {
  const earlier = new Date(course.startAt.getTime() - 7 * 86400000);
  await createHorseWorkFixture(horse.id, secondRider.id, earlier, 12);
  expect((await getHorse(horse.id, earlier)).weeklyLoadHours).toBe(12);
  expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(0);
  const booking = await enroll().expect(201);
  expect((await assign().expect(200)).body.assignments).toHaveLength(1);
  await request(app)
    .patch(`/api/v1/courses/${course.id}/enrollments/${booking.body.enrollment.id}/attendance`)
    .set(authHeader(clientToken))
    .send({ attendance: 'excused' })
    .expect(200);
  expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(0);
  expect((await getHorse(horse.id, earlier)).weeklyLoadHours).toBe(12);
});
it.each([
  [0, true],
  [7, false],
])(
  'vérifie séparément les semaines d’un stage de quinze heures avec %s heures déjà planifiées',
  async (backgroundHours, available) => {
    const week = horseWeek(new Date(`${new Date().getUTCFullYear() + 2}-04-12T12:00:00Z`));
    const startAt = new Date(week.startAt.getTime() + (4 * 24 + 9) * 3600000);
    const endAt = new Date(week.startAt.getTime() + (8 * 24 + 12) * 3600000);
    event = await prisma.event.update({
      where: { id: event.id },
      data: {
        startAt,
        endAt,
        priceCents: 0,
        dailyWorkPeriods: [{ start: '09:00', end: '12:00' }],
      },
    });
    const secondWeek = new Date(week.startAt.getTime() + 8 * 86400000);
    if (backgroundHours)
      await createHorseWorkFixture(horse.id, secondRider.id, secondWeek, backgroundHours);
    const registration = (await register().expect(201)).body.registration;
    expect(registration.horse?.id ?? null).toBe(available ? horse.id : null);
    expect((await getHorse(horse.id, startAt)).weeklyLoadHours).toBe(available ? 9 : 0);
    expect((await getHorse(horse.id, secondWeek)).weeklyLoadHours).toBe(
      available ? 6 : backgroundHours
    );
  }
);
it('sérialise deux affectations disjointes qui dépasseraient ensemble le plafond de la semaine', async () => {
  const startAt = new Date(course.startAt);
  startAt.setUTCHours(10, 0, 0, 0);
  course = await prisma.course.update({
    where: { id: course.id },
    data: { startAt, endAt: new Date(startAt.getTime() + 3600000) },
  });
  await prisma.horse.update({ where: { id: horse.id }, data: { maxWeeklyLoadHours: 1 } });
  await enroll().expect(201);
  event = await prisma.event.update({
    where: { id: event.id },
    data: {
      startAt: course.endAt,
      endAt: new Date(course.endAt.getTime() + 3600000),
      priceCents: 0,
    },
  });
  await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: secondRider.id, status: 'confirmed' },
  });
  const results = await Promise.all([
    assign(),
    request(app)
      .post(`/api/v1/events/${event.id}/assign-horses`)
      .set(authHeader(adminToken))
      .send({}),
  ]);
  expect(results.map((row) => row.status)).toEqual([200, 200]);
  expect(results.reduce((sum, row) => sum + row.body.assignments.length, 0)).toBe(1);
  expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(1);
});
