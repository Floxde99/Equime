import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import {
  processHorseReassignment,
  queueHorseReassignments,
} from '../services/horseReassignment.js';
import { lockHorseAssignments } from '../services/scheduleAvailability.js';

import {
  accessTokenFor,
  authHeader,
  createBookingSeason,
  createUser,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();
let admin, client, coaches, spaces, token, body;
beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  admin = await createUser({ role: 'admin', email: 'event-resources-admin@test.fr' });
  client = await createUser({ email: 'event-resources-client@test.fr' });
  coaches = [];
  spaces = [];
  for (let index = 0; index < 2; index++) {
    coaches.push(
      await createUser({ role: 'instructor', email: `event-resources-coach-${index}@test.fr` })
    );
    spaces.push(
      await prisma.space.create({
        data: { name: `Espace stage ${index}`, type: 'indoor', capacity: 8 },
      })
    );
  }
  token = await accessTokenFor(admin);
  body = {
    title: 'Stage encadré',
    type: 'stage',
    instructorId: coaches[0].id,
    spaceId: spaces[0].id,
    startAt: '2027-01-12T09:00:00Z',
    endAt: '2027-01-12T10:00:00Z',
    capacity: 6,
    priceCents: 0,
  };
  await createBookingSeason(new Date(body.startAt));
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});
const stage = (input = {}) =>
  request(app)
    .post('/api/v1/events')
    .set(authHeader(token))
    .send({ ...body, ...input });
const course = (input = {}) =>
  request(app)
    .post('/api/v1/courses')
    .set(authHeader(token))
    .send({ ...body, status: 'scheduled', ...input });
const patch = (id, input) =>
  request(app).patch(`/api/v1/events/${id}`).set(authHeader(token)).send(input);

it('renseigne le responsable et l’espace sans exposer les inscrits ou identifiants privés sur la vitrine', async () => {
  const created = await stage().expect(201);
  expect(created.body.event.instructor.id).toBe(coaches[0].id);
  expect(created.body.event.space.name).toBe(spaces[0].name);
  const publicEvents = await request(app).get('/api/v1/events').expect(200);
  const visible = publicEvents.body.events.find((event) => event.id === created.body.event.id);
  for (const field of ['registrations', 'instructorId', 'spaceId', 'instructor'])
    expect(visible).not.toHaveProperty(field);
});
it('exige les deux ressources d’un nouveau stage côté serveur et réserve le CRUD à l’administration', async () => {
  for (const field of ['instructorId', 'spaceId']) await stage({ [field]: null }).expect(400);
  await request(app)
    .post('/api/v1/events')
    .set(authHeader(await accessTokenFor(client)))
    .send(body)
    .expect(403);
  await stage({
    type: 'competition_external',
    instructorId: null,
    spaceId: null,
    location: 'Lieu extérieur fictif',
  }).expect(201);
});
it('refuse un client, un moniteur suspendu ou effacé, un box et une capacité trop grande', async () => {
  await stage({ instructorId: client.id }).expect(400);
  await prisma.user.update({ where: { id: coaches[0].id }, data: { banned: true } });
  await stage().expect(400);
  await prisma.user.update({
    where: { id: coaches[0].id },
    data: { banned: false, anonymizedAt: new Date() },
  });
  await stage().expect(400);
  await prisma.user.update({ where: { id: coaches[0].id }, data: { anonymizedAt: null } });
  await stage({ capacity: 9 }).expect(409);
  await prisma.space.update({ where: { id: spaces[0].id }, data: { type: 'stall' } });
  await stage().expect(400);
  expect(await prisma.event.count()).toBe(0);
});
it.each(['instructor', 'space'])(
  'sérialise une création de stage avec un cours concurrent : %s',
  async (resource) => {
    const other =
      resource === 'instructor' ? { spaceId: spaces[1].id } : { instructorId: coaches[1].id };
    const responses = await Promise.all([stage(), course(other)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await prisma.event.count()) + (await prisma.course.count())).toBe(1);
  }
);
it.each(['instructor', 'space'])(
  'refuse un stage concurrent d’un autre stage : %s',
  async (resource) => {
    const other =
      resource === 'instructor' ? { spaceId: spaces[1].id } : { instructorId: coaches[1].id };
    const responses = await Promise.all([stage(), stage(other)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await prisma.event.count()).toBe(1);
  }
);
it('contrôle les deux sens cours/stage et libère les bornes contiguës', async () => {
  const first = await stage().expect(201);
  await course().expect(409);
  await course({ startAt: body.endAt, endAt: '2027-01-12T11:00:00Z' }).expect(201);
  await request(app)
    .delete(`/api/v1/events/${first.body.event.id}`)
    .set(authHeader(token))
    .expect(204);
  await course().expect(201);
  await stage().expect(409);
});
it('réserve les mêmes plages pour l’encadrement, l’espace et les chevaux, hors pauses et nuits', async () => {
  const first = await stage({
    startAt: '2027-01-12T08:00:00Z',
    endAt: '2027-01-13T16:00:00Z',
    dailyWorkPeriods: [{ start: '09:00', end: '12:00' }],
  }).expect(201);
  await course({ startAt: '2027-01-12T08:00:00Z', endAt: '2027-01-12T09:00:00Z' }).expect(409);
  await course({ startAt: '2027-01-12T11:00:00Z', endAt: '2027-01-12T12:00:00Z' }).expect(201);
  await course({ startAt: '2027-01-12T19:00:00Z', endAt: '2027-01-12T20:00:00Z' }).expect(201);
  await patch(first.body.event.id, { dailyWorkPeriods: [{ start: '09:00', end: '13:00' }] }).expect(
    409
  );
  expect(
    (await prisma.event.findUniqueOrThrow({ where: { id: first.body.event.id } })).dailyWorkPeriods
  ).toHaveLength(1);
});
it('contrôle les séries de cours et annule toute la série si une occurrence rencontre un stage', async () => {
  await stage({ startAt: '2027-01-19T09:00:00Z', endAt: '2027-01-19T10:00:00Z' }).expect(201);
  await course({ recurrenceRule: 'weekly', recurrenceEndDate: '2027-01-26T10:00:00Z' }).expect(409);
  expect(await prisma.course.count()).toBe(0);
});
it('refuse un déplacement ou une réaffectation qui entre en conflit sans perdre l’état initial', async () => {
  const first = await stage().expect(201);
  const second = await stage({ instructorId: coaches[1].id, spaceId: spaces[1].id }).expect(201);
  await patch(second.body.event.id, { instructorId: coaches[0].id }).expect(409);
  expect(
    (await prisma.event.findUniqueOrThrow({ where: { id: second.body.event.id } })).instructorId
  ).toBe(coaches[1].id);
  await patch(first.body.event.id, {
    startAt: '2027-01-12T11:00:00Z',
    endAt: '2027-01-12T12:00:00Z',
  }).expect(200);
  await course().expect(201);
});
it('protège la capacité, le type et la suppression de l’espace référencé par un stage', async () => {
  await stage().expect(201);
  for (const input of [{ capacity: 5 }, { type: 'stall' }])
    await request(app)
      .patch(`/api/v1/spaces/${spaces[0].id}`)
      .set(authHeader(token))
      .send(input)
      .expect(409);
  await request(app).delete(`/api/v1/spaces/${spaces[0].id}`).set(authHeader(token)).expect(409);
});
it('ne présente au moniteur que ses événements et exclut factures, comptes familiaux et inscrits annulés', async () => {
  const first = await stage().expect(201);
  const other = await stage({ instructorId: coaches[1].id, spaceId: spaces[1].id }).expect(201);
  const family = await prisma.family.findUniqueOrThrow({ where: { userId: client.id } });
  for (const [index, status] of ['confirmed', 'cancelled'].entries()) {
    const rider = await prisma.rider.create({
      data: { familyId: family.id, firstName: `Inscrit ${index}`, lastName: 'Fictif' },
    });
    await prisma.eventRegistration.create({
      data: { eventId: first.body.event.id, riderId: rider.id, status },
    });
    await prisma.eventRegistration.create({
      data: { eventId: other.body.event.id, riderId: rider.id, status: 'confirmed' },
    });
  }
  const own = await request(app)
    .get('/api/v1/events/teaching')
    .set(authHeader(await accessTokenFor(coaches[0])))
    .expect(200);
  expect(own.body.events.map((event) => event.id)).toEqual([first.body.event.id]);
  expect(own.body.events[0]).not.toHaveProperty('instructor');
  expect(own.body.events[0].registrations).toHaveLength(1);
  expect(own.body.events[0].registrations[0].rider).toEqual({
    firstName: 'Inscrit 0',
    lastName: 'Fictif',
  });
  expect(own.body.events[0].registrations[0]).not.toHaveProperty('invoiceItem');
  const assigned = await accessTokenFor(coaches[0]);
  const stagePath = `/api/v1/events/${first.body.event.id}`;
  const registrationId = own.body.events[0].registrations[0].id;
  const registrationPath = `${stagePath}/registrations/${registrationId}`;
  await request(app).get(`${stagePath}/registrations`).set(authHeader(assigned)).expect(403);
  await request(app).get(`${registrationPath}/horse-options`).set(authHeader(assigned)).expect(403);
  await request(app).post(`${stagePath}/assign-horses`).set(authHeader(assigned)).expect(403);
  await request(app).patch(`${registrationPath}/horse`).set(authHeader(assigned)).expect(403);
  await request(app).get(`${stagePath}/registrations`).set(authHeader(token)).expect(200);

  const newCoach = await createUser({
    role: 'instructor',
    email: 'event-replacement@example.invalid',
  });
  await patch(first.body.event.id, { instructorId: newCoach.id }).expect(200);
  const former = await request(app)
    .get('/api/v1/events/teaching')
    .set(authHeader(assigned))
    .expect(200);
  expect(former.body.events).toEqual([]);
  const replacement = await request(app)
    .get('/api/v1/events/teaching')
    .set(authHeader(await accessTokenFor(newCoach)))
    .expect(200);
  expect(replacement.body.events.map(({ id }) => id)).toEqual([first.body.event.id]);
  expect(replacement.body.events[0].registrations.map(({ id }) => id)).toEqual([registrationId]);
  await request(app)
    .get('/api/v1/events/teaching')
    .set(authHeader(await accessTokenFor(client)))
    .expect(403);
  await request(app).get('/api/v1/events/teaching').expect(401);
});
it('envoie une alerte de monture au responsable du stage avec une destination moniteur', async () => {
  const event = (await stage().expect(201)).body.event;
  const horse = await prisma.horse.create({
    data: { name: 'Monture stage indisponible', status: 'rest' },
  });
  const rider = await prisma.rider.create({
    data: {
      familyId: (await prisma.family.findUniqueOrThrow({ where: { userId: client.id } })).id,
      firstName: 'Cavalier',
      lastName: 'Stage',
    },
  });
  await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, horseId: horse.id, status: 'confirmed' },
  });
  await prisma.$transaction(async (tx) => {
    await lockHorseAssignments(tx);
    await queueHorseReassignments(tx, horse.id);
  });
  const task = await prisma.horseReassignmentTask.findUniqueOrThrow({
    where: { kind_parentId: { kind: 'event', parentId: event.id } },
  });
  await processHorseReassignment(task.id);
  const notices = await prisma.notification.findMany({
    where: { type: 'horse_assignment_attention' },
  });
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({ userId: coaches[0].id, linkUrl: '/moniteur/evenements' });
});

it('permet au formulaire de corriger un libellé passé sans réécrire les ressources historiques', async () => {
  const event = (await stage().expect(201)).body.event;
  const startAt = new Date(Date.now() - 2 * 3600000);
  const endAt = new Date(startAt.getTime() + 3600000);
  await prisma.event.update({ where: { id: event.id }, data: { startAt, endAt } });
  await patch(event.id, { ...body, startAt, endAt, title: 'Libellé corrigé' }).expect(200);
  await patch(event.id, { instructorId: coaches[1].id }).expect(409);
  const unchanged = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
  expect(unchanged.instructorId).toBe(coaches[0].id);
  expect(unchanged.startAt).toEqual(startAt);
});

it('sérialise le stage avec la réduction de capacité du lieu', async () => {
  const results = await Promise.all([
    stage(),
    request(app)
      .patch(`/api/v1/spaces/${spaces[0].id}`)
      .set(authHeader(token))
      .send({ capacity: 5 }),
  ]);
  expect(results.map((response) => response.status)).toEqual(
    results[0].status === 201 ? [201, 409] : [409, 200]
  );
  const space = await prisma.space.findUniqueOrThrow({ where: { id: spaces[0].id } });
  expect(
    await prisma.event.count({ where: { spaceId: space.id, capacity: { gt: space.capacity } } })
  ).toBe(0);
});
