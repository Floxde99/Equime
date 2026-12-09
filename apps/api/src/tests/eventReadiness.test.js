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
let adminToken, clientToken, coach, space, event, rider, horse;
beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  const admin = await createUser({ role: 'admin', email: 'readiness-admin@test.fr' });
  const client = await createUser({ email: 'readiness-family@test.fr' });
  coach = await createUser({ role: 'instructor', email: 'readiness-coach@test.fr' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  space = await prisma.space.create({
    data: { name: 'Lieu readiness', type: 'indoor', capacity: 8 },
  });
  const startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(10, 0, 0, 0);
  event = (
    await request(app)
      .post('/api/v1/events')
      .set(authHeader(adminToken))
      .send({
        title: 'Stage à organiser',
        type: 'stage',
        instructorId: coach.id,
        spaceId: space.id,
        startAt,
        endAt: new Date(startAt.getTime() + 3600000),
        capacity: 4,
        priceCents: 3900,
      })
      .expect(201)
  ).body.event;
  rider = await prisma.rider.create({
    data: {
      familyId: await familyIdOf(client.id),
      firstName: 'Cavalier',
      lastName: 'Organisation',
      birthdate: new Date('2012-01-01'),
      level: 'galop_2',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  horse = await prisma.horse.create({ data: { name: 'Monture organisation' } });
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});
const register = (force = false) =>
  request(app)
    .post(`/api/v1/events/${event.id}/registrations`)
    .set(authHeader(force ? adminToken : clientToken))
    .send({ riderId: rider.id, ...(force ? { force: true } : {}) });
async function catalog() {
  return (await request(app).get('/api/v1/events').expect(200)).body.events.find(
    (row) => row.id === event.id
  );
}

it.each([
  'instructor',
  'space',
  'banned',
  'erased',
  'role',
  'stall',
  'capacity',
  'hours',
  'price',
  'eventCapacity',
])(
  'ferme l’inscription d’un ancien événement incompatible, sans écriture financière : %s',
  async (failure) => {
    if (failure === 'instructor')
      await prisma.event.update({ where: { id: event.id }, data: { instructorId: null } });
    if (failure === 'space')
      await prisma.event.update({ where: { id: event.id }, data: { spaceId: null } });
    if (failure === 'banned')
      await prisma.user.update({ where: { id: coach.id }, data: { banned: true } });
    if (failure === 'erased')
      await prisma.user.update({ where: { id: coach.id }, data: { anonymizedAt: new Date() } });
    if (failure === 'role')
      await prisma.user.update({ where: { id: coach.id }, data: { role: 'client' } });
    if (failure === 'stall')
      await prisma.space.update({ where: { id: space.id }, data: { type: 'stall' } });
    if (failure === 'capacity')
      await prisma.space.update({ where: { id: space.id }, data: { capacity: 1 } });
    if (failure === 'hours')
      await prisma.event.update({
        where: { id: event.id },
        data: { endAt: new Date(new Date(event.endAt).getTime() + 2 * 86400000) },
      });
    if (failure === 'price')
      await prisma.event.update({ where: { id: event.id }, data: { priceCents: -100 } });
    if (failure === 'eventCapacity')
      await prisma.event.update({ where: { id: event.id }, data: { capacity: 0 } });
    const visible = await catalog();
    expect(visible.planningReady).toBe(false);
    expect(visible.registrationOpen).toBe(false);
    expect(visible.registrationNotice).toContain('organisation');
    for (const field of ['instructor', 'space', 'instructorId', 'spaceId', 'planningIssues'])
      expect(visible).not.toHaveProperty(field);
    await register().expect(409);
    await register(true).expect(409);
    expect(await prisma.eventRegistration.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
    const admin = await request(app)
      .get('/api/v1/events/admin')
      .set(authHeader(adminToken))
      .expect(200);
    expect(admin.body.events[0].planningIssues.length).toBeGreaterThan(0);
  }
);

it('refuse attribution automatique, options et override d’un ancien stage incomplet sans altérer son historique', async () => {
  await prisma.event.update({
    where: { id: event.id },
    data: { instructorId: null, spaceId: null },
  });
  const registration = await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, horseId: horse.id, status: 'confirmed' },
  });
  await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(409);
  await request(app)
    .get(`/api/v1/events/${event.id}/registrations/${registration.id}/horse-options`)
    .set(authHeader(adminToken))
    .expect(409);
  await request(app)
    .patch(`/api/v1/events/${event.id}/registrations/${registration.id}/horse`)
    .set(authHeader(adminToken))
    .send({ horseId: horse.id })
    .expect(409);
  expect(
    await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })
  ).toEqual(registration);
});

it('rouvre le stage après réparation explicite, puis ferme proprement un événement complet', async () => {
  await prisma.event.update({
    where: { id: event.id },
    data: { instructorId: null, spaceId: null, capacity: 1 },
  });
  await register().expect(409);
  await request(app)
    .patch(`/api/v1/events/${event.id}`)
    .set(authHeader(adminToken))
    .send({ instructorId: coach.id, spaceId: space.id })
    .expect(200);
  expect((await catalog()).registrationOpen).toBe(true);
  await register().expect(201);
  const full = await catalog();
  expect(full.planningReady).toBe(true);
  expect(full.registrationOpen).toBe(false);
  expect(full.registrationNotice).toBe('Événement complet.');
  expect(await prisma.invoice.count()).toBe(1);
});

it.each(['sent', 'paid'])(
  'conserve l’annulation d’une inscription existante malgré un stage incomplet : facture %s',
  async (status) => {
    const result = await register().expect(201);
    const registration = result.body.registration;
    const item = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: registration.id },
    });
    if (status === 'paid')
      await prisma.invoice.update({
        where: { id: item.invoiceId },
        data: { status: 'paid', paidAt: new Date() },
      });
    await prisma.event.update({ where: { id: event.id }, data: { instructorId: null } });
    await request(app)
      .post(`/api/v1/events/${event.id}/registrations/${registration.id}/cancel`)
      .set(authHeader(clientToken))
      .send({})
      .expect(200);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } });
    expect(invoice.status).toBe(status === 'paid' ? 'paid' : 'cancelled');
    await register().expect(409);
    expect(await prisma.invoiceItem.findUniqueOrThrow({ where: { id: item.id } })).toEqual(item);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } })).toEqual(
      invoice
    );
  }
);

it('relit le moniteur après une suspension concurrente avant d’émettre une inscription', async () => {
  let locked, release;
  const ready = new Promise((resolve) => {
    locked = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const ban = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${coach.id} FOR UPDATE`;
      await tx.user.update({ where: { id: coach.id }, data: { banned: true } });
      locked();
      await gate;
    },
    { timeout: 10000 }
  );
  await ready;
  const attempt = register().then((response) => response);
  try {
    await expect
      .poll(async () => {
        const rows =
          await prisma.$queryRaw`SELECT COUNT(*)::int AS count FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%FOR SHARE OF u%'`;
        return rows[0].count;
      })
      .toBeGreaterThan(0);
  } finally {
    release();
    await ban;
  }
  expect((await attempt).status).toBe(409);
  expect(await prisma.eventRegistration.count()).toBe(0);
  expect(await prisma.invoice.count()).toBe(0);
});

it('refuse un ancien conflit de ressources au commit même si la configuration du catalogue est complète', async () => {
  // Précondition historique invalide : le CRUD actuel interdit cette superposition.
  await prisma.course.create({
    data: {
      title: 'Ancien cours concurrent',
      instructorId: coach.id,
      spaceId: space.id,
      startAt: new Date(event.startAt),
      endAt: new Date(event.endAt),
      capacity: 4,
      status: 'scheduled',
    },
  });
  expect((await catalog()).planningReady).toBe(true);
  await register().expect(409);
  await request(app)
    .post(`/api/v1/events/${event.id}/assign-horses`)
    .set(authHeader(adminToken))
    .send({})
    .expect(409);
  expect(await prisma.eventRegistration.count()).toBe(0);
  expect(await prisma.invoice.count()).toBe(0);
});
