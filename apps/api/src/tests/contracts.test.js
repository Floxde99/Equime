import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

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
const year = new Date().getUTCFullYear() + 1;
let adminToken;
let clientToken;
let otherToken;
let familyId;
let otherFamilyId;
let season;
let plan;
let riders;
let offers;

async function cleanup() {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.riderContract.deleteMany();
  await prisma.schoolSeason.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await prisma.subscriptionPlan.deleteMany();
  await prisma.discountRule.deleteMany();
}

async function makeSeason(startYear = year) {
  return prisma.schoolSeason.create({
    data: {
      name: `Saison contrats ${startYear}`,
      schoolZone: 'B',
      startOn: new Date(`${startYear}-09-05`),
      endOn: new Date(`${startYear + 1}-06-25`),
      publishedAt: new Date(),
      terms: {
        create: [
          {
            position: 1,
            startOn: new Date(`${startYear}-09-05`),
            endOn: new Date(`${startYear}-12-18`),
          },
          {
            position: 2,
            startOn: new Date(`${startYear}-12-19`),
            endOn: new Date(`${startYear + 1}-03-20`),
          },
          {
            position: 3,
            startOn: new Date(`${startYear + 1}-03-21`),
            endOn: new Date(`${startYear + 1}-06-25`),
          },
        ],
      },
      paymentSchedules: {
        create: [
          {
            installments: 3,
            dueDays: [`${startYear}-09-05`, `${startYear + 1}-01-05`, `${startYear + 1}-04-05`].map(
              (day) => new Date(day)
            ),
          },
          {
            installments: 10,
            dueDays: Array.from({ length: 10 }, (_, index) => {
              const month = 9 + index;
              return new Date(
                `${startYear + (month > 12 ? 1 : 0)}-${String(((month - 1) % 12) + 1).padStart(2, '0')}-05`
              );
            }),
          },
        ],
      },
    },
  });
}

beforeEach(async () => {
  await cleanup();
  await resetRateLimits();
  const admin = await createUser({ email: 'contracts-admin@test.fr', role: 'admin' });
  const client = await createUser({ email: 'contracts-client@test.fr' });
  const other = await createUser({ email: 'contracts-other@test.fr' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  otherToken = await accessTokenFor(other);
  familyId = await familyIdOf(client.id);
  otherFamilyId = await familyIdOf(other.id);
  riders = await Promise.all(
    ['Camille', 'Bastien'].map((firstName) =>
      prisma.rider.create({
        data: { familyId, firstName, lastName: 'Test', birthdate: new Date('2010-01-01') },
      })
    )
  );
  plan = await prisma.subscriptionPlan.create({
    data: { name: 'Cours de test', priceCents: 4900, sessionsPerWeek: 1 },
  });
  season = await makeSeason();
  offers = await Promise.all(
    [
      { period: 0, priceCents: 10003, sessionCount: 35 },
      { period: 1, priceCents: 3500, sessionCount: 12 },
      { period: 2, priceCents: 3800, sessionCount: 11 },
    ].map((offer) =>
      prisma.seasonOffer.create({ data: { seasonId: season.id, planId: plan.id, ...offer } })
    )
  );
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
  redis.disconnect();
});

function input(
  selections = [{ riderId: riders[0].id, offerId: offers[0].id, paymentCount: 10 }],
  seasonId = season.id
) {
  return { seasonId, selections };
}

async function quote(body = input(), token = clientToken) {
  return request(app)
    .post('/api/v1/client/family/contracts/quote')
    .set(authHeader(token))
    .send(body);
}

async function purchase(body = input(), extras = {}) {
  const preview = await quote(body);
  expect(preview.status).toBe(200);
  return request(app)
    .post('/api/v1/client/family/contracts')
    .set(authHeader(clientToken))
    .send({
      ...body,
      expectedTotalCents: preview.body.quote.totalCents,
      expectedQuoteFingerprint: preview.body.quote.fingerprint,
      ...extras,
    });
}

describe('Engagements individuels et facture de forfait', () => {
  it('conserve le forfait et 35 séances quelle que soit l’option de paiement annuelle', async () => {
    const body = input([
      { riderId: riders[0].id, offerId: offers[0].id, paymentCount: 10 },
      { riderId: riders[1].id, offerId: offers[0].id, paymentCount: 3 },
    ]);
    const res = await purchase(body);
    expect(res.status).toBe(201);
    expect(res.body.contracts).toHaveLength(2);
    for (const contract of res.body.contracts)
      expect(contract).toMatchObject({
        startsOn: `${year}-09-05`,
        endsOn: `${year + 1}-06-25`,
        expiresOn: `${year + 1}-06-25`,
        totalCents: 10003,
        sessionCount: 35,
        remainingSessions: 35,
      });
    expect(res.body.invoice.totalCents).toBe(20006);
    expect(res.body.invoice.items).toHaveLength(2);
    expect(await prisma.invoice.count()).toBe(1);
    expect(
      res.body.invoice.installments.reduce((sum, installment) => sum + installment.amountCents, 0)
    ).toBe(20006);
    expect(
      new Set(res.body.invoice.installments.map((installment) => installment.dueOn)).size
    ).toBe(res.body.invoice.installments.length);
  });

  it('partage 10003 centimes en dix échéances sans perte ni centime inventé', async () => {
    const res = await purchase();
    expect(res.status).toBe(201);
    expect(res.body.invoice.installments.map((item) => item.amountCents)).toEqual([
      1001, 1001, 1001, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
    ]);
    expect(res.body.invoice.items[0].riderContractId).toBe(res.body.contracts[0].id);
    expect((await prisma.family.findUniqueOrThrow({ where: { id: familyId } })).sessionQuota).toBe(
      10
    );
  });

  it('fige les tarifs et réductions individuelles d’une facture familiale groupée', async () => {
    const otherPlan = await prisma.subscriptionPlan.create({
      data: { name: 'Autre cadence', priceCents: 9900, sessionsPerWeek: 2 },
    });
    const otherOffer = await prisma.seasonOffer.create({
      data: {
        seasonId: season.id,
        planId: otherPlan.id,
        period: 0,
        priceCents: 20007,
        sessionCount: 70,
      },
    });
    await prisma.discountRule.create({ data: { label: 'Famille', percentage: 10, minRiders: 2 } });
    const res = await purchase(
      input([
        { riderId: riders[0].id, offerId: offers[0].id, paymentCount: 10 },
        { riderId: riders[1].id, offerId: otherOffer.id, paymentCount: 10 },
      ])
    );
    expect(res.status).toBe(201);
    expect(res.body.invoice.totalCents).toBe(27009);
    expect(
      res.body.contracts.map((contract) => [
        contract.discountCents,
        contract.totalCents,
        contract.remainingSessions,
      ])
    ).toEqual([
      [1000, 9003, 35],
      [2001, 18006, 70],
    ]);
    await prisma.subscriptionPlan.update({
      where: { id: plan.id },
      data: { name: 'Nom changé', priceCents: 1, sessionsPerWeek: 3 },
    });
    await prisma.discountRule.updateMany({ data: { percentage: 50 } });
    const stored = await prisma.riderContract.findFirstOrThrow({
      where: { riderId: riders[0].id },
    });
    expect(stored).toMatchObject({
      planName: 'Cours de test',
      sessionsPerWeek: 1,
      discountPercent: 10,
      totalCents: 9003,
    });
    expect(
      (await prisma.invoice.findUniqueOrThrow({ where: { id: res.body.invoice.id } })).totalCents
    ).toBe(27009);
  });

  it('n’accorde pas la réduction pour un enfant seulement enregistré sans engagement', async () => {
    await prisma.discountRule.create({
      data: { label: 'Deux inscrits', percentage: 10, minRiders: 2 },
    });
    const res = await purchase();
    expect(res.body.contracts[0].discountCents).toBe(0);
  });

  it('rattache l’engagement trimestriel à ses dates et le rattrapage à la fin de saison', async () => {
    const res = await purchase(
      input([{ riderId: riders[0].id, offerId: offers[1].id, paymentCount: 1 }])
    );
    expect(res.status).toBe(201);
    expect(res.body.contracts[0]).toMatchObject({
      period: 1,
      startsOn: `${year}-09-05`,
      endsOn: `${year}-12-18`,
      expiresOn: `${year + 1}-06-25`,
      remainingSessions: 12,
      paymentCount: 1,
    });
    expect(res.body.invoice.installments).toHaveLength(1);
    expect(res.body.invoice.totalCents).toBe(3500);
    const renewal = await purchase(
      input([{ riderId: riders[0].id, offerId: offers[2].id, paymentCount: 1 }])
    );
    expect(renewal.status).toBe(201);
    expect(await prisma.riderContract.count({ where: { riderId: riders[0].id } })).toBe(2);
  });

  it('refuse les engagements annuels et trimestriels qui se chevauchent', async () => {
    expect((await purchase()).status).toBe(201);
    const res = await quote(
      input([{ riderId: riders[0].id, offerId: offers[1].id, paymentCount: 1 }])
    );
    expect(res.status).toBe(409);
    expect(await prisma.invoice.count()).toBe(1);
  });

  it('ne crée qu’un contrat et une facture pour deux confirmations simultanées', async () => {
    const body = input();
    const preview = (await quote(body)).body.quote;
    const payload = {
      ...body,
      expectedTotalCents: preview.totalCents,
      expectedQuoteFingerprint: preview.fingerprint,
    };
    const responses = await Promise.all(
      [0, 1].map(() =>
        request(app)
          .post('/api/v1/client/family/contracts')
          .set(authHeader(clientToken))
          .send(payload)
      )
    );
    expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await prisma.riderContract.count()).toBe(1);
    expect(await prisma.invoice.count()).toBe(1);
  });

  it('interdit la reprise du calendrier dès qu’un contrat en dépend', async () => {
    await purchase();
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
          .set(authHeader(adminToken))
      ).status
    ).toBe(409);
    expect(
      (await prisma.schoolSeason.findUniqueOrThrow({ where: { id: season.id } })).publishedAt
    ).toBeTruthy();
  });

  it('crée un forfait gratuit réglé et ne laisse pas d’échéances nulles à payer', async () => {
    await prisma.seasonOffer.update({ where: { id: offers[0].id }, data: { priceCents: 0 } });
    const res = await purchase();
    expect(res.status).toBe(201);
    expect(res.body.invoice).toMatchObject({ totalCents: 0, status: 'paid' });
    expect(
      res.body.invoice.installments.every((item) => item.amountCents === 0 && item.paidAt)
    ).toBe(true);
  });

  it('encaisse chaque échéance sans recréditer de séances et solde seulement à la dernière', async () => {
    const res = await purchase();
    const full = await request(app)
      .post(`/api/v1/client/invoices/${res.body.invoice.id}/pay`)
      .set(authHeader(clientToken));
    expect(full.status).toBe(400);
    for (const [index, installment] of res.body.invoice.installments.entries()) {
      const paid = await request(app)
        .post(`/api/v1/client/invoices/${res.body.invoice.id}/installments/${installment.id}/pay`)
        .set(authHeader(clientToken));
      expect(paid.status).toBe(200);
      expect(paid.body.invoice.status).toBe(
        index === res.body.invoice.installments.length - 1 ? 'paid' : 'sent'
      );
    }
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: res.body.contracts[0].id } }))
        .remainingSessions
    ).toBe(35);
    expect(
      await prisma.invoiceInstallment.count({
        where: { invoiceId: res.body.invoice.id, paidAt: null },
      })
    ).toBe(0);
  });

  it('refuse un paiement simulé provenant d’une autre famille', async () => {
    const res = await purchase();
    const installment = res.body.invoice.installments[0];
    const denied = await request(app)
      .post(`/api/v1/client/invoices/${res.body.invoice.id}/installments/${installment.id}/pay`)
      .set(authHeader(otherToken));
    expect(denied.status).toBe(404);
    expect(
      await prisma.invoiceInstallment.count({
        where: { invoiceId: res.body.invoice.id, paidAt: { not: null } },
      })
    ).toBe(0);
  });

  it('deux règlements simulés concurrents ne paient qu’une échéance et notifient une fois', async () => {
    const res = await purchase();
    const url = `/api/v1/client/invoices/${res.body.invoice.id}/installments/${res.body.invoice.installments[0].id}/pay`;
    const responses = await Promise.all([
      request(app).post(url).set(authHeader(clientToken)),
      request(app).post(url).set(authHeader(clientToken)),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(
      await prisma.invoiceInstallment.count({
        where: { invoiceId: res.body.invoice.id, paidAt: { not: null } },
      })
    ).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'payment_confirmed' } })).toBe(1);
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: res.body.contracts[0].id } }))
        .remainingSessions
    ).toBe(35);
  });
});

describe('Frontières de confiance de la souscription', () => {
  it('ne crée ni engagements ni facture si l’adresse manque sans opposition', async () => {
    await prisma.user.updateMany({ where: { family: { id: familyId } }, data: { address: null } });
    const res = await purchase();
    expect(res.status).toBe(400);
    expect(await prisma.riderContract.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
  });
  it('refuse un cavalier étranger et ne crée aucun contrat du lot', async () => {
    const foreign = await prisma.rider.create({
      data: {
        familyId: otherFamilyId,
        firstName: 'Autre',
        lastName: 'Famille',
        birthdate: new Date('2010-01-01'),
      },
    });
    const res = await quote(
      input([
        { riderId: riders[0].id, offerId: offers[0].id, paymentCount: 10 },
        { riderId: foreign.id, offerId: offers[0].id, paymentCount: 10 },
      ])
    );
    expect(res.status).toBe(404);
    expect(await prisma.riderContract.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
  });

  it('n’expose les contrats qu’à leur famille et à l’administrateur', async () => {
    await purchase();
    expect(
      (await request(app).get('/api/v1/client/family/contracts').set(authHeader(otherToken))).body
        .contracts
    ).toEqual([]);
    expect(
      (
        await request(app)
          .get(`/api/v1/admin/families/${familyId}/contracts`)
          .set(authHeader(otherToken))
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/admin/families/${familyId}/contracts`)
          .set(authHeader(adminToken))
      ).body.contracts
    ).toHaveLength(1);
    expect((await request(app).get('/api/v1/client/family/contracts')).status).toBe(401);
  });

  it('refuse un total modifié et ignore les champs sensibles injectés', async () => {
    expect((await purchase(input(), { expectedTotalCents: 1 })).status).toBe(409);
    expect(await prisma.riderContract.count()).toBe(0);
    const res = await purchase(input(), {
      sessionCount: 9999,
      remainingSessions: 9999,
      familyId: otherFamilyId,
      totalCents: 1,
    });
    expect(res.status).toBe(201);
    expect(res.body.contracts[0].remainingSessions).toBe(35);
    expect(res.body.invoice.familyId).toBe(familyId);
    expect(res.body.invoice.totalCents).toBe(10003);
  });

  it('fait reconfirmer des droits modifiés même si le prix total reste identique', async () => {
    const body = input();
    const preview = (await quote(body)).body.quote;
    // Configuration modifiée entre deux publications ; la confirmation doit revalider le contenu.
    await prisma.seasonOffer.update({ where: { id: offers[0].id }, data: { sessionCount: 1 } });
    const res = await request(app)
      .post('/api/v1/client/family/contracts')
      .set(authHeader(clientToken))
      .send({
        ...body,
        expectedTotalCents: preview.totalCents,
        expectedQuoteFingerprint: preview.fingerprint,
      });
    expect(res.status).toBe(409);
    expect(await prisma.riderContract.count()).toBe(0);
  });

  it.each([
    [0, 1],
    [1, 3],
    [1, 10],
  ])('refuse le paiement %i / %i incompatible avec la période', async (offerIndex, count) => {
    expect(
      (
        await quote(
          input([{ riderId: riders[0].id, offerId: offers[offerIndex].id, paymentCount: count }])
        )
      ).status
    ).toBe(400);
  });

  it('refuse les doublons de cavalier avant d’accéder aux données métier', async () => {
    const selection = input().selections[0];
    expect((await quote(input([selection, selection]))).status).toBe(400);
    expect(await prisma.riderContract.count()).toBe(0);
  });

  it('refuse les brouillons, les saisons expirées et les offres inactives', async () => {
    await prisma.schoolSeason.update({ where: { id: season.id }, data: { publishedAt: null } });
    expect((await quote()).status).toBe(400);
    await prisma.schoolSeason.update({
      where: { id: season.id },
      data: { publishedAt: new Date() },
    });
    await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { active: false } });
    expect((await quote()).status).toBe(404);
    await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { active: true } });
    const expired = await makeSeason(year - 3);
    expect((await quote(input(undefined, expired.id))).status).toBe(400);
  });

  it('exporte les contrats et échéances et refuse la suppression d’un cavalier lié', async () => {
    await purchase();
    const exported = await request(app).get('/api/v1/auth/me/export').set(authHeader(clientToken));
    expect(exported.status).toBe(200);
    expect(
      exported.body.family.riders.find((rider) => rider.id === riders[0].id).contracts
    ).toHaveLength(1);
    expect(exported.body.family.invoices[0].installments).toHaveLength(10);
    expect(
      (await request(app).delete(`/api/v1/riders/${riders[0].id}`).set(authHeader(clientToken)))
        .status
    ).toBe(409);
  });
});
