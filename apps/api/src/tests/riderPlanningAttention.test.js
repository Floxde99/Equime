import { RIDER_LEVEL_VALUES } from '@equime/shared';
import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { anonymizeAccount } from '../services/authService.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  createBookingContract,
  nextSchoolCourseStart,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();
let adminToken, clientToken, client, rider, course, event, enrollment, registration, horse, invoice;
beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  const admin = await createUser({ role: 'admin', email: 'level-attention-admin@test.fr' });
  client = await createUser({ email: 'level-attention-family@test.fr' });
  const coach = await createUser({ role: 'instructor', email: 'level-attention-coach@test.fr' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  const space = await prisma.space.create({
    data: { name: 'Lieu niveaux', type: 'indoor', capacity: 8 },
  });
  const startAt = nextSchoolCourseStart();
  startAt.setUTCHours(10, 0, 0, 0);
  course = await prisma.course.create({
    data: {
      title: 'Cours niveaux',
      instructorId: coach.id,
      spaceId: space.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      minLevel: 'galop_2',
      maxLevel: 'galop_3',
      status: 'scheduled',
      capacity: 6,
    },
  });
  rider = await prisma.rider.create({
    data: {
      familyId: await familyIdOf(client.id),
      firstName: 'Prénom privé',
      lastName: 'Nom privé',
      birthdate: new Date('2012-01-01'),
      level: 'galop_3',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  await createBookingContract(rider.id, startAt);
  horse = await prisma.horse.create({
    data: { name: 'Monture niveau confirmé', minLevel: 'galop_2', maxLevel: 'galop_3' },
  });
  const booked = await request(app)
    .post(`/api/v1/courses/${course.id}/enrollments`)
    .set(authHeader(clientToken))
    .send({ riderId: rider.id })
    .expect(201);
  await prisma.courseEnrollment.update({
    where: { id: booked.body.enrollment.id },
    data: { horseId: horse.id },
  });
  enrollment = await prisma.courseEnrollment.findUniqueOrThrow({
    where: { id: booked.body.enrollment.id },
  });
  event = await prisma.event.create({
    data: {
      title: 'Stage niveaux',
      type: 'stage',
      instructorId: coach.id,
      spaceId: space.id,
      startAt: new Date(startAt.getTime() + 2 * 3600000),
      endAt: new Date(startAt.getTime() + 3 * 3600000),
      capacity: 6,
      priceCents: 4900,
    },
  });
  const registered = await request(app)
    .post(`/api/v1/events/${event.id}/registrations`)
    .set(authHeader(clientToken))
    .send({ riderId: rider.id })
    .expect(201);
  await prisma.eventRegistration.update({
    where: { id: registered.body.registration.id },
    data: { horseId: horse.id },
  });
  registration = await prisma.eventRegistration.findUniqueOrThrow({
    where: { id: registered.body.registration.id },
  });
  const item = await prisma.invoiceItem.findUniqueOrThrow({
    where: { eventRegistrationId: registration.id },
  });
  invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } });
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});
const listing = (query = '?kind=rider') =>
  request(app).get(`/api/v1/admin/planning-attention${query}`).set(authHeader(adminToken));
const changeLevel = (level, token = clientToken) =>
  request(app).patch(`/api/v1/riders/${rider.id}`).set(authHeader(token)).send({ level });
async function contract() {
  return prisma.riderContract.findFirstOrThrow({ where: { riderId: rider.id } });
}

it('confirme que l’ordre réel de l’enum SQL est celui du référentiel partagé', async () => {
  const rows =
    await prisma.$queryRaw`SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'RiderLevel' ORDER BY e.enumsortorder`;
  expect(rows.map((row) => row.enumlabel)).toEqual(RIDER_LEVEL_VALUES);
});

it('enregistre un niveau corrigé et signale cours et monture sans annulation ni restitution', async () => {
  expect((await listing().expect(200)).body.total).toBe(0);
  await changeLevel('galop_1').expect(200);
  const result = (await listing().expect(200)).body;
  expect(result.total).toBe(2);
  expect(result.totals.rider).toBe(2);
  expect((await listing('?kind=course').expect(200)).body.totals.rider).toBe(2);
  const c = result.items.find((item) => item.source === 'course');
  expect(c).toMatchObject({
    id: enrollment.id,
    riderId: rider.id,
    parentId: course.id,
    level: 'galop_1',
    courseMismatch: true,
    horseMismatch: true,
    horseMinLevel: 'galop_2',
    started: false,
  });
  expect(result.items.find((item) => item.source === 'event')).toMatchObject({
    id: registration.id,
    parentId: event.id,
    courseMismatch: false,
    horseMismatch: true,
  });
  const assignment = await request(app)
    .post(`/api/v1/courses/${course.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  expect(assignment.body.conflicts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        enrollmentId: enrollment.id,
        reason: 'Cavalier sous le niveau minimum du cheval',
      }),
      expect.objectContaining({
        enrollmentId: enrollment.id,
        reason: 'Niveau du cavalier hors de la plage du cours',
      }),
    ])
  );
  const stageAssignment = await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  expect(stageAssignment.body.conflicts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        enrollmentId: registration.id,
        reason: 'Cavalier sous le niveau minimum du cheval',
      }),
    ])
  );
  for (const field of [
    'familyId',
    'email',
    'birthdate',
    'medicalCertificateStatus',
    'invoice',
    'quotaDebited',
    'riderContractId',
  ])
    expect(c).not.toHaveProperty(field);
  expect((await contract()).remainingSessions).toBe(9);
  expect(await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).toEqual(
    enrollment
  );
  expect(
    await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })
  ).toEqual(registration);
  expect(await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).toEqual(invoice);
});

it('signale aussi un niveau supérieur à celui du cours sans pénaliser une monture plus facile', async () => {
  await changeLevel('galop_4').expect(200);
  const result = (await listing().expect(200)).body;
  expect(result.total).toBe(1);
  expect(result.items[0]).toMatchObject({
    source: 'course',
    courseMismatch: true,
    horseMismatch: false,
  });
});

it('ne signale pas un changement restant compatible et ne modifie pas le droit consommé', async () => {
  await changeLevel('galop_2').expect(200);
  expect((await listing().expect(200)).body.total).toBe(0);
  expect((await contract()).remainingSessions).toBe(9);
});

it('retire naturellement le signalement après une correction de niveau sans toucher aux réservations', async () => {
  await changeLevel('initiation').expect(200);
  expect((await listing().expect(200)).body.total).toBe(2);
  await changeLevel('galop_3').expect(200);
  expect((await listing().expect(200)).body.total).toBe(0);
  expect((await contract()).remainingSessions).toBe(9);
  expect(await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).toEqual(
    enrollment
  );
});

it.each(['draft', 'cancelled', 'completed'])('ignore un cours %s', async (status) => {
  await changeLevel('initiation').expect(200);
  await prisma.course.update({ where: { id: course.id }, data: { status } });
  const result = (await listing().expect(200)).body;
  expect(result.total).toBe(1);
  expect(result.items[0].source).toBe('event');
});

it('ignore les inscriptions libérées ou annulées', async () => {
  await changeLevel('initiation').expect(200);
  await request(app)
    .patch(`/api/v1/courses/${course.id}/enrollments/${enrollment.id}/attendance`)
    .set(authHeader(clientToken))
    .send({ attendance: 'excused' })
    .expect(200);
  await request(app)
    .post(`/api/v1/events/${event.id}/registrations/${registration.id}/cancel`)
    .set(authHeader(clientToken))
    .send({})
    .expect(200);
  expect((await listing().expect(200)).body.total).toBe(0);
  expect((await contract()).remainingSessions).toBe(10);
});

it('ignore les séances terminées par leur date et conserve le signalement d’une séance commencée', async () => {
  await changeLevel('initiation').expect(200);
  await prisma.course.update({
    where: { id: course.id },
    data: { startAt: new Date(Date.now() - 7200000), endAt: new Date(Date.now() - 3600000) },
  });
  await prisma.event.update({
    where: { id: event.id },
    data: { startAt: new Date(Date.now() - 60000), endAt: new Date(Date.now() + 3600000) },
  });
  const result = (await listing().expect(200)).body;
  expect(result.total).toBe(1);
  expect(result.items[0]).toMatchObject({ source: 'event', started: true });
});

it('ne crée pas de restriction de niveau pour un stage sans monture attribuée', async () => {
  await changeLevel('initiation').expect(200);
  await prisma.course.update({
    where: { id: course.id },
    data: { minLevel: 'initiation', maxLevel: 'galop_7' },
  });
  await prisma.courseEnrollment.update({ where: { id: enrollment.id }, data: { horseId: null } });
  await prisma.eventRegistration.update({
    where: { id: registration.id },
    data: { horseId: null },
  });
  expect((await listing().expect(200)).body.total).toBe(0);
});

it('compte une seule monture manquante même si plusieurs motifs concernent l’inscription', async () => {
  await changeLevel('initiation').expect(200);
  await prisma.courseEnrollment.update({ where: { id: enrollment.id }, data: { horseId: null } });
  const audit = await request(app)
    .post('/api/v1/admin/compatibility-audit')
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
  const report = audit.body.report.find((item) => item.courseId === course.id);
  expect(report.assignments).toHaveLength(0);
  expect(report.conflicts.length).toBeGreaterThanOrEqual(2);
  expect(report.missingHorseCount).toBe(1);
  expect(
    await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } })
  ).toMatchObject({ horseId: null, quotaDebited: true, releasedAt: null });
});

it('pagine les participations sans doublonner une participation présentant deux motifs', async () => {
  await changeLevel('initiation').expect(200);
  for (let i = 1; i <= 21; i++) {
    const c = await prisma.course.create({
      data: {
        title: `Cours niveau ${i}`,
        instructorId: course.instructorId,
        spaceId: course.spaceId,
        startAt: new Date(course.startAt.getTime() + i * 86400000),
        endAt: new Date(course.endAt.getTime() + i * 86400000),
        capacity: 6,
        status: 'scheduled',
        minLevel: 'galop_2',
        maxLevel: 'galop_3',
      },
    });
    await prisma.courseEnrollment.create({
      data: { courseId: c.id, riderId: rider.id, horseId: horse.id },
    });
  }
  const first = (await listing().expect(200)).body;
  const second = (await listing('?kind=rider&page=1').expect(200)).body;
  expect(first.total).toBe(23);
  expect(first.items).toHaveLength(20);
  expect(second.items).toHaveLength(3);
  expect(
    new Set([...first.items, ...second.items].map((item) => `${item.source}:${item.id}`)).size
  ).toBe(23);
});

it('interdit la modification et la consultation des alertes par une autre famille', async () => {
  const other = await createUser({ email: 'level-attention-other@test.fr' });
  const token = await accessTokenFor(other);
  await changeLevel('initiation', token).expect(404);
  await request(app)
    .get('/api/v1/admin/planning-attention?kind=rider')
    .set(authHeader(token))
    .expect(403);
  expect((await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } })).level).toBe('galop_3');
});

it('ne restaure pas une identité effacée dans le signalement calculé', async () => {
  await anonymizeAccount(client.id);
  const result = (await listing().expect(200)).body;
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain(rider.firstName);
  expect(serialized).not.toContain(rider.lastName);
  expect(serialized).not.toContain(client.email);
  const current = await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } });
  for (const item of result.items)
    expect(item).toMatchObject({ firstName: current.firstName, lastName: current.lastName });
});
