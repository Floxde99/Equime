import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();
let mission;
let adminToken;
let clients;
let tokens;

async function cleanup() {
  await prisma.volunteerSignup.deleteMany();
  await prisma.volunteerMission.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
}

beforeEach(async () => {
  await cleanup();
  await resetRateLimits();
  const admin = await createUser({ email: 'volunteer-admin@test.fr', role: 'admin' });
  clients = await Promise.all([
    createUser({ email: 'volunteer-a@test.fr' }),
    createUser({ email: 'volunteer-b@test.fr' }),
  ]);
  adminToken = await accessTokenFor(admin);
  tokens = await Promise.all(clients.map(accessTokenFor));
  const startAt = new Date(Date.now() + 7 * 86400000);
  mission = await prisma.volunteerMission.create({
    data: {
      title: 'Mission isolée',
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      slots: 1,
    },
  });
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
  redis.disconnect();
});

function signup(index = 0) {
  return request(app)
    .post(`/api/v1/volunteer-missions/${mission.id}/signups`)
    .set(authHeader(tokens[index]))
    .send({});
}
function cancel(index = 0) {
  return request(app)
    .delete(`/api/v1/volunteer-missions/${mission.id}/signups/me`)
    .set(authHeader(tokens[index]));
}
function patch(input) {
  return request(app)
    .patch(`/api/v1/volunteer-missions/${mission.id}`)
    .set(authHeader(adminToken))
    .send(input);
}

describe('Capacité et modifications de bénévolat', () => {
  it('ne donne la dernière place qu’à un seul compte en concurrence', async () => {
    const responses = await Promise.all([signup(0), signup(1)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await prisma.volunteerSignup.count()).toBe(1);
  });

  it('répond 409 au doublon simultané, sans erreur de contrainte serveur', async () => {
    const responses = await Promise.all([signup(), signup()]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  });

  it.each(['startAt', 'endAt'])('valide une modification de date isolée : %s', async (field) => {
    await patch({
      [field]: (field === 'startAt' ? mission.endAt : mission.startAt).toISOString(),
    }).expect(400);
    const stored = await prisma.volunteerMission.findUniqueOrThrow({ where: { id: mission.id } });
    expect(stored.startAt).toEqual(mission.startAt);
    expect(stored.endAt).toEqual(mission.endAt);
  });

  it('efface explicitement une fin facultative et conserve les autres champs lors du renommage', async () => {
    await patch({ endAt: null }).expect(200);
    const response = await patch({ title: 'Renommée' }).expect(200);
    expect(response.body.mission).toMatchObject({ title: 'Renommée', endAt: null, slots: 1 });
    expect(new Date(response.body.mission.startAt)).toEqual(mission.startAt);
  });

  it('refuse une capacité sous les inscrits puis autorise la baisse après désinscription', async () => {
    await patch({ slots: 2 }).expect(200);
    await signup(0).expect(201);
    await signup(1).expect(201);
    await patch({ slots: 1 }).expect(409);
    await cancel(1).expect(204);
    await patch({ slots: 1 }).expect(200);
  });

  it('sérialise inscription et baisse de capacité', async () => {
    await patch({ slots: 2 }).expect(200);
    await signup(0).expect(201);
    const [modified, booked] = await Promise.all([patch({ slots: 1 }), signup(1)]);
    expect([
      [200, 409],
      [409, 201],
    ]).toContainEqual([modified.status, booked.status]);
    const stored = await prisma.volunteerMission.findUniqueOrThrow({
      where: { id: mission.id },
      include: { _count: { select: { signups: true } } },
    });
    expect(stored._count.signups).toBeLessThanOrEqual(stored.slots);
  });

  it('refuse proprement la suppression d’une mission réservée', async () => {
    await signup().expect(201);
    await request(app)
      .delete(`/api/v1/volunteer-missions/${mission.id}`)
      .set(authHeader(adminToken))
      .expect(409);
    expect(await prisma.volunteerSignup.count()).toBe(1);
    await cancel().expect(204);
    await request(app)
      .delete(`/api/v1/volunteer-missions/${mission.id}`)
      .set(authHeader(adminToken))
      .expect(204);
  });

  it('renvoie 404 pour une mission absente lors de la modification ou suppression', async () => {
    await request(app)
      .patch('/api/v1/volunteer-missions/inexistant')
      .set(authHeader(adminToken))
      .send({ title: 'Titre' })
      .expect(404);
    await request(app)
      .delete('/api/v1/volunteer-missions/inexistant')
      .set(authHeader(adminToken))
      .expect(404);
  });
});

describe('Parcours personnel de bénévolat', () => {
  it('expose uniquement son statut personnel sans identité des autres inscrits', async () => {
    await signup().expect(201);
    const mine = await request(app)
      .get('/api/v1/volunteer-missions')
      .set(authHeader(tokens[0]))
      .expect(200);
    const other = await request(app)
      .get('/api/v1/volunteer-missions')
      .set(authHeader(tokens[1]))
      .expect(200);
    expect(mine.body.missions[0]).toMatchObject({
      isSignedUp: true,
      canSignup: false,
      canCancelSignup: true,
    });
    expect(other.body.missions[0]).toMatchObject({
      isSignedUp: false,
      canSignup: false,
      remainingSlots: 0,
    });
    expect(JSON.stringify(other.body)).not.toContain(clients[0].id);
    expect(JSON.stringify(other.body)).not.toContain(clients[0].email);
  });

  it('une famille ne désinscrit pas autrui ; les répétitions sont idempotentes', async () => {
    await signup().expect(201);
    await cancel(1).expect(204);
    expect(await prisma.volunteerSignup.count({ where: { userId: clients[0].id } })).toBe(1);
    await Promise.all([cancel().expect(204), cancel().expect(204)]);
    expect(await prisma.volunteerSignup.count()).toBe(0);
    await signup(1).expect(201);
  });

  it('refuse inscription et désinscription après le début', async () => {
    await signup().expect(201);
    await prisma.volunteerMission.update({
      where: { id: mission.id },
      data: { startAt: new Date(Date.now() - 1000) },
    });
    await signup(1).expect(400);
    await cancel().expect(400);
    expect(await prisma.volunteerSignup.count()).toBe(1);
  });

  it('protège les écritures admin et la désinscription par les rôles', async () => {
    await request(app).delete(`/api/v1/volunteer-missions/${mission.id}/signups/me`).expect(401);
    await request(app)
      .delete(`/api/v1/volunteer-missions/${mission.id}/signups/me`)
      .set(authHeader(adminToken))
      .expect(403);
    await request(app)
      .patch(`/api/v1/volunteer-missions/${mission.id}`)
      .set(authHeader(tokens[0]))
      .send({ slots: 5 })
      .expect(403);
  });
});
