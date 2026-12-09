/**
 * Tests d'intégration — Phase 5 : notifications, événements, incidents,
 * bénévolat et messagerie.
 */
import { NOTIFICATION_TYPE_VALUES } from '@equime/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import * as mailer from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { createSentInvoiceForEventRegistration } from '../services/billingService.js';
import * as billingService from '../services/billingService.js';
import { getHorse } from '../services/horseService.js';
import { lockPaymentTarget, settlePaymentTarget } from '../services/installmentService.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  createHorseWorkFixture,
  createBookingContract,
  nextSchoolCourseStart,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
  createEventFixture,
} from './coreHelpers.js';

const app = createApp();

/** Fixtures à venir : ces tests ne doivent pas expirer à une date civile fixe. */
function futureEventDates(durationHours) {
  const startAt = new Date(Date.now() + 7 * 86400000);
  startAt.setUTCHours(7, 0, 0, 0);
  return { startAt, endAt: new Date(startAt.getTime() + durationHours * 3600000) };
}

let admin;
let instructor;
let client;
let otherClient;
let adminToken;
let instructorToken;
let clientToken;
let otherClientToken;
let clientFamilyId;
let otherFamilyId;

async function resetPhase5Tables() {
  await prisma.eventRegistration.deleteMany();
  await prisma.event.deleteMany();
  await prisma.volunteerSignup.deleteMany();
  await prisma.volunteerMission.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversationParticipant.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.notificationPreference.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.discountRule.deleteMany();
  await resetCoreTables();
  await prisma.subscriptionPlan.deleteMany();
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetPhase5Tables();
  await resetAuthTables();
  await resetRateLimits();

  admin = await createUser({ email: 'admin-phase5@test.fr', role: 'admin', firstName: 'Alice' });
  instructor = await createUser({
    email: 'coach-phase5@test.fr',
    role: 'instructor',
    firstName: 'Marc',
  });
  client = await createUser({
    email: 'client-phase5@test.fr',
    role: 'client',
    firstName: 'Lina',
  });
  otherClient = await createUser({
    email: 'other-phase5@test.fr',
    role: 'client',
    firstName: 'Alex',
  });

  adminToken = await accessTokenFor(admin);
  instructorToken = await accessTokenFor(instructor);
  clientToken = await accessTokenFor(client);
  otherClientToken = await accessTokenFor(otherClient);
  clientFamilyId = await familyIdOf(client.id);
  otherFamilyId = await familyIdOf(otherClient.id);

  await prisma.subscriptionPlan.create({
    data: {
      name: 'Classique',
      description: '2 séances par semaine',
      priceCents: 8900,
      sessionsPerWeek: 2,
    },
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await resetPhase5Tables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

async function createClientRider(overrides = {}) {
  return prisma.rider.create({
    data: {
      familyId: clientFamilyId,
      firstName: 'Emma',
      lastName: 'Martin',
      birthdate: new Date('2012-01-10T00:00:00.000Z'),
      level: 'galop_3',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
      ...overrides,
    },
  });
}

describe('Cycle de vie des stages et factures', () => {
  it('annule l’inscription payante et la facture quand les coordonnées manquent', async () => {
    await prisma.user.update({ where: { id: client.id }, data: { address: null } });
    const rider = await createClientRider();
    const event = await createEventFixture({
      data: {
        title: 'Stage facturation fictif',
        type: 'stage',
        ...futureEventDates(8),
        capacity: 8,
        priceCents: 4500,
      },
    });
    const result = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(result.status).toBe(400);
    expect(await prisma.eventRegistration.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
  });
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  function refund(event, registration, body = {}, token = adminToken) {
    return request(app)
      .post(`/api/v1/events/${event.id}/registrations/${registration.id}/refund`)
      .set(authHeader(token))
      .send({ reference: 'Virement test', occurredOn: today(), confirmed: true, ...body });
  }
  async function paidCancelledStage(paidAt = new Date()) {
    const result = await stage();
    const item = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: result.registration.id },
    });
    await prisma.invoice.update({
      where: { id: item.invoiceId },
      data: {
        status: 'paid',
        paidAt,
        stripeCheckoutSessionId: 'cs_refund_test',
        stripePaymentIntentId: 'pi_refund_test',
      },
    });
    await cancel(result.event, result.registration);
    return { ...result, invoiceId: item.invoiceId };
  }

  it('consigne un remboursement intégral une seule fois et autorise ensuite une nouvelle facture', async () => {
    const { event, registration, rider, invoiceId } = await paidCancelledStage();
    const results = await Promise.all([refund(event, registration), refund(event, registration)]);
    expect(results.map((res) => res.status)).toEqual([200, 200]);
    expect(results[0].body.refund.id).toBe(results[1].body.refund.id);
    const recorded = await prisma.invoiceRefund.findUniqueOrThrow({ where: { invoiceId } });
    expect(recorded.amountCents).toBe(4500);
    expect(recorded.recordedById).toBe(admin.id);
    expect(await prisma.invoiceRefund.count()).toBe(1);
    expect((await refund(event, registration, { reference: 'Autre référence' })).status).toBe(409);
    const original = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(original.status).toBe('paid');
    expect(original.stripePaymentIntentId).toBe('pi_refund_test');
    const journal = await prisma.financialEvent.findMany({
      where: { invoiceId },
      orderBy: { sequence: 'asc' },
    });
    expect(journal.map((entry) => entry.kind)).toEqual([
      'issued',
      'stage_cancelled',
      'refund_recorded',
    ]);
    expect(journal[1]).toMatchObject({
      amountCents: null,
      after: { invoice: { status: 'paid' }, registration: { status: 'cancelled' } },
    });
    expect(journal[2]).toMatchObject({
      actorId: admin.id,
      amountCents: 4500,
      after: {
        refund: { id: recorded.id, occurredOn: recorded.occurredOn.toISOString().slice(0, 10) },
      },
    });
    const kpis = await request(app).get('/api/v1/admin/dashboard-kpis').set(authHeader(adminToken));
    expect(kpis.body.kpis).toMatchObject({
      grossRevenueCents: 4500,
      refundedCents: 4500,
      revenueCents: 0,
    });
    const res = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(res.status).toBe(201);
    const invoices = await prisma.invoice.findMany({
      where: { familyId: clientFamilyId },
      include: { refund: true },
    });
    expect(invoices).toHaveLength(2);
    expect(invoices.find((row) => row.id === invoiceId).refund.id).toBe(recorded.id);
    expect(invoices.filter((row) => row.status === 'sent')).toHaveLength(1);
  });

  it('rattache le remboursement à son mois réel même si le paiement appartient au mois précédent', async () => {
    const { event, registration } = await paidCancelledStage(new Date(Date.now() - 40 * 86400000));
    expect((await refund(event, registration)).status).toBe(200);
    const kpis = await request(app).get('/api/v1/admin/dashboard-kpis').set(authHeader(adminToken));
    expect(kpis.body.kpis).toMatchObject({
      grossRevenueCents: 0,
      refundedCents: 4500,
      revenueCents: -4500,
    });
  });

  it('réserve la consignation à l’admin et exige une confirmation, une référence et une date cohérente', async () => {
    const { event, registration } = await paidCancelledStage();
    expect((await refund(event, registration, {}, clientToken)).status).toBe(403);
    expect((await refund(event, registration, {}, instructorToken)).status).toBe(403);
    for (const body of [
      { confirmed: false },
      { reference: ' ' },
      { occurredOn: '2026-02-30' },
      { occurredOn: '2099-01-01' },
      { occurredOn: '2000-01-01' },
    ]) {
      expect((await refund(event, registration, body)).status).toBe(400);
    }
    expect(await prisma.invoiceRefund.count()).toBe(0);
  });

  it('refuse une facture impayée ou une inscription active et garde le blocage avant régularisation', async () => {
    const { event, registration, rider } = await stage();
    expect((await refund(event, registration)).status).toBe(409);
    await cancel(event, registration);
    expect((await refund(event, registration)).status).toBe(409);
    const item = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: registration.id },
    });
    await prisma.invoice.update({
      where: { id: item.invoiceId },
      data: { status: 'paid', paidAt: new Date() },
    });
    const res = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(res.status).toBe(409);
    expect(await prisma.invoiceRefund.count()).toBe(0);
  });
  it('ne divulgue que les inscriptions de la famille connectée', async () => {
    const { registration } = await stage();
    const mine = await request(app).get('/api/v1/events/mine').set(authHeader(clientToken));
    expect(mine.status).toBe(200);
    expect(mine.body.registrations.map((row) => row.id)).toEqual([registration.id]);
    const other = await request(app).get('/api/v1/events/mine').set(authHeader(otherClientToken));
    expect(other.body.registrations).toEqual([]);
    expect((await request(app).get('/api/v1/events/mine')).status).toBe(401);
  });

  it('refuse un tarif devenu différent de celui affiché sans inscrire ni facturer', async () => {
    const { event, registration, rider } = await stage();
    await cancel(event, registration);
    const response = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id, expectedPriceCents: 1200 });
    expect(response.status).toBe(409);
    expect(
      (await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })).status
    ).toBe('cancelled');
    expect(
      await prisma.invoice.count({ where: { status: 'sent', familyId: clientFamilyId } })
    ).toBe(0);
  });
  async function stage(priceCents = 4500) {
    const event = await createEventFixture({
      data: {
        title: 'Stage cycle de vie',
        type: 'stage',
        ...futureEventDates(2),
        capacity: 2,
        priceCents,
      },
    });
    const rider = await createClientRider();
    const response = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    return { event, rider, response, registration: response.body.registration };
  }
  function cancel(event, registration, token = clientToken) {
    return request(app)
      .post(`/api/v1/events/${event.id}/registrations/${registration.id}/cancel`)
      .set(authHeader(token))
      .send({});
  }

  it('annule la facture impayée et libère la charge une seule fois en concurrence', async () => {
    const horse = await prisma.horse.create({
      data: {
        name: 'Cycle',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 0,
        maxWeeklyLoadHours: 12,
      },
    });
    const { event, registration, response } = await stage();
    expect(response.status).toBe(201);
    expect(registration.horse.id).toBe(horse.id);
    const results = await Promise.all([cancel(event, registration), cancel(event, registration)]);
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    expect((await getHorse(horse.id, event.startAt)).weeklyLoadHours).toBe(0);
    const item = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: registration.id },
      include: { invoice: true },
    });
    expect(item.invoice.status).toBe('cancelled');
    expect(
      (await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })).horseId
    ).toBeNull();
  });

  it('conserve le paiement et expose le remboursement manuel après annulation', async () => {
    const { event, registration } = await stage();
    const item = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: registration.id },
    });
    const paidAt = new Date();
    await prisma.invoice.update({
      where: { id: item.invoiceId },
      data: { status: 'paid', paidAt, stripePaymentIntentId: 'pi_stage_paid' },
    });
    expect((await cancel(event, registration)).status).toBe(200);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } });
    expect(invoice.status).toBe('paid');
    expect(invoice.paidAt).toEqual(paidAt);
    expect(invoice.stripePaymentIntentId).toBe('pi_stage_paid');
    const adminList = await request(app).get('/api/v1/events/admin').set(authHeader(adminToken));
    const row = adminList.body.events.find((entry) => entry.id === event.id);
    expect(row.registeredCount).toBe(0);
    expect(row.registrations[0].status).toBe('cancelled');
    expect(row.registrations[0].invoiceItem.invoice.status).toBe('paid');
  });

  it('enregistre un paiement Stripe tardif sans réactiver l’inscription annulée', async () => {
    const { event, registration } = await stage();
    const item = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: registration.id },
    });
    await prisma.invoice.update({
      where: { id: item.invoiceId },
      data: { stripeCheckoutSessionId: 'cs_stage_late' },
    });
    await cancel(event, registration);
    const settle = () =>
      prisma.$transaction(async (tx) => {
        const payment = await lockPaymentTarget(tx, item.invoiceId, null, client.id);
        return settlePaymentTarget(tx, payment, 'pi_stage_late');
      });
    expect(await settle()).toBe(true);
    expect(await settle()).toBe(false);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } })).status).toBe(
      'paid'
    );
    expect(
      (await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })).status
    ).toBe('cancelled');
  });

  it('refuse l’annulation d’autrui et celle d’un stage commencé', async () => {
    const { event, registration } = await stage();
    expect((await cancel(event, registration, otherClientToken)).status).toBe(404);
    await prisma.event.update({
      where: { id: event.id },
      data: { startAt: new Date(Date.now() - 1000) },
    });
    expect((await cancel(event, registration)).status).toBe(409);
    expect(
      (await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })).status
    ).toBe('confirmed');
  });

  it('valide les dates fusionnées, la capacité et conserve les événements avec historique', async () => {
    const { event, registration } = await stage(0);
    const patch = (body) =>
      request(app).patch(`/api/v1/events/${event.id}`).set(authHeader(adminToken)).send(body);
    expect((await patch({ description: 'Description', location: 'Lieu' })).status).toBe(200);
    const cleared = await patch({ description: '', location: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.event.description).toBeNull();
    expect(cleared.body.event.location).toBeNull();
    expect(
      (await patch({ endAt: new Date(event.startAt.getTime() - 1000).toISOString() })).status
    ).toBe(400);
    expect((await patch({ priceCents: 1200 })).status).toBe(409);
    const rider2 = await createClientRider({ firstName: 'Lucas' });
    await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider2.id });
    expect((await patch({ capacity: 1 })).status).toBe(409);
    await cancel(event, registration);
    expect(
      (await request(app).delete(`/api/v1/events/${event.id}`).set(authHeader(adminToken))).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .patch('/api/v1/events/absent')
          .set(authHeader(adminToken))
          .send({ title: 'X' })
      ).status
    ).toBe(404);
    expect(
      (await request(app).delete('/api/v1/events/absent').set(authHeader(adminToken))).status
    ).toBe(404);
  });

  it('crée une nouvelle facture après une annulation impayée, sans réutiliser l’ancienne', async () => {
    const { event, rider, registration } = await stage();
    await cancel(event, registration);
    const response = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(response.status).toBe(201);
    const invoices = await prisma.invoice.findMany({ where: { familyId: clientFamilyId } });
    expect(invoices.map((row) => row.status).sort()).toEqual(['cancelled', 'sent']);
  });

  it('ne conserve aucune inscription lorsque la création de facture échoue', async () => {
    vi.spyOn(billingService, 'createSentInvoiceForEventRegistration').mockRejectedValueOnce(
      new Error('Indisponibilité facturation simulée')
    );
    const { event, response } = await stage();
    expect(response.status).toBe(500);
    expect(await prisma.eventRegistration.count({ where: { eventId: event.id } })).toBe(0);
    expect(await prisma.invoice.count({ where: { familyId: clientFamilyId } })).toBe(0);
  });
});

describe('Phase 5 — notifications & préférences', () => {
  it('lit, met à jour et respecte les préférences de notification par canal', async () => {
    const prefRes = await request(app)
      .get('/api/v1/notifications/preferences')
      .set(authHeader(clientToken));

    expect(prefRes.status).toBe(200);
    expect(prefRes.body.preferences.map((pref) => pref.type).sort()).toEqual(
      [...NOTIFICATION_TYPE_VALUES].sort()
    );

    const updateRes = await request(app)
      .put('/api/v1/notifications/preferences/invoice_created')
      .set(authHeader(clientToken))
      .send({ emailEnabled: false, inAppEnabled: true });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.preference.emailEnabled).toBe(false);

    const plan = await prisma.subscriptionPlan.findFirstOrThrow({ where: { name: 'Classique' } });
    await prisma.family.update({
      where: { id: clientFamilyId },
      data: { subscriptionPlanId: plan.id },
    });

    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-0500',
        totalCents: 8900,
        items: {
          create: [{ label: 'Abonnement', quantity: 1, unitCents: 8900, totalCents: 8900 }],
        },
      },
    });

    const emailSpy = vi.spyOn(mailer, 'sendTransactionalEmail').mockResolvedValue(undefined);

    const sendRes = await request(app)
      .post(`/api/v1/admin/invoices/${invoice.id}/send`)
      .set(authHeader(adminToken))
      .send({});

    expect(sendRes.status).toBe(200);
    expect(emailSpy).not.toHaveBeenCalled();

    const notificationsRes = await request(app)
      .get('/api/v1/notifications')
      .set(authHeader(clientToken));

    expect(notificationsRes.status).toBe(200);
    expect(notificationsRes.body.notifications[0].type).toBe('invoice_created');
    expect(notificationsRes.body.unreadCount).toBe(1);

    const markReadRes = await request(app)
      .post(`/api/v1/notifications/${notificationsRes.body.notifications[0].id}/read`)
      .set(authHeader(clientToken))
      .send({});

    expect(markReadRes.status).toBe(200);
    expect(markReadRes.body.notification.readAt).toBeTruthy();
  });

  it('envoie un email course_enrolled / rider_absence et gère unreadCount + read-all', async () => {
    const emailSpy = vi.spyOn(mailer, 'sendTransactionalEmail').mockResolvedValue(undefined);

    const space = await prisma.space.create({
      data: { name: 'Manège notif', type: 'indoor', capacity: 12 },
    });
    const course = await prisma.course.create({
      data: {
        title: 'Galop 3 notif',
        instructorId: instructor.id,
        spaceId: space.id,
        startAt: nextSchoolCourseStart(3),
        endAt: new Date(nextSchoolCourseStart(3).getTime() + 3600000),
        capacity: 8,
        minLevel: 'galop_1',
        maxLevel: 'galop_5',
        status: 'scheduled',
      },
    });
    const rider = await createClientRider();

    await createBookingContract(rider.id, course.startAt);

    const enrollRes = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });

    expect(enrollRes.status).toBe(201);
    expect(emailSpy).toHaveBeenCalled();
    expect(emailSpy.mock.calls[0][0].subject).toMatch(/Inscription confirmée/i);
    expect(emailSpy.mock.calls[0][0].text).toMatch(/Emma/);

    const listRes = await request(app).get('/api/v1/notifications').set(authHeader(clientToken));
    expect(listRes.status).toBe(200);
    expect(listRes.body.notifications.some((n) => n.type === 'course_enrolled')).toBe(true);
    expect(listRes.body.unreadCount).toBeGreaterThanOrEqual(1);

    const enrollmentId = enrollRes.body.enrollment.id;
    emailSpy.mockClear();

    const excuseRes = await request(app)
      .patch(`/api/v1/courses/${course.id}/enrollments/${enrollmentId}/attendance`)
      .set(authHeader(clientToken))
      .send({ attendance: 'excused' });
    expect(excuseRes.status).toBe(200);
    expect(emailSpy).toHaveBeenCalled();
    expect(emailSpy.mock.calls[0][0].subject).toMatch(/Absence signalée/i);

    const readAllRes = await request(app)
      .post('/api/v1/notifications/read-all')
      .set(authHeader(clientToken))
      .send({});
    expect(readAllRes.status).toBe(204);

    const afterReadAll = await request(app)
      .get('/api/v1/notifications')
      .set(authHeader(clientToken));
    expect(afterReadAll.body.unreadCount).toBe(0);
    expect(afterReadAll.body.notifications.every((n) => n.readAt)).toBe(true);
  });

  it('n’envoie pas d’email course_enrolled si la préférence email est désactivée', async () => {
    await request(app)
      .put('/api/v1/notifications/preferences/course_enrolled')
      .set(authHeader(clientToken))
      .send({ emailEnabled: false, inAppEnabled: true });

    const emailSpy = vi.spyOn(mailer, 'sendTransactionalEmail').mockResolvedValue(undefined);

    const space = await prisma.space.create({
      data: { name: 'Carrière notif', type: 'outdoor', capacity: 20 },
    });
    const course = await prisma.course.create({
      data: {
        title: 'Sans email',
        instructorId: instructor.id,
        spaceId: space.id,
        startAt: nextSchoolCourseStart(4),
        endAt: new Date(nextSchoolCourseStart(4).getTime() + 3600000),
        capacity: 8,
        minLevel: 'galop_1',
        maxLevel: 'galop_5',
        status: 'scheduled',
      },
    });
    const rider = await createClientRider({ firstName: 'Léa' });
    await createBookingContract(rider.id, course.startAt);

    const enrollRes = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });

    expect(enrollRes.status).toBe(201);
    expect(emailSpy).not.toHaveBeenCalled();

    const notification = await prisma.notification.findFirst({
      where: { userId: client.id, type: 'course_enrolled' },
    });
    expect(notification).not.toBeNull();
  });
});

describe('Phase 5 — événements', () => {
  it('renomme un stage sans changer ses horaires, ses ressources ni le prix facturé', async () => {
    const stage = await createEventFixture({
      data: {
        title: 'Stage payant à renommer',
        type: 'stage',
        ...futureEventDates(2),
        capacity: 4,
        priceCents: 3500,
      },
    });
    const title = 'Stage payant renommé';
    await request(app)
      .patch(`/api/v1/events/${stage.id}`)
      .set(authHeader(adminToken))
      .send({ title })
      .expect(200);
    const stored = await prisma.event.findUniqueOrThrow({ where: { id: stage.id } });
    expect(stored).toMatchObject({
      title,
      type: stage.type,
      startAt: stage.startAt,
      endAt: stage.endAt,
      instructorId: stage.instructorId,
      spaceId: stage.spaceId,
      capacity: 4,
      priceCents: 3500,
    });

    const rider = await createClientRider();
    const { body } = await request(app)
      .post(`/api/v1/events/${stage.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(201);
    const line = await prisma.invoiceItem.findUniqueOrThrow({
      where: { eventRegistrationId: body.registration.id },
      include: { invoice: true },
    });
    expect(line.invoice).toMatchObject({ familyId: clientFamilyId, totalCents: 3500 });
  });

  it('publie les événements à venir et permet une inscription client avec notification', async () => {
    const pastEvent = await createEventFixture({
      data: {
        title: 'Stage passé',
        type: 'stage',
        startAt: new Date('2026-01-10T09:00:00.000Z'),
        endAt: new Date('2026-01-10T17:00:00.000Z'),
        capacity: 8,
      },
    });
    await createEventFixture({
      data: {
        title: 'Stage été',
        description: 'Préparation Galop 4',
        type: 'stage',
        ...futureEventDates(8),
        capacity: 2,
        priceCents: 3500,
        location: 'Grand manège',
      },
    });

    const publicRes = await request(app).get('/api/v1/events');
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.events).toHaveLength(1);
    expect(publicRes.body.events[0].title).toBe('Stage été');
    expect(publicRes.body.events[0].id).not.toBe(pastEvent.id);

    const rider = await createClientRider();
    const eventId = publicRes.body.events[0].id;

    const registerRes = await request(app)
      .post(`/api/v1/events/${eventId}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.registration.status).toBe('confirmed');

    const notification = await prisma.notification.findFirst({
      where: { userId: client.id, type: 'registration_confirmed' },
    });
    expect(notification).not.toBeNull();
  });

  it('refuse les inscriptions si la capacité est atteinte', async () => {
    const event = await createEventFixture({
      data: {
        title: 'Concours interne',
        type: 'competition_internal',
        ...futureEventDates(10),
        capacity: 1,
      },
    });

    const rider = await createClientRider();
    const otherRider = await prisma.rider.create({
      data: {
        familyId: otherFamilyId,
        firstName: 'Tom',
        lastName: 'Durand',
        birthdate: new Date('2011-03-18T00:00:00.000Z'),
        level: 'galop_2',
      },
    });

    await prisma.eventRegistration.create({
      data: { eventId: event.id, riderId: otherRider.id, status: 'confirmed' },
    });

    const res = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });

    expect(res.status).toBe(409);
  });

  it('deux inscriptions simultanées pour la dernière place : une seule passe', async () => {
    const event = await createEventFixture({
      data: {
        title: 'Dernière place',
        type: 'stage',
        ...futureEventDates(10),
        capacity: 1,
      },
    });

    const rider = await createClientRider();
    const otherRider = await createClientRider({ familyId: otherFamilyId, firstName: 'Tom' });

    const [a, b] = await Promise.all([
      request(app)
        .post(`/api/v1/events/${event.id}/registrations`)
        .set(authHeader(clientToken))
        .send({ riderId: rider.id }),
      request(app)
        .post(`/api/v1/events/${event.id}/registrations`)
        .set(authHeader(otherClientToken))
        .send({ riderId: otherRider.id }),
    ]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const confirmed = await prisma.eventRegistration.count({
      where: { eventId: event.id, status: { not: 'cancelled' } },
    });
    expect(confirmed).toBe(1);
  });

  it('refuse l’inscription événement sans documents validés et autorise le force admin', async () => {
    const event = await createEventFixture({
      data: {
        title: 'Stage documents',
        type: 'stage',
        ...futureEventDates(8),
        capacity: 4,
      },
    });
    const rider = await createClientRider({
      medicalCertificateStatus: 'missing',
      licenseStatus: 'pending',
    });

    const blocked = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id, force: true });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toMatch(/certificat médical et la licence/i);

    const forced = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(adminToken))
      .send({ riderId: rider.id, force: true });
    expect(forced.status).toBe(201);
    expect(forced.body.registration.status).toBe('confirmed');
  });

  it('crée une facture envoyée à l’inscription si le stage est tarifé (Excel 12.1)', async () => {
    const event = await createEventFixture({
      data: {
        title: 'Stage Galop 4',
        type: 'stage',
        ...futureEventDates(8),
        capacity: 8,
        priceCents: 4500,
      },
    });
    const rider = await createClientRider();

    const registerRes = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(registerRes.status).toBe(201);

    const invoicesRes = await request(app)
      .get('/api/v1/client/invoices')
      .set(authHeader(clientToken));
    expect(invoicesRes.status).toBe(200);
    expect(invoicesRes.body.invoices).toHaveLength(1);
    const invoice = invoicesRes.body.invoices[0];
    expect(invoice.status).toBe('sent');
    expect(invoice.totalCents).toBe(4500);
    expect(invoice.items).toHaveLength(1);
    expect(invoice.items[0].label).toMatch(/Emma/);
    expect(invoice.items[0].label).toMatch(/Stage Galop 4/);

    const item = await prisma.invoiceItem.findUnique({
      where: { eventRegistrationId: registerRes.body.registration.id },
    });
    expect(item).not.toBeNull();
    expect(item.totalCents).toBe(4500);

    const duplicate = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(duplicate.status).toBe(409);
    expect(await prisma.invoice.count({ where: { familyId: clientFamilyId } })).toBe(1);
  });

  it('n’émet pas de facture si le prix du stage est 0', async () => {
    await prisma.user.update({ where: { id: client.id }, data: { address: null } });
    const event = await createEventFixture({
      data: {
        title: 'Porte ouverte',
        type: 'stage',
        ...futureEventDates(3),
        capacity: 20,
        priceCents: 0,
      },
    });
    const rider = await createClientRider();

    const registerRes = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(registerRes.status).toBe(201);
    expect(await prisma.invoice.count({ where: { familyId: clientFamilyId } })).toBe(0);
  });

  it('reste idempotente si la facture stage est demandée deux fois', async () => {
    const rider = await createClientRider();
    const event = await createEventFixture({
      data: {
        title: 'Stage idempotent',
        type: 'stage',
        ...futureEventDates(3),
        capacity: 4,
        priceCents: 2000,
      },
    });
    const registration = await prisma.eventRegistration.create({
      data: { eventId: event.id, riderId: rider.id, status: 'confirmed' },
    });

    const first = await createSentInvoiceForEventRegistration({
      familyId: clientFamilyId,
      registrationId: registration.id,
      riderName: 'Emma Martin',
      eventTitle: event.title,
      priceCents: event.priceCents,
      dueAt: event.startAt,
    });
    const second = await createSentInvoiceForEventRegistration({
      familyId: clientFamilyId,
      registrationId: registration.id,
      riderName: 'Emma Martin',
      eventTitle: event.title,
      priceCents: event.priceCents,
      dueAt: event.startAt,
    });

    expect(first.id).toBe(second.id);
    expect(await prisma.invoice.count({ where: { familyId: clientFamilyId } })).toBe(1);
    expect(
      await prisma.invoiceItem.count({ where: { eventRegistrationId: registration.id } })
    ).toBe(1);
  });

  it('attribue un cheval fit et calcule sa charge datée sans reprendre le compteur historique', async () => {
    const horse = await prisma.horse.create({
      data: {
        name: 'Indigo',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 1,
        maxWeeklyLoadHours: 12,
      },
    });
    const event = await createEventFixture({
      data: {
        title: 'Stage charge',
        type: 'stage',
        ...futureEventDates(2),
        capacity: 4,
      },
    });
    const rider = await createClientRider();

    const registerRes = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(registerRes.status).toBe(201);
    expect(registerRes.body.registration.horse.id).toBe(horse.id);

    const refreshed = await getHorse(horse.id, event.startAt);
    expect(refreshed.weeklyLoadHours).toBe(2);

    const adminList = await request(app).get('/api/v1/events/admin').set(authHeader(adminToken));
    expect(adminList.status).toBe(200);
    const listed = adminList.body.events.find((entry) => entry.id === event.id);
    expect(listed.registrations[0].horse.id).toBe(horse.id);
  });

  it('n’attribue pas un cheval non fit ou déjà au max de charge', async () => {
    await prisma.horse.create({
      data: {
        name: 'Repos',
        status: 'rest',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 0,
        maxWeeklyLoadHours: 12,
      },
    });
    const saturated = await prisma.horse.create({
      data: {
        name: 'Saturé',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 12,
        maxWeeklyLoadHours: 12,
      },
    });
    const event = await createEventFixture({
      data: {
        title: 'Stage saturé',
        type: 'stage',
        ...futureEventDates(2),
        capacity: 4,
      },
    });
    const rider = await createClientRider();

    await createHorseWorkFixture(saturated.id, rider.id, event.startAt, 12);

    const registerRes = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(registerRes.status).toBe(201);
    expect(registerRes.body.registration.horse).toBeNull();
    expect(await prisma.horse.findFirst({ where: { name: 'Repos' } })).toMatchObject({
      weeklyLoadHours: 0,
    });
    expect(await prisma.horse.findFirst({ where: { name: 'Saturé' } })).toMatchObject({
      weeklyLoadHours: 12,
    });
  });

  it('retire la charge à l’annulation et permet un override admin', async () => {
    const horseA = await prisma.horse.create({
      data: {
        name: 'Astre',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 0,
        maxWeeklyLoadHours: 12,
      },
    });
    const horseB = await prisma.horse.create({
      data: {
        name: 'Bella',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 0,
        maxWeeklyLoadHours: 12,
      },
    });
    const event = await createEventFixture({
      data: {
        title: 'Stage override',
        type: 'stage',
        ...futureEventDates(3),
        capacity: 4,
      },
    });
    const rider = await createClientRider();

    const registerRes = await request(app)
      .post(`/api/v1/events/${event.id}/registrations`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(registerRes.status).toBe(201);
    const registrationId = registerRes.body.registration.id;
    expect(registerRes.body.registration.horse.name).toBe('Astre');

    const overrideRes = await request(app)
      .patch(`/api/v1/events/${event.id}/registrations/${registrationId}/horse`)
      .set(authHeader(adminToken))
      .send({ horseId: horseB.id });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.registration.horse.id).toBe(horseB.id);

    const [afterA, afterB] = await Promise.all([
      getHorse(horseA.id, event.startAt),
      getHorse(horseB.id, event.startAt),
    ]);
    expect(afterA.weeklyLoadHours).toBe(0);
    expect(afterB.weeklyLoadHours).toBe(3);

    const cancelRes = await request(app)
      .post(`/api/v1/events/${event.id}/registrations/${registrationId}/cancel`)
      .set(authHeader(clientToken))
      .send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.registration.status).toBe('cancelled');
    expect(cancelRes.body.registration.horse).toBeNull();

    const afterCancel = await getHorse(horseB.id, event.startAt);
    expect(afterCancel.weeklyLoadHours).toBe(0);
  });

  it('attribue les chevaux restants via le bouton admin', async () => {
    const horse = await prisma.horse.create({
      data: {
        name: 'Jazz',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        weeklyLoadHours: 0,
        maxWeeklyLoadHours: 12,
      },
    });
    const event = await createEventFixture({
      data: {
        title: 'Stage batch',
        type: 'stage',
        ...futureEventDates(1),
        capacity: 4,
      },
    });
    const rider = await createClientRider();
    const registration = await prisma.eventRegistration.create({
      data: { eventId: event.id, riderId: rider.id, status: 'confirmed' },
    });

    const assignRes = await request(app)
      .post(`/api/v1/events/${event.id}/assign-horses`)
      .set(authHeader(adminToken))
      .send({});
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.assignments).toHaveLength(1);
    expect(assignRes.body.assignments[0].horse.id).toBe(horse.id);

    const updated = await prisma.eventRegistration.findUniqueOrThrow({
      where: { id: registration.id },
    });
    expect(updated.horseId).toBe(horse.id);
    const refreshedHorse = await getHorse(horse.id, event.startAt);
    expect(refreshedHorse.weeklyLoadHours).toBe(1);
  });
});

describe('Phase 5 — incidents', () => {
  it('vérifie le rattachement au cours et conserve la première résolution', async () => {
    const rider = await createClientRider();
    const horse = await prisma.horse.create({ data: { name: 'Monture du signalement' } });
    const otherHorse = await prisma.horse.create({ data: { name: 'Autre monture' } });
    const space = await prisma.space.create({ data: { name: 'Manège incident', type: 'indoor' } });
    const occurredAt = new Date('2026-10-12T16:10:00.000Z');
    const course = await prisma.course.create({
      data: {
        title: 'Cours du signalement',
        instructorId: admin.id,
        spaceId: space.id,
        startAt: new Date('2026-10-12T16:00:00.000Z'),
        endAt: new Date('2026-10-12T17:00:00.000Z'),
        capacity: 4,
      },
    });
    await prisma.courseEnrollment.create({
      data: { courseId: course.id, riderId: rider.id, horseId: horse.id },
    });
    const report = (horseId = horse.id) =>
      request(app).post('/api/v1/incidents').set(authHeader(instructorToken)).send({
        courseId: course.id,
        riderId: rider.id,
        horseId,
        severity: 'critical',
        description: 'Incident synthétique pendant la séance.',
        occurredAt,
      });
    await report().expect(404);
    await prisma.course.update({ where: { id: course.id }, data: { instructorId: instructor.id } });
    await report(otherHorse.id).expect(400);
    expect(await prisma.incident.count()).toBe(0);
    const created = (await report().expect(201)).body.incident;
    expect(created).toMatchObject({ courseId: course.id, riderId: rider.id, horseId: horse.id });

    const resolve = () =>
      request(app)
        .post(`/api/v1/incidents/${created.id}/resolve`)
        .set(authHeader(adminToken))
        .expect(200);
    const [first, second] = await Promise.all([resolve(), resolve()]);
    expect(first.body.incident.resolvedAt).toBeTruthy();
    expect(second.body.incident.resolvedAt).toBe(first.body.incident.resolvedAt);
    expect((await resolve()).body.incident.resolvedAt).toBe(first.body.incident.resolvedAt);
  });

  it('permet au moniteur de déclarer un incident critique puis à l’admin de le résoudre', async () => {
    const rider = await createClientRider();

    const createRes = await request(app)
      .post('/api/v1/incidents')
      .set(authHeader(instructorToken))
      .send({
        riderId: rider.id,
        severity: 'critical',
        occurredAt: '2026-10-12T16:10:00.000Z',
        description: 'Chute avec suspicion de fracture.',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.incident.status).toBe('open');

    const listRes = await request(app)
      .get('/api/v1/incidents?status=open&severity=critical')
      .set(authHeader(adminToken));

    expect(listRes.status).toBe(200);
    expect(listRes.body.incidents).toHaveLength(1);

    const resolveRes = await request(app)
      .post(`/api/v1/incidents/${createRes.body.incident.id}/resolve`)
      .set(authHeader(adminToken))
      .send({});

    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.incident.status).toBe('resolved');
    expect(resolveRes.body.incident.resolvedAt).toBeTruthy();
  });
});

describe('Phase 5 — bénévolat', () => {
  it('gère le CRUD admin et bloque les inscriptions doublons / mission complète', async () => {
    const createRes = await request(app)
      .post('/api/v1/volunteer-missions')
      .set(authHeader(adminToken))
      .send({
        title: 'Buvette concours',
        description: 'Tenue de la buvette samedi matin',
        ...futureEventDates(4),
        slots: 1,
      });

    expect(createRes.status).toBe(201);

    const missionId = createRes.body.mission.id;

    const signupRes = await request(app)
      .post(`/api/v1/volunteer-missions/${missionId}/signups`)
      .set(authHeader(clientToken))
      .send({});

    expect(signupRes.status).toBe(201);

    const duplicateRes = await request(app)
      .post(`/api/v1/volunteer-missions/${missionId}/signups`)
      .set(authHeader(clientToken))
      .send({});

    expect(duplicateRes.status).toBe(409);

    const fullRes = await request(app)
      .post(`/api/v1/volunteer-missions/${missionId}/signups`)
      .set(authHeader(otherClientToken))
      .send({});

    expect(fullRes.status).toBe(409);
  });
});

describe('Phase 5 — messagerie', () => {
  it('filtre les contacts, sécurise les conversations et marque la lecture', async () => {
    const contactsRes = await request(app)
      .get('/api/v1/messages/contacts')
      .set(authHeader(clientToken));

    expect(contactsRes.status).toBe(200);
    expect(contactsRes.body.contacts.map((contact) => contact.id)).toContain(admin.id);
    expect(contactsRes.body.contacts.map((contact) => contact.id)).toContain(instructor.id);
    expect(contactsRes.body.contacts.map((contact) => contact.id)).not.toContain(otherClient.id);

    const conversationRes = await request(app)
      .post('/api/v1/messages/conversations')
      .set(authHeader(clientToken))
      .send({ participantId: instructor.id, subject: 'Question reprise' });

    expect(conversationRes.status).toBe(201);
    const conversationId = conversationRes.body.conversation.id;

    const messageRes = await request(app)
      .post(`/api/v1/messages/conversations/${conversationId}/messages`)
      .set(authHeader(clientToken))
      .send({ body: '<script>alert("xss")</script> Bonjour coach' });

    expect(messageRes.status).toBe(201);
    expect(messageRes.body.message.body).toContain('<script>alert("xss")</script>');

    const listMessagesRes = await request(app)
      .get(`/api/v1/messages/conversations/${conversationId}/messages`)
      .set(authHeader(instructorToken));

    expect(listMessagesRes.status).toBe(200);
    expect(listMessagesRes.body.messages).toHaveLength(1);

    const forbiddenRes = await request(app)
      .get(`/api/v1/messages/conversations/${conversationId}/messages`)
      .set(authHeader(otherClientToken));

    expect(forbiddenRes.status).toBe(404);

    const readRes = await request(app)
      .post(`/api/v1/messages/conversations/${conversationId}/read`)
      .set(authHeader(instructorToken))
      .send({});

    expect(readRes.status).toBe(200);
    expect(readRes.body.participant.lastReadAt).toBeTruthy();
  });

  it('liste les contacts autorisés pour les trois rôles', async () => {
    const otherInstructor = await createUser({
      email: 'coach2-phase5@test.fr',
      role: 'instructor',
      firstName: 'Léa',
    });

    const clientContacts = await request(app)
      .get('/api/v1/messages/contacts')
      .set(authHeader(clientToken));
    expect(clientContacts.status).toBe(200);
    const clientIds = clientContacts.body.contacts.map((contact) => contact.id);
    expect(clientIds).toEqual(
      expect.arrayContaining([admin.id, instructor.id, otherInstructor.id])
    );
    expect(clientIds).not.toContain(otherClient.id);
    expect(clientIds).not.toContain(client.id);

    const instructorContacts = await request(app)
      .get('/api/v1/messages/contacts')
      .set(authHeader(instructorToken));
    expect(instructorContacts.status).toBe(200);
    const instructorIds = instructorContacts.body.contacts.map((contact) => contact.id);
    expect(instructorIds).toEqual(expect.arrayContaining([admin.id, client.id, otherClient.id]));
    expect(instructorIds).not.toContain(otherInstructor.id);
    expect(instructorIds).not.toContain(instructor.id);

    const adminContacts = await request(app)
      .get('/api/v1/messages/contacts')
      .set(authHeader(adminToken));
    expect(adminContacts.status).toBe(200);
    const adminIds = adminContacts.body.contacts.map((contact) => contact.id);
    expect(adminIds).toEqual(
      expect.arrayContaining([instructor.id, otherInstructor.id, client.id, otherClient.id])
    );
    expect(adminIds).not.toContain(admin.id);
  });

  it('refuse une conversation d’un client vers un autre client', async () => {
    const res = await request(app)
      .post('/api/v1/messages/conversations')
      .set(authHeader(clientToken))
      .send({ participantId: otherClient.id, subject: 'Non autorisé' });

    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/contact n’est pas autorisé/i);
  });

  it('réutilise une conversation, liste les messages et refuse un non-participant', async () => {
    const first = await request(app)
      .post('/api/v1/messages/conversations')
      .set(authHeader(clientToken))
      .send({ participantId: instructor.id, subject: 'Planning' });
    expect(first.status).toBe(201);
    const conversationId = first.body.conversation.id;

    const reused = await request(app)
      .post('/api/v1/messages/conversations')
      .set(authHeader(clientToken))
      .send({ participantId: instructor.id, subject: 'Autre sujet' });
    expect(reused.status).toBe(201);
    expect(reused.body.conversation.id).toBe(conversationId);

    const emptyList = await request(app)
      .get('/api/v1/messages/conversations')
      .set(authHeader(instructorToken));
    expect(emptyList.status).toBe(200);
    expect(emptyList.body.conversations).toHaveLength(1);
    expect(emptyList.body.conversations[0].lastMessage).toBeNull();
    expect(emptyList.body.conversations[0].hasUnread).toBe(false);

    const messageRes = await request(app)
      .post(`/api/v1/messages/conversations/${conversationId}/messages`)
      .set(authHeader(clientToken))
      .send({ body: 'Peut-on avancer la séance ?' });
    expect(messageRes.status).toBe(201);

    const unreadList = await request(app)
      .get('/api/v1/messages/conversations')
      .set(authHeader(instructorToken));
    expect(unreadList.body.conversations[0].hasUnread).toBe(true);
    expect(unreadList.body.conversations[0].lastMessage.body).toMatch(/avancer/);

    const ownList = await request(app)
      .get('/api/v1/messages/conversations')
      .set(authHeader(clientToken));
    expect(ownList.body.conversations[0].hasUnread).toBe(false);

    const messages = await request(app)
      .get(`/api/v1/messages/conversations/${conversationId}/messages`)
      .set(authHeader(clientToken));
    expect(messages.status).toBe(200);
    expect(messages.body.messages).toHaveLength(1);

    const readRes = await request(app)
      .post(`/api/v1/messages/conversations/${conversationId}/read`)
      .set(authHeader(instructorToken))
      .send({});
    expect(readRes.status).toBe(200);

    const afterRead = await request(app)
      .get('/api/v1/messages/conversations')
      .set(authHeader(instructorToken));
    expect(afterRead.body.conversations[0].hasUnread).toBe(false);

    const forbiddenRead = await request(app)
      .post(`/api/v1/messages/conversations/${conversationId}/read`)
      .set(authHeader(otherClientToken))
      .send({});
    expect(forbiddenRead.status).toBe(404);

    const forbiddenMessages = await request(app)
      .get(`/api/v1/messages/conversations/${conversationId}/messages`)
      .set(authHeader(otherClientToken));
    expect(forbiddenMessages.status).toBe(404);
  });
});
