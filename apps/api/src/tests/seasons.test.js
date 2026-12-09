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
const year = new Date().getUTCFullYear() + 1;
let adminToken;
let clientToken;
let plan;

function calendar(overrides = {}) {
  return {
    name: `Saison ${year}–${year + 1}`,
    schoolZone: 'B',
    startOn: `${year}-09-05`,
    endOn: `${year + 1}-06-25`,
    firstTermEndsOn: `${year}-12-18`,
    secondTermEndsOn: `${year + 1}-03-20`,
    paymentSchedules: [
      { installments: 3, dueDays: [`${year}-09-05`, `${year + 1}-01-05`, `${year + 1}-04-05`] },
      {
        installments: 10,
        dueDays: Array.from({ length: 10 }, (_, index) => {
          const month = 9 + index;
          return `${year + (month > 12 ? 1 : 0)}-${String(((month - 1) % 12) + 1).padStart(2, '0')}-05`;
        }),
      },
    ],
    closures: [{ label: 'Fermeture de test', startOn: `${year}-10-18`, resumeOn: `${year}-11-03` }],
    ...overrides,
  };
}

async function createSeason(body = calendar()) {
  const response = await request(app)
    .post('/api/v1/admin/school-seasons')
    .set(authHeader(adminToken))
    .send(body);
  expect(response.status).toBe(201);
  return response.body.season;
}

async function saveOffer(seasonId, overrides = {}) {
  return request(app)
    .post(`/api/v1/admin/school-seasons/${seasonId}/offers`)
    .set(authHeader(adminToken))
    .send({
      planId: plan.id,
      period: 0,
      priceCents: 95000,
      sessionCount: 32,
      ...overrides,
    });
}

async function publish(seasonId) {
  return request(app)
    .post(`/api/v1/admin/school-seasons/${seasonId}/publish`)
    .set(authHeader(adminToken))
    .send({ calendarConfirmed: true });
}

beforeEach(async () => {
  await prisma.schoolSeason.deleteMany();
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await prisma.subscriptionPlan.deleteMany();
  await resetRateLimits();
  adminToken = await accessTokenFor(
    await createUser({ email: 'season-admin@test.fr', role: 'admin' })
  );
  clientToken = await accessTokenFor(await createUser({ email: 'season-client@test.fr' }));
  plan = await prisma.subscriptionPlan.create({
    data: { name: 'Cours hebdomadaire', priceCents: 4900, sessionsPerWeek: 1 },
  });
});

afterAll(async () => {
  await prisma.schoolSeason.deleteMany();
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await prisma.subscriptionPlan.deleteMany();
  await prisma.$disconnect();
  redis.disconnect();
});

describe('Calendrier saisonnier administré', () => {
  it('crée trois trimestres continus et conserve les dates civiles du club', async () => {
    const season = await createSeason();
    expect(season.schoolZone).toBe('B');
    expect(season.startOn).toBe(`${year}-09-05`);
    expect(season.endOn).toBe(`${year + 1}-06-25`);
    expect(season.terms.map((term) => [term.position, term.startOn, term.endOn])).toEqual([
      [1, `${year}-09-05`, `${year}-12-18`],
      [2, `${year}-12-19`, `${year + 1}-03-20`],
      [3, `${year + 1}-03-21`, `${year + 1}-06-25`],
    ]);
    expect(season.closures[0].resumeOn).toBe(`${year}-11-03`);
  });

  it('cache les brouillons au public tout en les exposant à l’admin', async () => {
    await createSeason();
    expect((await request(app).get('/api/v1/public/school-seasons')).body.seasons).toEqual([]);
    const admin = await request(app)
      .get('/api/v1/admin/school-seasons')
      .set(authHeader(adminToken));
    expect(admin.body.seasons).toHaveLength(1);
  });

  it.each([
    ['début hors septembre', { startOn: `${year}-08-31` }],
    ['date inexistante', { secondTermEndsOn: `${year + 1}-02-31` }],
    ['trimestres inversés', { firstTermEndsOn: `${year + 1}-04-01` }],
    ['fin hors juin', { endOn: `${year + 1}-07-01` }],
    [
      'fermeture hors saison',
      { closures: [{ label: 'Hors saison', startOn: `${year}-08-01`, resumeOn: `${year}-08-15` }] },
    ],
    [
      'fermetures qui se chevauchent',
      {
        closures: [
          { label: 'A', startOn: `${year}-10-01`, resumeOn: `${year}-10-10` },
          { label: 'B', startOn: `${year}-10-05`, resumeOn: `${year}-10-12` },
        ],
      },
    ],
  ])('rejette %s sans créer de données partielles', async (_label, overrides) => {
    const res = await request(app)
      .post('/api/v1/admin/school-seasons')
      .set(authHeader(adminToken))
      .send(calendar(overrides));
    expect(res.status).toBe(400);
    expect(await prisma.schoolSeason.count()).toBe(0);
    expect(await prisma.schoolTerm.count()).toBe(0);
  });

  it('remplace un brouillon atomiquement sans effacer ses tarifs', async () => {
    const season = await createSeason();
    await saveOffer(season.id);
    const res = await request(app)
      .put(`/api/v1/admin/school-seasons/${season.id}`)
      .set(authHeader(adminToken))
      .send(calendar({ firstTermEndsOn: `${year}-12-15`, closures: [] }));
    expect(res.status).toBe(200);
    expect(res.body.season.terms).toHaveLength(3);
    expect(res.body.season.terms[1].startOn).toBe(`${year}-12-16`);
    expect(res.body.season.closures).toEqual([]);
    expect(res.body.season.offers).toHaveLength(1);
  });

  it('interdit toutes les écritures aux clients et l’administration anonyme', async () => {
    const season = await createSeason();
    for (const [method, path, body] of [
      ['post', '/school-seasons', calendar({ name: 'Intrusion' })],
      ['put', `/school-seasons/${season.id}`, calendar()],
      [
        'post',
        `/school-seasons/${season.id}/offers`,
        { planId: plan.id, period: 0, priceCents: 1, sessionCount: 999 },
      ],
      ['post', `/school-seasons/${season.id}/publish`, { calendarConfirmed: true }],
      ['post', `/school-seasons/${season.id}/unpublish`, {}],
    ]) {
      expect(
        (await request(app)[method](`/api/v1/admin${path}`).set(authHeader(clientToken)).send(body))
          .status
      ).toBe(403);
    }
    expect((await request(app).get('/api/v1/admin/school-seasons')).status).toBe(401);
    expect(await prisma.seasonOffer.count()).toBe(0);
  });
});

describe('Tarifs individuels par période et publication', () => {
  it('enregistre séparément les prix annuels et trimestriels sans convertir le prix historique', async () => {
    const season = await createSeason();
    expect((await saveOffer(season.id)).status).toBe(200);
    expect(
      (await saveOffer(season.id, { period: 1, priceCents: 35000, sessionCount: 12 })).status
    ).toBe(200);
    const offers = await prisma.seasonOffer.findMany({ orderBy: { period: 'asc' } });
    expect(offers.map((offer) => [offer.period, offer.priceCents, offer.sessionCount])).toEqual([
      [0, 95000, 32],
      [1, 35000, 12],
    ]);
    expect(
      (await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: plan.id } })).priceCents
    ).toBe(4900);
  });

  it('actualise un tarif brouillon sans doublon même lors de deux appels simultanés', async () => {
    const season = await createSeason();
    const responses = await Promise.all([saveOffer(season.id), saveOffer(season.id)]);
    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    expect(await prisma.seasonOffer.count()).toBe(1);
  });

  it.each([{ priceCents: '' }, { sessionCount: 0 }, { priceCents: 2147483648 }, { period: 4 }])(
    'rejette un tarif invalide %j',
    async (overrides) => {
      const season = await createSeason();
      expect((await saveOffer(season.id, overrides)).status).toBe(400);
      expect(await prisma.seasonOffer.count()).toBe(0);
    }
  );

  it('rejette une formule inactive et protège la suppression d’une formule utilisée', async () => {
    const season = await createSeason();
    await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { active: false } });
    expect((await saveOffer(season.id)).status).toBe(404);
    await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { active: true } });
    await saveOffer(season.id);
    expect(
      (
        await request(app)
          .delete(`/api/v1/admin/subscription-plans/${plan.id}`)
          .set(authHeader(adminToken))
      ).status
    ).toBe(409);
  });

  it('exige des vacances, un tarif et la confirmation du calendrier avant publication', async () => {
    const season = await createSeason(calendar({ closures: [] }));
    expect((await publish(season.id)).status).toBe(400);
    await saveOffer(season.id);
    expect((await publish(season.id)).status).toBe(400);
    await request(app)
      .put(`/api/v1/admin/school-seasons/${season.id}`)
      .set(authHeader(adminToken))
      .send(calendar());
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/school-seasons/${season.id}/publish`)
          .set(authHeader(adminToken))
          .send({})
      ).status
    ).toBe(400);
    expect((await publish(season.id)).status).toBe(200);
  });

  it('publie le catalogue et fige calendrier et tarifs', async () => {
    const season = await createSeason();
    await saveOffer(season.id);
    expect((await publish(season.id)).status).toBe(200);
    const publicRes = await request(app).get('/api/v1/public/school-seasons');
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.seasons[0].offers[0]).toMatchObject({
      priceCents: 95000,
      sessionCount: 32,
    });
    expect(publicRes.body.seasons[0].offers[0].plan).not.toHaveProperty('priceCents');
    expect((await saveOffer(season.id, { priceCents: 1 })).status).toBe(409);
    expect(
      (
        await request(app)
          .put(`/api/v1/admin/school-seasons/${season.id}`)
          .set(authHeader(adminToken))
          .send(calendar({ endOn: `${year + 1}-06-01` }))
      ).status
    ).toBe(409);
    expect((await prisma.seasonOffer.findFirstOrThrow()).priceCents).toBe(95000);
  });

  it('ne publie qu’une saison sur deux brouillons couvrant les mêmes dates', async () => {
    const first = await createSeason();
    const second = await createSeason(calendar({ name: 'Autre calendrier' }));
    await saveOffer(first.id);
    await saveOffer(second.id);
    const responses = await Promise.all([publish(first.id), publish(second.id)]);
    expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await prisma.schoolSeason.count({ where: { publishedAt: { not: null } } })).toBe(1);
  });

  it('permet de corriger un calendrier publié avant utilisation puis de le republier', async () => {
    const season = await createSeason();
    await saveOffer(season.id);
    await publish(season.id);
    const response = await request(app)
      .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
      .set(authHeader(adminToken))
      .send({});
    expect(response.status).toBe(200);
    expect(response.body.season.publishedAt).toBeNull();
    expect((await request(app).get('/api/v1/public/school-seasons')).body.seasons).toEqual([]);
    expect((await saveOffer(season.id, { priceCents: 99900 })).status).toBe(200);
    expect((await publish(season.id)).status).toBe(200);
    expect(
      (await request(app).get('/api/v1/public/school-seasons')).body.seasons[0].offers[0].priceCents
    ).toBe(99900);
  });

  it('exige les deux échéanciers annuels mais seulement les trois dates pour les trimestres', async () => {
    const season = await createSeason(calendar({ paymentSchedules: [] }));
    await saveOffer(season.id);
    expect((await publish(season.id)).status).toBe(400);
    await request(app)
      .put(`/api/v1/admin/school-seasons/${season.id}`)
      .set(authHeader(adminToken))
      .send(calendar({ paymentSchedules: calendar().paymentSchedules.slice(0, 1) }));
    expect((await publish(season.id)).status).toBe(400);
    await prisma.seasonOffer.deleteMany({ where: { seasonId: season.id } });
    await saveOffer(season.id, { period: 1 });
    expect((await publish(season.id)).status).toBe(200);
  });

  it.each([
    [{ installments: 3, dueDays: [`${year}-09-05`, `${year + 1}-01-05`] }],
    [{ installments: 3, dueDays: [`${year}-09-05`, `${year}-09-05`, `${year + 1}-04-05`] }],
    [{ installments: 3, dueDays: [`${year + 1}-04-05`, `${year}-09-05`, `${year + 1}-01-05`] }],
    [{ installments: 2, dueDays: [`${year}-09-05`, `${year + 1}-01-05`] }],
    [calendar().paymentSchedules[0], calendar().paymentSchedules[0]],
  ])('rejette les dates de paiement invalides ou ambiguës %j', async (...schedules) => {
    const res = await request(app)
      .post('/api/v1/admin/school-seasons')
      .set(authHeader(adminToken))
      .send(calendar({ paymentSchedules: schedules }));
    expect(res.status).toBe(400);
    expect(await prisma.schoolSeason.count()).toBe(0);
  });
});
