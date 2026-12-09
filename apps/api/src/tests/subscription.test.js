/**
 * Tests d'intégration — souscription famille (Excel 8.2) et membres client (Excel 7.1).
 */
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

async function catalogueSeason(startYear = new Date().getUTCFullYear() + 1, published = true) {
  return prisma.schoolSeason.create({
    data: {
      name: 'Catalogue test ' + startYear,
      schoolZone: 'B',
      startOn: new Date(startYear + '-09-01'),
      endOn: new Date(startYear + 1 + '-06-30'),
      publishedAt: published ? new Date() : null,
      terms: {
        create: [
          {
            position: 1,
            startOn: new Date(startYear + '-09-01'),
            endOn: new Date(startYear + '-12-31'),
          },
          {
            position: 2,
            startOn: new Date(startYear + 1 + '-01-01'),
            endOn: new Date(startYear + 1 + '-03-31'),
          },
          {
            position: 3,
            startOn: new Date(startYear + 1 + '-04-01'),
            endOn: new Date(startYear + 1 + '-06-30'),
          },
        ],
      },
      offers: {
        create: [
          { planId: classique.id, period: 0, priceCents: 95000, sessionCount: 64 },
          { planId: decouverte.id, period: 1, priceCents: 35000, sessionCount: 12 },
        ],
      },
    },
  });
}

describe('Retrait du modèle mensuel', () => {
  it('émet une prestation gratuite comme réglée sans réclamer un paiement nul', async () => {
    const created = await request(app)
      .post('/api/v1/admin/invoices')
      .set(authHeader(adminToken))
      .send({ familyId, items: [{ label: 'Prestation offerte', quantity: 1, unitCents: 0 }] });
    expect(created.status).toBe(201);
    const sent = await request(app)
      .post('/api/v1/admin/invoices/' + created.body.invoice.id + '/send')
      .set(authHeader(adminToken));
    expect(sent.status).toBe(200);
    expect(sent.body.invoice).toMatchObject({ status: 'paid', totalCents: 0 });
    expect(sent.body.invoice.paidAt).toBe(sent.body.invoice.issuedAt);
  });

  it('sérialise deux émissions et ne notifie qu’une fois', async () => {
    const created = await request(app)
      .post('/api/v1/admin/invoices')
      .set(authHeader(adminToken))
      .send({ familyId, items: [{ label: 'Prestation', quantity: 1, unitCents: 1000 }] });
    const url = '/api/v1/admin/invoices/' + created.body.invoice.id + '/send';
    const responses = await Promise.all([
      request(app).post(url).set(authHeader(adminToken)),
      request(app).post(url).set(authHeader(adminToken)),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
    expect(await prisma.notification.count({ where: { type: 'invoice_created' } })).toBe(1);
  });

  it('une relance concurrente ne réouvre jamais une facture payée', async () => {
    const created = await request(app)
      .post('/api/v1/admin/invoices')
      .set(authHeader(adminToken))
      .send({
        familyId,
        dueAt: '2025-09-01',
        items: [{ label: 'Prestation', quantity: 1, unitCents: 1000 }],
      });
    const id = created.body.invoice.id;
    await request(app)
      .post('/api/v1/admin/invoices/' + id + '/send')
      .set(authHeader(adminToken))
      .expect(200);
    const [paid, reminder] = await Promise.all([
      request(app)
        .post('/api/v1/client/invoices/' + id + '/pay')
        .set(authHeader(clientToken)),
      request(app)
        .post('/api/v1/admin/invoices/' + id + '/remind')
        .set(authHeader(adminToken)),
    ]);
    expect(paid.status).toBe(200);
    expect([200, 400]).toContain(reminder.status);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'paid',
      paidAt: expect.any(Date),
    });
  });

  it('ne qualifie pas d’en retard une échéance future lors d’une relance manuelle', async () => {
    const created = await request(app)
      .post('/api/v1/admin/invoices')
      .set(authHeader(adminToken))
      .send({
        familyId,
        dueAt: '2090-09-01',
        items: [{ label: 'Prestation', quantity: 1, unitCents: 1000 }],
      });
    const id = created.body.invoice.id;
    await request(app)
      .post('/api/v1/admin/invoices/' + id + '/send')
      .set(authHeader(adminToken))
      .expect(200);
    const reminder = await request(app)
      .post('/api/v1/admin/invoices/' + id + '/remind')
      .set(authHeader(adminToken));
    expect(reminder.status).toBe(200);
    expect(reminder.body.invoice.status).toBe('sent');
  });

  it.each(['get', 'post'])(
    'la route familiale %s est retirée sans modifier le quota',
    async (method) => {
      const res = await request(app)
        [method]('/api/v1/client/family/subscription')
        .set(authHeader(clientToken))
        .send({ subscriptionPlanId: classique.id });
      expect(res.status).toBe(410);
      const family = await prisma.family.findUniqueOrThrow({ where: { id: familyId } });
      expect(family.sessionQuota).toBe(0);
      expect(family.subscriptionPlanId).toBeNull();
      expect(await prisma.riderContract.count()).toBe(0);
    }
  );

  it('retire le changement admin sans réinitialiser un quota historique', async () => {
    await prisma.family.update({
      where: { id: familyId },
      data: { subscriptionPlanId: decouverte.id, sessionQuota: 1 },
    });
    const res = await request(app)
      .patch('/api/v1/admin/families/' + familyId + '/subscription')
      .set(authHeader(adminToken))
      .send({ subscriptionPlanId: classique.id });
    expect(res.status).toBe(410);
    expect(await prisma.family.findUniqueOrThrow({ where: { id: familyId } })).toMatchObject({
      subscriptionPlanId: decouverte.id,
      sessionQuota: 1,
    });
  });

  it('retire la génération mensuelle même avec une ancienne formule attribuée', async () => {
    await prisma.family.update({
      where: { id: familyId },
      data: { subscriptionPlanId: classique.id },
    });
    const res = await request(app)
      .post('/api/v1/admin/invoices/generate-subscriptions')
      .set(authHeader(adminToken));
    expect(res.status).toBe(410);
    expect(await prisma.invoice.count()).toBe(0);
  });

  it('préserve les contrôles de rôle sur les routes retirées', async () => {
    expect((await request(app).post('/api/v1/client/family/subscription')).status).toBe(401);
    expect(
      (
        await request(app)
          .patch('/api/v1/admin/families/' + familyId + '/subscription')
          .set(authHeader(clientToken))
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/invoices/generate-subscriptions')
          .set(authHeader(clientToken))
      ).status
    ).toBe(403);
  });

  it('exige des lignes explicites au lieu de facturer la formule historique', async () => {
    await prisma.family.update({
      where: { id: familyId },
      data: { subscriptionPlanId: classique.id },
    });
    const res = await request(app)
      .post('/api/v1/admin/invoices')
      .set(authHeader(adminToken))
      .send({ familyId });
    expect(res.status).toBe(400);
    expect(await prisma.invoice.count()).toBe(0);
  });

  it('calcule une facture manuelle sans quotas ni réduction implicite', async () => {
    const res = await request(app)
      .post('/api/v1/admin/invoices')
      .set(authHeader(adminToken))
      .send({
        familyId,
        items: [
          { label: 'Location de matériel', quantity: 2, unitCents: 1200 },
          { label: 'Prestation ponctuelle', quantity: 1, unitCents: 300 },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.invoice).toMatchObject({ status: 'draft', totalCents: 2700 });
    expect(res.body.invoice.installments).toEqual([]);
    expect(await prisma.riderContract.count()).toBe(0);
    expect((await prisma.family.findUniqueOrThrow({ where: { id: familyId } })).sessionQuota).toBe(
      0
    );
  });

  it('refuse un total hors limite et un ancien tarif passé à la formule', async () => {
    expect(
      (
        await request(app)
          .post('/api/v1/admin/invoices')
          .set(authHeader(adminToken))
          .send({ familyId, items: [{ label: 'Trop élevé', quantity: 2, unitCents: 2147483647 }] })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/subscription-plans')
          .set(authHeader(adminToken))
          .send({ name: 'Ancien tarif', sessionsPerWeek: 1, priceCents: 4900 })
      ).status
    ).toBe(400);
    expect(await prisma.invoice.count()).toBe(0);
  });

  it('crée une formule sans prix mensuel ; le tarif reste à configurer par saison', async () => {
    const res = await request(app)
      .post('/api/v1/admin/subscription-plans')
      .set(authHeader(adminToken))
      .send({ name: 'Nouvelle formule', sessionsPerWeek: 1 });
    expect(res.status).toBe(201);
    expect(res.body.plan).not.toHaveProperty('priceCents');
    expect(
      (await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: res.body.plan.id } }))
        .priceCents
    ).toBe(0);
    expect((await request(app).get('/api/v1/public/plans')).body.plans).toEqual([]);
  });
});

describe('Catalogue saisonnier public', () => {
  it('ne publie aucun ancien prix mensuel sans offre publiée', async () => {
    const res = await request(app).get('/api/v1/public/plans');
    expect(res.status).toBe(200);
    expect(res.body.plans).toEqual([]);
  });

  it('présente les prix par cavalier, droits, dates et modes de paiement', async () => {
    const season = await catalogueSeason();
    const res = await request(app).get('/api/v1/public/plans');
    expect(res.status).toBe(200);
    expect(res.body.plans).toHaveLength(2);
    const annual = res.body.plans.find((plan) => plan.id === classique.id);
    expect(annual).not.toHaveProperty('priceCents');
    expect(annual.offers[0]).toMatchObject({
      seasonId: season.id,
      period: 0,
      priceCents: 95000,
      sessionCount: 64,
      paymentCounts: [3, 10],
    });
    expect(res.body.plans.find((plan) => plan.id === decouverte.id).offers[0]).toMatchObject({
      period: 1,
      priceCents: 35000,
      paymentCounts: [1],
    });
  });

  it('exclut les brouillons, les saisons expirées et les formules inactives', async () => {
    await catalogueSeason(undefined, false);
    await catalogueSeason(new Date().getUTCFullYear() - 3);
    expect((await request(app).get('/api/v1/public/plans')).body.plans).toEqual([]);
    await prisma.schoolSeason.updateMany({
      where: { publishedAt: null },
      data: { publishedAt: new Date() },
    });
    await prisma.subscriptionPlan.update({ where: { id: classique.id }, data: { active: false } });
    const plans = (await request(app).get('/api/v1/public/plans')).body.plans;
    expect(plans.map((plan) => plan.id)).toEqual([decouverte.id]);
  });
});

let adminToken;
let clientToken;
let clientId;
let familyId;
let classique;
let decouverte;

beforeEach(async () => {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await prisma.subscriptionPlan.deleteMany();
  await resetRateLimits();

  const admin = await createUser({ email: 'admin-abo@test.fr', role: 'admin' });
  const client = await createUser({
    email: 'client-abo@test.fr',
    role: 'client',
    firstName: 'Lina',
  });

  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  clientId = client.id;
  familyId = await familyIdOf(clientId);

  await prisma.family.update({
    where: { id: familyId },
    data: { subscriptionPlanId: null, sessionQuota: 0 },
  });

  decouverte = await prisma.subscriptionPlan.create({
    data: { name: 'Découverte', priceCents: 4900, sessionsPerWeek: 1, active: true },
  });
  classique = await prisma.subscriptionPlan.create({
    data: { name: 'Classique', priceCents: 8900, sessionsPerWeek: 2, active: true },
  });
  await prisma.subscriptionPlan.create({
    data: { name: 'Archive', priceCents: 100, sessionsPerWeek: 1, active: false },
  });
});

afterAll(async () => {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await prisma.subscriptionPlan.deleteMany();
  await prisma.$disconnect();
  redis.disconnect();
});

describe('Création et édition de membres (Excel 7.1)', () => {
  it('crée un client avec une famille vide et un quota à 0', async () => {
    const res = await request(app).post('/api/v1/admin/members').set(authHeader(adminToken)).send({
      email: 'nouveau-client@test.fr',
      password: 'MotDePasse123',
      firstName: 'Nora',
      lastName: 'Martin',
      role: 'client',
    });

    expect(res.status).toBe(201);
    expect(res.body.member.role).toBe('client');
    expect(res.body.member.sessionQuota).toBe(0);

    const family = await prisma.family.findUnique({ where: { userId: res.body.member.id } });
    expect(family).not.toBeNull();
    expect(family?.subscriptionPlanId).toBeNull();
    expect(family?.sessionQuota).toBe(0);
  });

  it('refuse de créer un administrateur via cet endpoint', async () => {
    const res = await request(app).post('/api/v1/admin/members').set(authHeader(adminToken)).send({
      email: 'intrus-admin@test.fr',
      password: 'MotDePasse123',
      firstName: 'Ada',
      lastName: 'Admin',
      role: 'admin',
    });

    expect(res.status).toBe(400);
  });

  it('met à jour le profil d’un membre sans changer le rôle', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/members/${clientId}`)
      .set(authHeader(adminToken))
      .send({ firstName: 'Lina', lastName: 'Dupont', phone: '0611223344' });

    expect(res.status).toBe(200);
    expect(res.body.member).toMatchObject({
      firstName: 'Lina',
      lastName: 'Dupont',
      phone: '0611223344',
      role: 'client',
    });
  });
});
