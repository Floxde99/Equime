import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();
let adminToken, coach, coachToken, replacement, clientToken, rider, space, startAt;
beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  const admin = await createUser({ role: 'admin', email: 'attention-admin@test.fr' });
  coach = await createUser({ role: 'instructor', email: 'attention-coach@test.fr' });
  replacement = await createUser({ role: 'instructor', email: 'attention-replacement@test.fr' });
  const client = await createUser({ email: 'attention-family@test.fr' });
  adminToken = await accessTokenFor(admin);
  coachToken = await accessTokenFor(coach);
  clientToken = await accessTokenFor(client);
  rider = await prisma.rider.create({
    data: {
      familyId: await familyIdOf(client.id),
      firstName: 'Prénom privé',
      lastName: 'Cavalier privé',
    },
  });
  space = await prisma.space.create({
    data: { name: 'Lieu attention', type: 'indoor', capacity: 8 },
  });
  startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});
const listing = (query = '') =>
  request(app).get(`/api/v1/admin/planning-attention${query}`).set(authHeader(adminToken));
async function course(data = {}) {
  return prisma.course.create({
    data: {
      title: 'Cours à encadrer',
      instructorId: coach.id,
      spaceId: space.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      capacity: 6,
      status: 'scheduled',
      ...data,
    },
  });
}
async function event(data = {}) {
  return prisma.event.create({
    data: {
      title: 'Stage à encadrer',
      type: 'stage',
      instructorId: coach.id,
      spaceId: space.id,
      startAt: new Date(startAt.getTime() + 2 * 3600000),
      endAt: new Date(startAt.getTime() + 3 * 3600000),
      capacity: 6,
      ...data,
    },
  });
}
async function suspend() {
  await request(app)
    .post(`/api/v1/admin/members/${coach.id}/ban`)
    .set(authHeader(adminToken))
    .expect(204);
}

it('réserve strictement la liste à l’administration', async () => {
  await request(app).get('/api/v1/admin/planning-attention').expect(401);
  for (const token of [clientToken, coachToken])
    await request(app).get('/api/v1/admin/planning-attention').set(authHeader(token)).expect(403);
});
it.each(['?kind=other', '?page=-1', '?page=1.5', '?page=10001', '?page=no', '?kind[]=course'])(
  'valide les bornes de la requête : %s',
  async (query) => {
    await listing(query).expect(400);
  }
);

it('détecte une suspension réelle, conserve les inscrits et ne renvoie aucune donnée familiale', async () => {
  const c = await course();
  const e = await event();
  const enrollment = await prisma.courseEnrollment.create({
    data: { courseId: c.id, riderId: rider.id },
  });
  const registration = await prisma.eventRegistration.create({
    data: { eventId: e.id, riderId: rider.id, status: 'confirmed' },
  });
  expect((await listing().expect(200)).body.total).toBe(0);
  await suspend();
  await request(app).get('/api/v1/auth/me').set(authHeader(coachToken)).expect(401);
  const courses = (await listing().expect(200)).body;
  expect(courses).toMatchObject({ kind: 'course', page: 0, pageSize: 20, total: 1 });
  expect(courses.items[0]).toMatchObject({ id: c.id, enrolledCount: 1, started: false });
  expect(Object.keys(courses.items[0]).sort()).toEqual(
    ['endAt', 'enrolledCount', 'id', 'kind', 'startAt', 'started', 'title'].sort()
  );
  expect((await listing('?kind=event').expect(200)).body.items[0]).toMatchObject({
    id: e.id,
    enrolledCount: 1,
  });
  expect(await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).toEqual(
    enrollment
  );
  expect(
    await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })
  ).toEqual(registration);
  expect(await prisma.invoice.count()).toBe(0);
});

it.each([{ anonymizedAt: new Date() }, { role: 'client' }])(
  'détecte aussi un ancien responsable incompatible : %j',
  async (data) => {
    await course();
    await event();
    await prisma.user.update({ where: { id: coach.id }, data });
    expect((await listing().expect(200)).body.total).toBe(1);
    expect((await listing('?kind=event').expect(200)).body.total).toBe(1);
  }
);

it('exclut terminé, annulé et brouillon ; garde une séance commencée non terminée', async () => {
  await suspend();
  await course({ status: 'cancelled' });
  await course({ status: 'draft' });
  await course({ status: 'completed' });
  await course({ startAt: new Date(Date.now() - 7200000), endAt: new Date(Date.now() - 3600000) });
  const ongoing = await course({
    status: 'ongoing',
    startAt: new Date(Date.now() - 60000),
    endAt: new Date(Date.now() + 3600000),
  });
  const result = (await listing().expect(200)).body;
  expect(result.total).toBe(1);
  expect(result.items[0]).toMatchObject({ id: ongoing.id, started: true });
  const response = await request(app)
    .patch(`/api/v1/courses/${ongoing.id}`)
    .set(authHeader(adminToken))
    .send({ instructorId: replacement.id })
    .expect(409);
  expect(response.body.error.message).toContain('historique');
  expect((await prisma.course.findUniqueOrThrow({ where: { id: ongoing.id } })).instructorId).toBe(
    coach.id
  );
});

it('signale un stage sans responsable mais accepte une compétition externe sans responsable', async () => {
  const stage = await event({ instructorId: null });
  await event({ type: 'competition_external', instructorId: null, spaceId: null });
  await event({
    instructorId: null,
    startAt: new Date(Date.now() - 7200000),
    endAt: new Date(Date.now() - 3600000),
  });
  const result = (await listing('?kind=event').expect(200)).body;
  expect(result.total).toBe(1);
  expect(result.items[0].id).toBe(stage.id);
  const initial = (await listing().expect(200)).body;
  expect(initial.total).toBe(0);
  expect(initial.totals).toEqual({ course: 0, event: 1, rider: 0 });
});

it('borne et pagine de façon stable sans perdre les séances au-delà des vingt premières', async () => {
  await suspend();
  const ids = [];
  for (let i = 0; i < 23; i++) ids.push((await course({ title: `Cours ${i}` })).id);
  const first = (await listing().expect(200)).body;
  const next = (await listing('?page=1').expect(200)).body;
  expect(first.total).toBe(23);
  expect(first.items).toHaveLength(20);
  expect(next.items).toHaveLength(3);
  expect([...first.items, ...next.items].map((item) => item.id).sort()).toEqual(ids.sort());
});

it('compte uniquement les inscriptions actives puis retire le signalement après réparation explicite', async () => {
  const c = await course();
  const e = await event();
  await prisma.courseEnrollment.create({
    data: { courseId: c.id, riderId: rider.id, releasedAt: new Date() },
  });
  await prisma.eventRegistration.create({
    data: { eventId: e.id, riderId: rider.id, status: 'cancelled' },
  });
  await suspend();
  expect((await listing().expect(200)).body.items[0].enrolledCount).toBe(0);
  expect((await listing('?kind=event').expect(200)).body.items[0].enrolledCount).toBe(0);
  await request(app)
    .patch(`/api/v1/courses/${c.id}`)
    .set(authHeader(adminToken))
    .send({ instructorId: replacement.id })
    .expect(200);
  await request(app)
    .patch(`/api/v1/events/${e.id}`)
    .set(authHeader(adminToken))
    .send({ instructorId: replacement.id })
    .expect(200);
  expect((await listing().expect(200)).body.total).toBe(0);
  expect((await listing('?kind=event').expect(200)).body.total).toBe(0);
});

it('conserve le signalement et les ressources si le remplaçant est déjà occupé', async () => {
  const c = await course();
  const otherSpace = await prisma.space.create({ data: { name: 'Autre lieu', type: 'indoor' } });
  await course({ instructorId: replacement.id, spaceId: otherSpace.id });
  await suspend();
  await request(app)
    .patch(`/api/v1/courses/${c.id}`)
    .set(authHeader(adminToken))
    .send({ instructorId: replacement.id })
    .expect(409);
  expect(await prisma.course.findUniqueOrThrow({ where: { id: c.id } })).toEqual(c);
  expect((await listing().expect(200)).body.total).toBe(1);
});

it('ne garde pas une alerte obsolète après réactivation du responsable', async () => {
  await course();
  await event();
  await suspend();
  await request(app)
    .post(`/api/v1/admin/members/${coach.id}/unban`)
    .set(authHeader(adminToken))
    .expect(204);
  expect((await listing().expect(200)).body.total).toBe(0);
  expect((await listing('?kind=event').expect(200)).body.total).toBe(0);
});
