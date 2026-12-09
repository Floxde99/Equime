import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import {
  processHorseReassignment,
  processPendingHorseReassignments,
  purgeCompletedHorseReassignments,
} from '../services/horseReassignment.js';

import {
  accessTokenFor,
  authHeader,
  createBookingContract,
  createUser,
  familyIdOf,
  nextSchoolCourseStart,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
  createEventFixture,
} from './coreHelpers.js';

const app = createApp();
let admin, coach, client, adminToken, clientToken, rider, course, original, enrollment;
async function reset() {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
}
beforeEach(async () => {
  await reset();
  admin = await createUser({ email: 'admin-reassignment@test.fr', role: 'admin' });
  coach = await createUser({ email: 'coach-reassignment@test.fr', role: 'instructor' });
  client = await createUser({ email: 'family-reassignment@test.fr', role: 'client' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  rider = await prisma.rider.create({
    data: {
      familyId: await familyIdOf(client.id),
      firstName: 'Cavalier',
      lastName: 'Fictif',
      birthdate: new Date('2012-01-01'),
      level: 'galop_2',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  const space = await prisma.space.create({
    data: { name: 'Manège réattribution', type: 'indoor', capacity: 8 },
  });
  const startAt = nextSchoolCourseStart();
  startAt.setUTCHours(10, 0, 0, 0);
  course = await prisma.course.create({
    data: {
      title: 'Cours fictif à remplacer',
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      capacity: 8,
      status: 'scheduled',
      instructorId: coach.id,
      spaceId: space.id,
    },
  });
  await createBookingContract(rider.id, course.startAt);
  original = await prisma.horse.create({ data: { name: 'Original', status: 'fit' } });
  enrollment = (
    await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(201)
  ).body.enrollment;
  await request(app)
    .post(`/api/v1/courses/${course.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(200);
});
afterAll(async () => {
  await reset();
  await prisma.$disconnect();
  redis.disconnect();
});
const setStatus = (status) =>
  request(app).patch(`/api/v1/horses/${original.id}`).set(authHeader(adminToken)).send({ status });
const task = () =>
  prisma.horseReassignmentTask.findUniqueOrThrow({
    where: { kind_parentId: { kind: 'course', parentId: course.id } },
  });
const storedEnrollment = () =>
  prisma.courseEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
const notices = () =>
  prisma.notification.findMany({ where: { type: 'horse_assignment_attention' } });

it.each(['rest', 'unavailable', 'injured'])(
  'remplace automatiquement un cheval %s, sans toucher à la réservation ni au débit',
  async (status) => {
    const replacement = await prisma.horse.create({ data: { name: 'Remplaçant', status: 'fit' } });
    const updated = await setStatus(status).expect(200);
    expect(updated.body.horse.reassignment.futureCount).toBe(1);
    expect((await storedEnrollment()).horseId).toBeNull();
    const job = await task();
    await processHorseReassignment(job.id);
    expect(await storedEnrollment()).toMatchObject({
      horseId: replacement.id,
      releasedAt: null,
      quotaDebited: true,
    });
    expect(
      (await prisma.riderContract.findFirstOrThrow({ where: { riderId: rider.id } }))
        .remainingSessions
    ).toBe(9);
    expect((await task()).outcome).toBe('assigned');
    expect(await notices()).toHaveLength(0);
    expect(await processHorseReassignment(job.id)).toBe(false);
  }
);

it('prévient seulement le moniteur responsable quand le niveau du seul remplaçant ne convient pas', async () => {
  await prisma.horse.create({
    data: { name: 'Trop exigeant', status: 'fit', minLevel: 'galop_7' },
  });
  await setStatus('rest').expect(200);
  const job = await task();
  const results = await Promise.all([
    processHorseReassignment(job.id),
    processHorseReassignment(job.id),
  ]);
  expect(results.sort()).toEqual([false, true]);
  expect((await storedEnrollment()).horseId).toBeNull();
  expect(await notices()).toEqual([
    expect.objectContaining({ userId: coach.id, linkUrl: '/moniteur/planning' }),
  ]);
  await setStatus('rest').expect(200);
  expect((await task()).completedAt).not.toBeNull();
  expect(await notices()).toHaveLength(1);
});

it('préserve les affectations déjà commencées et avertit pour une intervention, sans réécrire l’historique', async () => {
  await prisma.course.update({
    where: { id: course.id },
    data: {
      startAt: new Date(Date.now() - 1800000),
      endAt: new Date(Date.now() + 1800000),
      status: 'ongoing',
    },
  });
  await prisma.horse.create({ data: { name: 'Disponible', status: 'fit' } });
  await setStatus('injured').expect(200);
  expect((await task()).reassign).toBe(false);
  await processHorseReassignment((await task()).id);
  expect((await storedEnrollment()).horseId).toBe(original.id);
  expect(await notices()).toEqual([
    expect.objectContaining({ userId: coach.id, title: expect.stringContaining('commencée') }),
  ]);
});

it('ne réécrit pas une séance terminée', async () => {
  await prisma.course.update({
    where: { id: course.id },
    data: {
      startAt: new Date(Date.now() - 7200000),
      endAt: new Date(Date.now() - 3600000),
      status: 'completed',
    },
  });
  const result = await setStatus('rest').expect(200);
  expect(result.body.horse.reassignment.queuedCount).toBe(0);
  expect((await storedEnrollment()).horseId).toBe(original.id);
  expect(await prisma.horseReassignmentTask.count()).toBe(0);
});

it('annule aussi le changement de statut si la création de sa reprise échoue en SQL', async () => {
  await prisma.horseReassignmentTask.create({
    data: { kind: 'course', parentId: course.id, sourceHorseId: original.id, revision: 2147483647 },
  });
  await setStatus('rest').expect(500);
  expect((await prisma.horse.findUniqueOrThrow({ where: { id: original.id } })).status).toBe('fit');
  expect((await storedEnrollment()).horseId).toBe(original.id);
  expect((await task()).revision).toBe(2147483647);
});

it('annule attribution partielle et alerte ensemble après faute, puis reprend sans doublon', async () => {
  const other = await prisma.rider.create({
    data: {
      familyId: rider.familyId,
      firstName: 'Autre',
      lastName: 'Fictif',
      birthdate: new Date('2012-01-01'),
      level: 'galop_2',
    },
  });
  await prisma.courseEnrollment.create({ data: { courseId: course.id, riderId: other.id } });
  const replacement = await prisma.horse.create({
    data: { name: 'Un seul remplaçant', status: 'fit' },
  });
  await setStatus('rest').expect(200);
  const job = await task();
  const faulty = prisma.$extends({
    query: {
      notification: {
        create: async () => {
          throw new Error('Sortie journal indisponible, test isolé');
        },
      },
    },
  });
  await expect(processHorseReassignment(job.id, faulty)).rejects.toThrow(/Sortie journal/);
  expect(
    await prisma.courseEnrollment.count({ where: { courseId: course.id, horseId: replacement.id } })
  ).toBe(0);
  expect(await notices()).toHaveLength(0);
  expect(await task()).toMatchObject({
    completedAt: null,
    attempts: 1,
    lastErrorCode: 'REASSIGNMENT_FAILED',
  });
  await prisma.horseReassignmentTask.update({
    where: { id: job.id },
    data: { nextAttemptAt: new Date(0) },
  });
  await processPendingHorseReassignments();
  expect(
    await prisma.courseEnrollment.count({ where: { courseId: course.id, horseId: replacement.id } })
  ).toBe(1);
  expect((await task()).outcome).toBe('needs_action');
  expect(await notices()).toHaveLength(1);
});

it('ignore une tâche devenue sans parent et une séance annulée entre les deux transactions', async () => {
  await setStatus('rest').expect(200);
  await prisma.course.update({ where: { id: course.id }, data: { status: 'cancelled' } });
  await processHorseReassignment((await task()).id);
  expect((await task()).outcome).toBe('inactive');
  expect(await notices()).toHaveLength(0);
  const orphan = await prisma.horseReassignmentTask.create({
    data: { kind: 'event', parentId: 'parent-supprime', sourceHorseId: original.id },
  });
  await processHorseReassignment(orphan.id);
  expect(
    (await prisma.horseReassignmentTask.findUniqueOrThrow({ where: { id: orphan.id } })).completedAt
  ).not.toBeNull();
});

it('conserve aussi une inscription de stage et sa facture pendant le remplacement', async () => {
  const other = await prisma.rider.create({
    data: {
      familyId: rider.familyId,
      firstName: 'Stage',
      lastName: 'Fictif',
      birthdate: new Date('2012-01-01'),
      level: 'galop_2',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  const event = await createEventFixture({
    data: {
      title: 'Stage fictif',
      type: 'stage',
      startAt: course.endAt,
      endAt: new Date(course.endAt.getTime() + 3600000),
      capacity: 4,
      priceCents: 4500,
    },
  });
  const registration = (
    await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: other.id })
      .expect(201)
  ).body.registration;
  expect(registration.horse.id).toBe(original.id);
  const item = await prisma.invoiceItem.findUniqueOrThrow({
    where: { eventRegistrationId: registration.id },
    include: { invoice: true },
  });
  const replacement = await prisma.horse.create({
    data: { name: 'Remplaçant polyvalent', status: 'fit' },
  });
  await setStatus('rest').expect(200);
  await processPendingHorseReassignments();
  expect(
    (await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })).horseId
  ).toBe(replacement.id);
  expect(await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } })).toEqual(
    item.invoice
  );
  expect(await prisma.invoice.count()).toBe(1);
});

it('ne crée pas d’alerte chez un moniteur effacé et respecte le choix in-app du destinataire actif', async () => {
  await prisma.user.update({ where: { id: coach.id }, data: { anonymizedAt: new Date() } });
  await prisma.notificationPreference.create({
    data: { userId: admin.id, type: 'horse_assignment_attention', inAppEnabled: false },
  });
  await setStatus('rest').expect(200);
  await processHorseReassignment((await task()).id);
  expect(await notices()).toHaveLength(0);
  expect((await task()).outcome).toBe('needs_action');
});

it('ne réattribue pas une séance qui a commencé pendant l’attente de la file', async () => {
  await prisma.horse.create({ data: { name: 'Remplaçant tardif', status: 'fit' } });
  await setStatus('rest').expect(200);
  await prisma.course.update({
    where: { id: course.id },
    data: { startAt: new Date(Date.now() - 60000), endAt: new Date(Date.now() + 3600000) },
  });
  await processHorseReassignment((await task()).id);
  expect((await storedEnrollment()).horseId).toBeNull();
  expect((await notices())[0].title).toContain('commencée');
});

it('purge seulement les tâches terminées depuis trente jours sans perdre une reprise ancienne', async () => {
  const old = new Date(Date.now() - 31 * 86400000);
  await prisma.horseReassignmentTask.createMany({
    data: [
      {
        id: 'ancienne-terminee',
        kind: 'event',
        parentId: 'ancien-parent',
        sourceHorseId: original.id,
        completedAt: old,
      },
      {
        id: 'ancienne-en-attente',
        kind: 'event',
        parentId: 'autre-parent',
        sourceHorseId: original.id,
        queuedAt: old,
      },
    ],
  });
  expect((await purgeCompletedHorseReassignments()).count).toBe(1);
  expect(
    await prisma.horseReassignmentTask.findUnique({ where: { id: 'ancienne-en-attente' } })
  ).not.toBeNull();
});

it('signale les horaires manquants d’un ancien stage sans inventer de travail ni boucler en erreur', async () => {
  const event = await prisma.event.create({
    data: {
      title: 'Ancien séjour fictif',
      type: 'stage',
      startAt: course.endAt,
      endAt: new Date(course.endAt.getTime() + 48 * 3600000),
      capacity: 4,
    },
  });
  await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, horseId: original.id, status: 'confirmed' },
  });
  await setStatus('rest').expect(200);
  await processPendingHorseReassignments();
  const job = await prisma.horseReassignmentTask.findUniqueOrThrow({
    where: { kind_parentId: { kind: 'event', parentId: event.id } },
  });
  expect(job).toMatchObject({ outcome: 'needs_action', attempts: 1, lastErrorCode: null });
  expect(
    await prisma.notification.findFirst({
      where: { userId: admin.id, type: 'horse_assignment_attention' },
    })
  ).toMatchObject({ body: expect.stringContaining('horaires de travail quotidiens') });
});
