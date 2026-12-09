/**
 * Tests paiement Stripe Checkout + webhook (mocks — pas d’appel réseau).
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stripeMocks = vi.hoisted(() => ({
  constructEvent: vi.fn(),
  sessionsCreate: vi.fn(),
  sessionsRetrieve: vi.fn(),
}));

vi.mock('stripe', () => ({
  default: class MockStripe {
    constructor() {
      this.checkout = {
        sessions: {
          create: stripeMocks.sessionsCreate,
          retrieve: stripeMocks.sessionsRetrieve,
        },
      };
      this.webhooks = { constructEvent: stripeMocks.constructEvent };
    }
  },
}));

vi.mock('../config/env.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    env: {
      ...actual.env,
      STRIPE_SECRET_KEY: 'sk_test_51FakeKeyForVitestOnly000',
      STRIPE_WEBHOOK_SECRET: 'whsec_test_secret_for_vitest_only',
      STRIPE_CURRENCY: 'eur',
    },
    isStripeConfigured: true,
    isSimulatedPaymentAllowed: () => false,
    getPaymentConfig: () => ({ provider: 'stripe', mode: 'test' }),
  };
});

import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import * as billingService from '../services/billingService.js';
import * as paymentService from '../services/paymentService.js';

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

let clientToken;
let clientId;
let clientFamilyId;

function validSession(invoice, id = invoice.stripeCheckoutSessionId) {
  return {
    id,
    mode: 'payment',
    client_reference_id: invoice.id,
    currency: 'eur',
    amount_total: invoice.totalCents,
    livemode: false,
    metadata: { invoiceId: invoice.id, familyId: invoice.familyId },
  };
}

async function installmentInvoice() {
  return prisma.invoice.create({
    data: {
      familyId: clientFamilyId,
      number: 'FAC-INSTALLMENT-TEST',
      status: 'sent',
      totalCents: 10001,
      issuedAt: new Date(),
      dueAt: new Date('2090-09-01'),
      installments: {
        create: [
          {
            dueOn: new Date('2090-09-01'),
            amountCents: 5001,
            stripeCheckoutSessionId: 'cs_installment_1',
          },
          {
            dueOn: new Date('2091-01-01'),
            amountCents: 5000,
            stripeCheckoutSessionId: 'cs_installment_2',
          },
        ],
      },
    },
    include: { installments: { orderBy: { dueOn: 'asc' } } },
  });
}

function installmentSession(invoice, index = 0, overrides = {}) {
  const item = invoice.installments[index];
  return {
    ...validSession(invoice, item.stripeCheckoutSessionId),
    amount_total: item.amountCents,
    metadata: { invoiceId: invoice.id, familyId: invoice.familyId, installmentId: item.id },
    payment_status: 'paid',
    payment_intent: 'pi_installment_' + index,
    status: 'complete',
    ...overrides,
  };
}

function installmentUrl(invoice, index = 0, action = 'confirm-checkout') {
  return (
    '/api/v1/client/invoices/' +
    invoice.id +
    '/installments/' +
    invoice.installments[index].id +
    '/' +
    action
  );
}

async function resetPaymentTables() {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
}

beforeEach(async () => {
  stripeMocks.constructEvent.mockReset();
  stripeMocks.sessionsCreate.mockReset();
  stripeMocks.sessionsRetrieve.mockReset();
  await resetPaymentTables();
  await resetAuthTables();
  await resetRateLimits();

  const client = await createUser({
    email: 'client-pay@test.fr',
    role: 'client',
    firstName: 'Lina',
  });
  clientToken = await accessTokenFor(client);
  clientId = client.id;
  clientFamilyId = await familyIdOf(client.id);
});

afterAll(async () => {
  await resetPaymentTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

describe('Intention Stripe durable et reprise après incident SQL', () => {
  async function sent(number = 'DURABLE') {
    return prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number,
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 4900,
      },
    });
  }
  async function unresolved(invoice) {
    stripeMocks.sessionsCreate.mockRejectedValueOnce(new Error('Coupure après création distante'));
    await expect(paymentService.createInvoiceCheckoutSession(clientId, invoice.id)).rejects.toThrow(
      'Coupure'
    );
    return prisma.stripeCheckoutAttempt.findFirstOrThrow({ where: { invoiceId: invoice.id } });
  }
  function orphanSession(invoice, attempt, overrides = {}) {
    return {
      ...validSession(invoice, 'cs_durable_recovery'),
      metadata: attempt.request.params.metadata,
      payment_status: 'paid',
      payment_intent: 'pi_durable',
      status: 'complete',
      ...overrides,
    };
  }
  it('commite l’intention et ses paramètres avant le premier appel Stripe', async () => {
    const invoice = await sent();
    stripeMocks.sessionsCreate.mockImplementationOnce(async (params) => {
      const stored = await prisma.stripeCheckoutAttempt.findUniqueOrThrow({
        where: { id: params.metadata.checkoutAttemptId },
      });
      expect(stored.request.params).toEqual(params);
      expect(stored.sessionId).toBeNull();
      expect(stored.amountCents).toBe(4900);
      return { id: 'cs_durable', url: 'https://checkout.stripe.com/c/pay/cs_durable' };
    });
    await paymentService.createInvoiceCheckoutSession(clientId, invoice.id);
    expect((await prisma.stripeCheckoutAttempt.findFirstOrThrow()).sessionId).toBe('cs_durable');
  });

  it.each(['balance', 'installment'])(
    'récupère par webhook une session %s après un véritable échec SQL d’association',
    async (kind) => {
      const invoice = kind === 'balance' ? await sent() : await installmentInvoice();
      const installmentId = kind === 'installment' ? invoice.installments[0].id : null;
      if (installmentId)
        await prisma.invoiceInstallment.update({
          where: { id: installmentId },
          data: { stripeCheckoutSessionId: null },
        });
      stripeMocks.sessionsCreate.mockResolvedValueOnce({
        id: 'cs_orphan_sql',
        url: 'https://checkout.stripe.com/c/pay/cs_orphan_sql',
      });
      const table = installmentId ? 'invoice_installments' : 'invoices';
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "${table}" ADD CONSTRAINT test_checkout_link_failure CHECK ("stripeCheckoutSessionId" IS NULL) NOT VALID`
      );
      try {
        await expect(
          paymentService.createInvoiceCheckoutSession(clientId, invoice.id, installmentId)
        ).rejects.toThrow();
      } finally {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "${table}" DROP CONSTRAINT test_checkout_link_failure`
        );
      }
      const attempt = await prisma.stripeCheckoutAttempt.findFirstOrThrow({
        where: { invoiceId: invoice.id },
      });
      expect(attempt.sessionId).toBeNull();
      const session = orphanSession(invoice, attempt, {
        id: 'cs_orphan_sql',
        amount_total: attempt.amountCents,
      });
      stripeMocks.constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: { object: session },
      });
      for (let i = 0; i < 2; i++)
        await request(app)
          .post('/api/v1/webhooks/stripe')
          .set('Stripe-Signature', 'signature_entierement_simulee')
          .send('{}')
          .expect(200);
      const target = installmentId
        ? await prisma.invoiceInstallment.findUniqueOrThrow({ where: { id: installmentId } })
        : await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
      expect(target.stripeCheckoutSessionId).toBe('cs_orphan_sql');
      expect(target.paidAt).toBeInstanceOf(Date);
      expect(target.stripePaymentIntentId).toBe('pi_durable');
      expect(await prisma.notification.count({ where: { type: 'payment_confirmed' } })).toBe(1);
      expect(
        (await prisma.family.findUniqueOrThrow({ where: { id: clientFamilyId } })).sessionQuota
      ).toBe(10);
    }
  );

  it('reprend les mêmes paramètres malgré un changement d’URL de retour après une coupure', async () => {
    const invoice = await sent();
    await unresolved(invoice);
    const before = stripeMocks.sessionsCreate.mock.calls[0];
    const previous = env.APP_URL;
    env.APP_URL = 'https://nouvelle-origine.test';
    stripeMocks.sessionsCreate.mockResolvedValueOnce({
      id: 'cs_replay',
      url: 'https://checkout.stripe.com/c/pay/cs_replay',
    });
    try {
      await paymentService.createInvoiceCheckoutSession(clientId, invoice.id);
    } finally {
      env.APP_URL = previous;
    }
    expect(stripeMocks.sessionsCreate.mock.calls[1]).toEqual(before);
    expect(await prisma.stripeCheckoutAttempt.count({ where: { invoiceId: invoice.id } })).toBe(1);
  });

  it('refuse de recréer une session ambiguë après la fenêtre sûre, mais accepte la reprise vérifiée', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(attempt.createdAt.getTime() + 24 * 3600000);
    try {
      await expect(
        paymentService.createInvoiceCheckoutSession(clientId, invoice.id)
      ).rejects.toThrow('vérifiée par le club');
    } finally {
      clock.mockRestore();
    }
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledOnce();
    stripeMocks.sessionsRetrieve.mockResolvedValue(orphanSession(invoice, attempt));
    const admin = await createUser({ role: 'admin', email: 'recovery-admin@test.fr' });
    const token = await accessTokenFor(admin);
    for (let i = 0; i < 2; i++)
      await request(app)
        .post(`/api/v1/admin/checkout-attempts/${attempt.id}/recover`)
        .set(authHeader(token))
        .send({ sessionId: 'cs_durable_recovery' })
        .expect(200);
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledOnce();
    expect(await prisma.notification.count({ where: { type: 'payment_confirmed' } })).toBe(1);
    expect(
      (await request(app).get('/api/v1/admin/checkout-attempts').set(authHeader(token)).expect(200))
        .body.total
    ).toBe(0);
  });

  it.each(['missing', 'unknown', 'foreign', 'amount', 'currency'])(
    'refuse une session orpheline dont le contexte est %s',
    async (kind) => {
      const invoice = await sent();
      const attempt = await unresolved(invoice);
      const session = orphanSession(invoice, attempt);
      if (kind === 'missing') delete session.metadata.checkoutAttemptId;
      if (kind === 'unknown') session.metadata.checkoutAttemptId = 'inconnu';
      if (kind === 'foreign') {
        const other = await sent('AUTRE');
        const second = await unresolved(other);
        session.metadata.checkoutAttemptId = second.id;
      }
      if (kind === 'amount') session.amount_total += 1;
      if (kind === 'currency') session.currency = 'usd';
      await expect(
        paymentService.handleStripeWebhookEvent({
          type: 'checkout.session.completed',
          data: { object: session },
        })
      ).rejects.toThrow();
      expect(
        (await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt
      ).toBeNull();
      expect(
        (await prisma.stripeCheckoutAttempt.findUniqueOrThrow({ where: { id: attempt.id } }))
          .sessionId
      ).toBeNull();
    }
  );

  it('rend une erreur différée récupérable sans solder la facture', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const session = orphanSession(invoice, attempt, {
      payment_status: 'unpaid',
      payment_intent: null,
    });
    await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.async_payment_failed',
      data: { object: session },
    });
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.paidAt).toBeNull();
    expect(stored.stripePaymentFailedAt).toBeInstanceOf(Date);
    expect(stored.stripeCheckoutSessionId).toBe(session.id);
  });

  it('protège en SQL les paramètres et la cible de la tentative durable', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    await expect(
      prisma.stripeCheckoutAttempt.update({ where: { id: attempt.id }, data: { request: {} } })
    ).rejects.toThrow('immutable');
    await expect(
      prisma.stripeCheckoutAttempt.update({ where: { id: attempt.id }, data: { amountCents: 1 } })
    ).rejects.toThrow('immutable');
    const other = await installmentInvoice();
    await expect(
      prisma.stripeCheckoutAttempt.create({
        data: {
          ...attempt,
          id: 'invalid-target-fixture',
          installmentId: other.installments[0].id,
          targetKey: other.installments[0].id,
        },
      })
    ).rejects.toThrow('does not belong');
  });

  it('ne réémet pas une création ambiguë avec une autre clé Stripe, mais permet la lecture de la session connue', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const actor = await createUser({ role: 'admin', email: 'recovery-actor@test.fr' });
    const previous = env.STRIPE_SECRET_KEY;
    env.STRIPE_SECRET_KEY = 'sk_test_autre_cle_entierement_fictive';
    try {
      await expect(
        paymentService.createInvoiceCheckoutSession(clientId, invoice.id)
      ).rejects.toThrow('configuration Stripe a changé');
      stripeMocks.sessionsRetrieve.mockResolvedValue(orphanSession(invoice, attempt));
      await expect(
        paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actor.id)
      ).resolves.toMatchObject({ confirmed: true });
    } finally {
      env.STRIPE_SECRET_KEY = previous;
    }
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledOnce();
  });

  it('pagine vingt tentatives sans masquer le total ni exposer leurs paramètres', async () => {
    for (let i = 0; i < 21; i++) await unresolved(await sent(`PENDING-${i}`));
    const first = await paymentService.listUnlinkedCheckoutAttempts({ page: 0 });
    const second = await paymentService.listUnlinkedCheckoutAttempts({ page: 1 });
    expect(first.total).toBe(21);
    expect(first.items).toHaveLength(20);
    expect(second.items).toHaveLength(1);
    expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(21);
    expect(first.items.every((item) => !('request' in item))).toBe(true);
  });

  it('associe une session non payée sans inventer un encaissement', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const actor = await createUser({ role: 'admin', email: 'recovery-actor@test.fr' });
    stripeMocks.sessionsRetrieve.mockResolvedValue(
      orphanSession(invoice, attempt, {
        payment_status: 'unpaid',
        status: 'open',
        payment_intent: null,
      })
    );
    await expect(
      paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actor.id)
    ).resolves.toEqual({ linked: true, confirmed: false });
    expect(
      (await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt
    ).toBeNull();
    expect(await prisma.notification.count({ where: { type: 'payment_confirmed' } })).toBe(0);
    expect(await prisma.stripeCheckoutRecovery.findFirstOrThrow()).toMatchObject({
      actorId: actor.id,
      associationCreated: true,
      paymentRecorded: false,
      sessionPaid: false,
    });
  });

  it('journalise deux vérifications concurrentes sans doubler l’encaissement', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const first = await createUser({ role: 'admin', email: 'first-reviewer@test.fr' });
    const second = await createUser({ role: 'admin', email: 'second-reviewer@test.fr' });
    stripeMocks.sessionsRetrieve.mockResolvedValue(orphanSession(invoice, attempt));
    await Promise.all(
      [first.id, second.id].map((actorId) =>
        paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actorId)
      )
    );
    const history = await prisma.stripeCheckoutRecovery.findMany();
    expect(history).toHaveLength(2);
    expect(new Set(history.map((entry) => entry.actorId))).toEqual(new Set([first.id, second.id]));
    expect(history.filter((entry) => entry.paymentRecorded)).toHaveLength(1);
    expect(history.filter((entry) => entry.associationCreated)).toHaveLength(1);
    const journal = await prisma.financialEvent.findMany({
      where: { invoiceId: invoice.id },
      orderBy: { sequence: 'asc' },
    });
    expect(journal.map((entry) => [entry.kind, entry.amountCents])).toEqual([
      ['checkout_linked', null],
      ['payment_recorded', 4900],
    ]);
    const successfulActor = history.find((entry) => entry.paymentRecorded).actorId;
    expect(
      journal.every(
        (entry) => entry.source === 'stripe_recovery' && entry.actorId === successfulActor
      )
    ).toBe(true);
    expect(await prisma.notification.count({ where: { type: 'payment_confirmed' } })).toBe(1);
  });

  it('annule association et règlement si l’écriture du journal est refusée par SQL', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const actor = await createUser({ role: 'admin', email: 'journal-reviewer@test.fr' });
    stripeMocks.sessionsRetrieve.mockResolvedValue(orphanSession(invoice, attempt));
    await prisma.$executeRawUnsafe(
      'ALTER TABLE stripe_checkout_recoveries ADD CONSTRAINT test_recovery_audit_failure CHECK (false) NOT VALID'
    );
    try {
      await expect(
        paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actor.id)
      ).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE stripe_checkout_recoveries DROP CONSTRAINT test_recovery_audit_failure'
      );
    }
    expect(
      (await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidAt
    ).toBeNull();
    expect(
      (await prisma.stripeCheckoutAttempt.findUniqueOrThrow({ where: { id: attempt.id } }))
        .sessionId
    ).toBeNull();
    expect(await prisma.stripeCheckoutRecovery.count()).toBe(0);
    expect(await prisma.notification.count({ where: { type: 'payment_confirmed' } })).toBe(0);
    await paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actor.id);
    expect(await prisma.stripeCheckoutRecovery.count()).toBe(1);
  });

  it.each(['absent', 'client', 'suspendu', 'anonymise'])(
    'exige un auteur administrateur actif : %s',
    async (kind) => {
      const invoice = await sent();
      const attempt = await unresolved(invoice);
      let actorId = kind === 'client' ? clientId : undefined;
      if (['suspendu', 'anonymise'].includes(kind)) {
        const actor = await createUser({ role: 'admin', email: 'invalid-reviewer@test.fr' });
        await prisma.user.update({
          where: { id: actor.id },
          data: kind === 'suspendu' ? { banned: true } : { anonymizedAt: new Date() },
        });
        actorId = actor.id;
      }
      await expect(
        paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actorId)
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(stripeMocks.sessionsRetrieve).not.toHaveBeenCalled();
      expect(await prisma.stripeCheckoutRecovery.count()).toBe(0);
    }
  );

  it('protège le journal SQL et expose un historique paginé réservé au club', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const actor = await createUser({ role: 'admin', email: 'history-reviewer@test.fr' });
    stripeMocks.sessionsRetrieve.mockResolvedValue(orphanSession(invoice, attempt));
    await paymentService.recoverInvoiceCheckoutAttempt(attempt.id, 'cs_durable_recovery', actor.id);
    const entry = await prisma.stripeCheckoutRecovery.findFirstOrThrow();
    await expect(
      prisma.stripeCheckoutRecovery.update({
        where: { id: entry.id },
        data: { paymentRecorded: false },
      })
    ).rejects.toThrow('immutable');
    await expect(
      prisma.stripeCheckoutRecovery.create({
        data: {
          attemptId: attempt.id,
          actorId: actor.id,
          sessionId: 'cs_autre',
          sessionPaid: false,
          associationCreated: false,
          paymentRecorded: false,
        },
      })
    ).rejects.toThrow('does not match');
    await prisma.stripeCheckoutRecovery.createMany({
      data: Array.from({ length: 20 }, () => ({
        attemptId: attempt.id,
        actorId: actor.id,
        sessionId: entry.sessionId,
        sessionPaid: true,
        associationCreated: false,
        paymentRecorded: false,
      })),
    });
    const token = await accessTokenFor(actor);
    const endpoint = '/api/v1/admin/checkout-recoveries';
    await request(app).get(endpoint).expect(401);
    await request(app).get(endpoint).set(authHeader(clientToken)).expect(403);
    const first = await request(app).get(endpoint).set(authHeader(token)).expect(200);
    const second = await request(app)
      .get(endpoint + '?page=1')
      .set(authHeader(token))
      .expect(200);
    expect(first.body.total).toBe(21);
    expect(first.body.items).toHaveLength(20);
    expect(second.body.items).toHaveLength(1);
    expect(new Set([...first.body.items, ...second.body.items].map((row) => row.id)).size).toBe(21);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.items[0].actor).not.toHaveProperty('email');
    expect(first.body.items[0].attempt).not.toHaveProperty('request');
    await prisma.user.update({
      where: { id: actor.id },
      data: { anonymizedAt: new Date(), firstName: 'NOM-A-NE-PAS-PUBLIER' },
    });
    const observer = await createUser({ role: 'admin', email: 'history-observer@test.fr' });
    const hidden = await request(app)
      .get(endpoint)
      .set(authHeader(await accessTokenFor(observer)))
      .expect(200);
    expect(hidden.body.items[0].actor.firstName).toBeNull();
    expect(JSON.stringify(hidden.body)).not.toContain('NOM-A-NE-PAS-PUBLIER');
    await request(app)
      .get(endpoint + '?page=-1')
      .set(authHeader(await accessTokenFor(observer)))
      .expect(400);
    await request(app)
      .post(`/api/v1/admin/checkout-attempts/${attempt.id}/recover`)
      .set(authHeader(await accessTokenFor(observer)))
      .send({ sessionId: entry.sessionId, actorId: clientId })
      .expect(400);
  });

  it('conserve l’annulation du stage si la session orpheline est finalement encaissée', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    const rider = await prisma.rider.create({
      data: { familyId: clientFamilyId, firstName: 'Stage', lastName: 'Fictif', level: 'galop_2' },
    });
    const event = await prisma.event.create({
      data: {
        title: 'Stage annulé fictif',
        type: 'stage',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        capacity: 1,
      },
    });
    const registration = await prisma.eventRegistration.create({
      data: { riderId: rider.id, eventId: event.id, status: 'cancelled' },
    });
    await prisma.invoiceItem.create({
      data: {
        invoiceId: invoice.id,
        label: 'Stage',
        quantity: 1,
        unitCents: 4900,
        totalCents: 4900,
        eventRegistrationId: registration.id,
      },
    });
    await prisma.invoice.update({ where: { id: invoice.id }, data: { status: 'cancelled' } });
    const webhook = {
      type: 'checkout.session.completed',
      data: { object: orphanSession(invoice, attempt) },
    };
    await Promise.all([
      paymentService.handleStripeWebhookEvent(webhook),
      paymentService.handleStripeWebhookEvent(webhook),
    ]);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      'paid'
    );
    expect(
      (await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })).status
    ).toBe('cancelled');
    expect(await prisma.invoiceRefund.count()).toBe(0);
    const journal = await prisma.financialEvent.findMany({
      where: { invoiceId: invoice.id },
      orderBy: { sequence: 'asc' },
    });
    expect(journal.map((entry) => entry.kind)).toEqual(['checkout_linked', 'payment_recorded']);
    expect(journal[1]).toMatchObject({
      source: 'stripe_webhook',
      actorId: null,
      before: { invoice: { status: 'cancelled' } },
      after: { invoice: { status: 'paid' } },
    });
  });

  it('réserve la liste et la reprise au club et ne publie pas les paramètres Stripe', async () => {
    const invoice = await sent();
    const attempt = await unresolved(invoice);
    await request(app).get('/api/v1/admin/checkout-attempts').expect(401);
    await request(app)
      .get('/api/v1/admin/checkout-attempts')
      .set(authHeader(clientToken))
      .expect(403);
    const instructor = await createUser({
      role: 'instructor',
      email: 'checkout-instructor@test.fr',
    });
    const instructorToken = await accessTokenFor(instructor);
    await request(app)
      .get('/api/v1/admin/checkout-attempts')
      .set(authHeader(instructorToken))
      .expect(403);
    await request(app)
      .post(`/api/v1/admin/checkout-attempts/${attempt.id}/recover`)
      .set(authHeader(instructorToken))
      .send({ sessionId: 'cs_durable_recovery' })
      .expect(403);
    await request(app)
      .post(`/api/v1/admin/checkout-attempts/${attempt.id}/recover`)
      .set(authHeader(clientToken))
      .send({ sessionId: 'cs_durable_recovery' })
      .expect(403);
    const admin = await createUser({ role: 'admin', email: 'list-admin@test.fr' });
    const token = await accessTokenFor(admin);
    const response = await request(app)
      .get('/api/v1/admin/checkout-attempts')
      .set(authHeader(token))
      .expect(200);
    expect(response.body.items[0]).toMatchObject({
      id: attempt.id,
      amountCents: 4900,
      invoice: { number: invoice.number },
    });
    expect(response.body.items[0]).not.toHaveProperty('request');
    expect(response.body.items[0]).not.toHaveProperty('stripeAccountId');
    expect(response.headers['cache-control']).toBe('no-store');
    await request(app)
      .get('/api/v1/admin/checkout-attempts?page=-1')
      .set(authHeader(token))
      .expect(400);
    await request(app)
      .post(`/api/v1/admin/checkout-attempts/${attempt.id}/recover`)
      .set(authHeader(token))
      .send({ sessionId: 'https://externe.test' })
      .expect(400);
  });
});

describe('GET /api/v1/public/payment-config', () => {
  it('expose provider stripe en mode test', async () => {
    const res = await request(app).get('/api/v1/public/payment-config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ provider: 'stripe', mode: 'test' });
  });
});

describe('POST /api/v1/client/invoices/:id/checkout', () => {
  it('crée une session Checkout et persiste stripeCheckoutSessionId', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7001',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 4900,
        items: {
          create: [{ label: 'Abonnement', quantity: 1, unitCents: 4900, totalCents: 4900 }],
        },
      },
    });

    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_test_session_abc',
      url: 'https://checkout.stripe.com/c/pay/cs_test_session_abc',
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(201);
    expect(res.body.url).toContain('checkout.stripe.com');
    expect(res.body.sessionId).toBe('cs_test_session_abc');
    expect(res.body.mode).toBe('test');
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledOnce();

    const updated = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(updated.stripeCheckoutSessionId).toBe('cs_test_session_abc');
  });

  it('refuse le paiement simulé lorsque Stripe est configuré (410)', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7002',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1000,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1000, totalCents: 1000 }],
        },
      },
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/pay`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(410);
  });

  it('refuse checkout si facture déjà payée', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7010',
        status: 'paid',
        issuedAt: new Date(),
        paidAt: new Date(),
        totalCents: 1000,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1000, totalCents: 1000 }],
        },
      },
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(400);
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('refuse checkout si montant invalide', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7011',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 0,
      },
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(400);
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('répond 503 si Stripe ne renvoie pas d’URL', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7012',
        status: 'overdue',
        issuedAt: new Date(),
        totalCents: 2000,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 2000, totalCents: 2000 }],
        },
      },
    });

    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_test_no_url',
      url: null,
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(503);
  });

  it('réutilise la session encore ouverte au lieu d’en créer une seconde', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7017',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 2100,
        stripeCheckoutSessionId: 'cs_test_open',
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 2100, totalCents: 2100 }],
        },
      },
    });

    stripeMocks.sessionsRetrieve.mockResolvedValue({
      ...validSession(invoice),
      id: 'cs_test_open',
      status: 'open',
      url: 'https://checkout.stripe.com/c/pay/cs_test_open',
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(201);
    expect(res.body.sessionId).toBe('cs_test_open');
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('crée une nouvelle session si la précédente a expiré', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7018',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 2200,
        stripeCheckoutSessionId: 'cs_test_expired',
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 2200, totalCents: 2200 }],
        },
      },
    });

    stripeMocks.sessionsRetrieve.mockResolvedValue({
      ...validSession(invoice),
      id: 'cs_test_expired',
      status: 'expired',
      url: null,
    });
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_test_fresh',
      url: 'https://checkout.stripe.com/c/pay/cs_test_fresh',
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(201);
    expect(res.body.sessionId).toBe('cs_test_fresh');
    const updated = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(updated.stripeCheckoutSessionId).toBe('cs_test_fresh');
  });
});

describe('POST /api/v1/webhooks/stripe', () => {
  it('répond 400 si la signature est invalide', async () => {
    stripeMocks.constructEvent.mockImplementation(() => {
      throw new Error('Invalid signature');
    });

    const res = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', 't=1,v1=bad')
      .send(JSON.stringify({ type: 'checkout.session.completed' }));

    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe('BAD_REQUEST');
  });

  it('répond 400 si Stripe-Signature est absent', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ type: 'checkout.session.completed' }));

    expect(res.status).toBe(400);
    expect(stripeMocks.constructEvent).not.toHaveBeenCalled();
  });

  it('marque la facture payée une seule fois (double delivery idempotente)', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7003',
        stripeCheckoutSessionId: 'cs_test_paid',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 2500,
        items: {
          create: [{ label: 'Abonnement', quantity: 1, unitCents: 2500, totalCents: 2500 }],
        },
      },
    });

    const event = {
      id: 'evt_test_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          ...validSession(invoice),
          id: 'cs_test_paid',
          client_reference_id: invoice.id,
          metadata: { invoiceId: invoice.id, familyId: clientFamilyId },
          payment_status: 'paid',
          payment_intent: 'pi_test_intent_1',
        },
      },
    };

    stripeMocks.constructEvent.mockReturnValue(event);

    const payload = Buffer.from(JSON.stringify(event));

    const first = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', 't=1,v1=ok')
      .send(payload);

    expect(first.status).toBe(200);
    expect(first.body.handled).toBe(true);

    const second = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', 't=1,v1=ok')
      .send(payload);

    expect(second.status).toBe(200);
    expect(second.body.handled).toBe(true);

    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(paid.status).toBe('paid');
    expect(paid.stripePaymentIntentId).toBe('pi_test_intent_1');
    expect(paid.paidAt).not.toBeNull();

    const notifications = await prisma.notification.findMany({
      where: { userId: clientId, type: 'payment_confirmed' },
    });
    expect(notifications).toHaveLength(1);
  });
});

describe('POST /api/v1/client/invoices/:id/confirm-checkout', () => {
  it('marque la facture payée quand la session Stripe est paid', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7005',
        status: 'overdue',
        issuedAt: new Date(),
        totalCents: 3200,
        stripeCheckoutSessionId: 'cs_test_confirm_paid',
        items: {
          create: [{ label: 'Abonnement', quantity: 1, unitCents: 3200, totalCents: 3200 }],
        },
      },
    });

    stripeMocks.sessionsRetrieve.mockResolvedValue({
      ...validSession(invoice),
      id: 'cs_test_confirm_paid',
      payment_status: 'paid',
      payment_intent: 'pi_test_confirm_1',
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/confirm-checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.confirmed).toBe(true);
    expect(res.body.invoice.status).toBe('paid');
    expect(stripeMocks.sessionsRetrieve).toHaveBeenCalledWith(
      'cs_test_confirm_paid',
      undefined,
      undefined
    );

    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(paid.status).toBe('paid');
    expect(paid.stripePaymentIntentId).toBe('pi_test_confirm_1');
    expect(paid.paidAt).not.toBeNull();
  });

  it('no-op si la facture est déjà payée (idempotent)', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7006',
        status: 'paid',
        issuedAt: new Date(),
        paidAt: new Date(),
        totalCents: 1500,
        stripeCheckoutSessionId: 'cs_test_already_paid',
        stripePaymentIntentId: 'pi_existing',
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1500, totalCents: 1500 }],
        },
      },
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/confirm-checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.confirmed).toBe(false);
    expect(res.body.invoice.status).toBe('paid');
    expect(stripeMocks.sessionsRetrieve).not.toHaveBeenCalled();
  });

  it('refuse confirm sans session Checkout associée', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7013',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1100,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1100, totalCents: 1100 }],
        },
      },
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/confirm-checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(400);
    expect(stripeMocks.sessionsRetrieve).not.toHaveBeenCalled();
  });

  it('ne confirme pas si payment_status Stripe n’est pas paid', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7014',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1200,
        stripeCheckoutSessionId: 'cs_test_unpaid',
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1200, totalCents: 1200 }],
        },
      },
    });

    stripeMocks.sessionsRetrieve.mockResolvedValue({
      ...validSession(invoice),
      id: 'cs_test_unpaid',
      payment_status: 'unpaid',
      payment_intent: null,
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/confirm-checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.confirmed).toBe(false);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.status).toBe('sent');
  });

  it('extrait payment_intent objet lors du confirm', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7015',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1300,
        stripeCheckoutSessionId: 'cs_test_pi_obj',
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1300, totalCents: 1300 }],
        },
      },
    });

    stripeMocks.sessionsRetrieve.mockResolvedValue({
      ...validSession(invoice),
      id: 'cs_test_pi_obj',
      payment_status: 'paid',
      payment_intent: { id: 'pi_from_object' },
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/confirm-checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.confirmed).toBe(true);
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(paid.stripePaymentIntentId).toBe('pi_from_object');
  });
});

describe('handleStripeWebhookEvent (unit)', () => {
  it('ignore les types non gérés', async () => {
    const result = await paymentService.handleStripeWebhookEvent({
      type: 'customer.created',
      data: { object: {} },
    });
    expect(result.handled).toBe(false);
  });

  it('ignore un événement sans invoiceId', async () => {
    const result = await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.completed',
      data: { object: { metadata: {}, payment_intent: null } },
    });
    expect(result.handled).toBe(false);
  });

  it('ne marque pas payée une session completed au paiement différé (unpaid)', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7019',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1400,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1400, totalCents: 1400 }],
        },
      },
    });

    const result = await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_sepa',
          metadata: { invoiceId: invoice.id },
          payment_status: 'unpaid',
          payment_intent: 'pi_sepa',
        },
      },
    });

    expect(result.handled).toBe(false);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.status).toBe('sent');
  });

  it('laisse la facture due sur async_payment_failed', async () => {
    const result = await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.async_payment_failed',
      data: { object: { id: 'cs_test_sepa_failed', metadata: { invoiceId: 'inv_x' } } },
    });
    expect(result.handled).toBe(false);
  });

  it('accepte async_payment_succeeded via client_reference_id et payment_intent objet', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7016',
        stripeCheckoutSessionId: 'cs_test_async',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1800,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1800, totalCents: 1800 }],
        },
      },
    });

    const result = await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.async_payment_succeeded',
      data: {
        object: {
          ...validSession(invoice),
          payment_status: 'paid',
          client_reference_id: invoice.id,
          metadata: null,
          payment_intent: { id: 'pi_async_obj' },
        },
      },
    });

    expect(result.handled).toBe(true);
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(paid.status).toBe('paid');
    expect(paid.stripePaymentIntentId).toBe('pi_async_obj');
  });

  it('est idempotent via markInvoicePaidFromPayment', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7004',
        status: 'overdue',
        issuedAt: new Date(),
        totalCents: 990,
        items: {
          create: [{ label: 'Relance', quantity: 1, unitCents: 990, totalCents: 990 }],
        },
      },
    });

    await billingService.markInvoicePaidFromPayment(invoice.id, {
      paymentIntentId: 'pi_first',
    });
    const again = await billingService.markInvoicePaidFromPayment(invoice.id, {
      paymentIntentId: 'pi_second',
    });

    expect(again.status).toBe('paid');
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.stripePaymentIntentId).toBe('pi_first');
  });

  it('webhook et confirm simultanés : une seule notification de paiement', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number: 'FAC-2026-7020',
        status: 'sent',
        issuedAt: new Date(),
        totalCents: 1600,
        items: {
          create: [{ label: 'Stage', quantity: 1, unitCents: 1600, totalCents: 1600 }],
        },
      },
    });

    await Promise.all([
      billingService.markInvoicePaidFromPayment(invoice.id, { paymentIntentId: 'pi_race' }),
      billingService.markInvoicePaidFromPayment(invoice.id, { paymentIntentId: 'pi_race' }),
    ]);

    const notifications = await prisma.notification.findMany({
      where: { userId: clientId, type: 'payment_confirmed' },
    });
    expect(notifications).toHaveLength(1);
  });
});

describe('Stripe Connect — encaissement par le club (ADR 010)', () => {
  afterEach(() => {
    env.STRIPE_CONNECTED_ACCOUNT_ID = undefined;
    env.STRIPE_APPLICATION_FEE_BPS = 0;
  });

  async function sentInvoice(number, totalCents) {
    return prisma.invoice.create({
      data: {
        familyId: clientFamilyId,
        number,
        status: 'sent',
        issuedAt: new Date(),
        totalCents,
        items: { create: [{ label: 'Stage', quantity: 1, unitCents: totalCents, totalCents }] },
      },
    });
  }

  it('crée la session sur le compte du club, sans commission par défaut', async () => {
    env.STRIPE_CONNECTED_ACCOUNT_ID = 'acct_club_pilote';
    const invoice = await sentInvoice('FAC-2026-7101', 5000);
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_test_connect',
      url: 'https://checkout.stripe.com/c/pay/cs_test_connect',
    });

    const res = await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({});

    expect(res.status).toBe(201);
    const [params, options] = stripeMocks.sessionsCreate.mock.calls[0];
    expect(options).toEqual({
      stripeAccount: 'acct_club_pilote',
      idempotencyKey: 'equime-checkout:' + params.metadata.checkoutAttemptId + ':0',
    });
    expect(params.payment_intent_data).toBeUndefined();
  });

  it('prélève la commission configurée (250 points de base = 2,5 %)', async () => {
    env.STRIPE_CONNECTED_ACCOUNT_ID = 'acct_club_pilote';
    env.STRIPE_APPLICATION_FEE_BPS = 250;
    expect(paymentService.applicationFeeCents(5000)).toBe(125);

    const invoice = await sentInvoice('FAC-2026-7102', 5000);
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_test_fee',
      url: 'https://checkout.stripe.com/c/pay/cs_test_fee',
    });

    await request(app)
      .post(`/api/v1/client/invoices/${invoice.id}/checkout`)
      .set(authHeader(clientToken))
      .send({})
      .expect(201);

    const [params] = stripeMocks.sessionsCreate.mock.calls[0];
    expect(params.payment_intent_data).toEqual({ application_fee_amount: 125 });
  });

  it('ignore le paiement d’un autre club reçu sur l’endpoint Connect', async () => {
    env.STRIPE_CONNECTED_ACCOUNT_ID = 'acct_club_pilote';
    const invoice = await sentInvoice('FAC-2026-7103', 3000);
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { stripeCheckoutSessionId: 'cs_connect_own' },
    });
    const event = (account) => ({
      type: 'checkout.session.completed',
      account,
      data: {
        object: {
          ...validSession(invoice, 'cs_connect_own'),
          metadata: { invoiceId: invoice.id },
          payment_status: 'paid',
          payment_intent: 'pi_x',
        },
      },
    });

    const foreign = await paymentService.handleStripeWebhookEvent(event('acct_autre_club'));
    expect(foreign.handled).toBe(false);
    const untouched = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(untouched.status).toBe('sent');

    const own = await paymentService.handleStripeWebhookEvent(event('acct_club_pilote'));
    expect(own.handled).toBe(true);
  });

  it('sans Connect, ignore les événements d’un compte connecté', async () => {
    const result = await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.completed',
      account: 'acct_quelconque',
      data: { object: { metadata: { invoiceId: 'inv_x' }, payment_status: 'paid' } },
    });
    expect(result.handled).toBe(false);
  });
});

describe('Échéances : isolation, montant et concurrence', () => {
  it('encaisse seulement la cible, puis solde la facture à la dernière échéance', async () => {
    const invoice = await installmentInvoice();
    for (let index = 0; index < 2; index += 1) {
      stripeMocks.sessionsRetrieve.mockResolvedValue(installmentSession(invoice, index));
      const paid = await request(app)
        .post(installmentUrl(invoice, index))
        .set(authHeader(clientToken));
      expect(paid.status).toBe(200);
      expect(paid.body.invoice.status).toBe(index === 0 ? 'sent' : 'paid');
      expect(paid.body.invoice.installments.filter((item) => item.paidAt)).toHaveLength(index + 1);
      if (index === 0) expect(paid.body.invoice.dueAt).toContain('2091-01-01');
    }
    expect(
      await prisma.notification.count({ where: { userId: clientId, type: 'payment_confirmed' } })
    ).toBe(2);
    expect(
      (await prisma.family.findUniqueOrThrow({ where: { id: clientFamilyId } })).sessionQuota
    ).toBe(10);
  });

  it('webhook et confirmation concurrents encaissent une seule fois la même échéance', async () => {
    const invoice = await installmentInvoice();
    const session = installmentSession(invoice);
    stripeMocks.sessionsRetrieve.mockResolvedValue(session);
    await Promise.all([
      paymentService.confirmInvoiceCheckout(clientId, invoice.id, invoice.installments[0].id),
      paymentService.handleStripeWebhookEvent({
        type: 'checkout.session.completed',
        data: { object: session },
      }),
    ]);
    expect(
      await prisma.invoiceInstallment.count({
        where: { invoiceId: invoice.id, paidAt: { not: null } },
      })
    ).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: clientId, type: 'payment_confirmed' } })
    ).toBe(1);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      'sent'
    );
  });

  it.each([
    ['montant', { amount_total: 10001 }],
    ['devise', { currency: 'usd' }],
    ['mode', { mode: 'subscription' }],
    ['environnement', { livemode: true }],
    ['session', { id: 'cs_foreign' }],
    ['référence', { client_reference_id: 'foreign' }],
    ['famille', { metadata: { familyId: 'foreign' } }],
    ['échéance', { metadata: { installmentId: 'foreign' } }],
    ['intent manquant', { payment_intent: null }],
  ])('rejette une confirmation dont %s ne correspond pas', async (_label, overrides) => {
    const invoice = await installmentInvoice();
    stripeMocks.sessionsRetrieve.mockResolvedValue(installmentSession(invoice, 0, overrides));
    const response = await request(app).post(installmentUrl(invoice)).set(authHeader(clientToken));
    expect(response.status).toBe(400);
    expect(
      await prisma.invoiceInstallment.count({
        where: { invoiceId: invoice.id, paidAt: { not: null } },
      })
    ).toBe(0);
  });

  it('un webhook signé au mauvais montant ne peut pas solder une échéance', async () => {
    const invoice = await installmentInvoice();
    stripeMocks.constructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      data: { object: installmentSession(invoice, 0, { amount_total: 1 }) },
    });
    const response = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('Stripe-Signature', 'fake_valid_mock')
      .send({});
    expect(response.status).toBe(400);
    expect(
      await prisma.invoiceInstallment.count({
        where: { invoiceId: invoice.id, paidAt: { not: null } },
      })
    ).toBe(0);
  });

  it('refuse les routes globales pour une facture avec échéancier', async () => {
    const invoice = await installmentInvoice();
    for (const action of ['checkout', 'confirm-checkout']) {
      const response = await request(app)
        .post('/api/v1/client/invoices/' + invoice.id + '/' + action)
        .set(authHeader(clientToken));
      expect(response.status).toBe(400);
    }
    await expect(billingService.markInvoicePaidFromPayment(invoice.id)).rejects.toThrow(
      'échéancier'
    );
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('refuse l’échéance d’une autre famille ou d’une autre facture', async () => {
    const invoice = await installmentInvoice();
    const other = await createUser({ email: 'foreign-installment@test.fr', role: 'client' });
    const token = await accessTokenFor(other);
    for (const action of ['checkout', 'confirm-checkout']) {
      expect(
        (
          await request(app)
            .post(installmentUrl(invoice, 0, action))
            .set(authHeader(token))
        ).status
      ).toBe(404);
    }
    const wrongTarget = '/api/v1/client/invoices/' + invoice.id + '/installments/foreign/checkout';
    expect((await request(app).post(wrongTarget).set(authHeader(clientToken))).status).toBe(404);
    expect(stripeMocks.sessionsRetrieve).not.toHaveBeenCalled();
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('sérialise deux créations Checkout et réutilise la session unique', async () => {
    const invoice = await installmentInvoice();
    await prisma.invoiceInstallment.update({
      where: { id: invoice.installments[0].id },
      data: { stripeCheckoutSessionId: null },
    });
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_new',
      url: 'https://checkout.stripe.com/c/pay/cs_new',
    });
    stripeMocks.sessionsRetrieve.mockResolvedValue(
      installmentSession(invoice, 0, {
        id: 'cs_new',
        status: 'open',
        payment_status: 'unpaid',
        url: 'https://checkout.stripe.com/c/pay/cs_new',
      })
    );
    const results = await Promise.all([
      paymentService.createInvoiceCheckoutSession(clientId, invoice.id, invoice.installments[0].id),
      paymentService.createInvoiceCheckoutSession(clientId, invoice.id, invoice.installments[0].id),
    ]);
    expect(results.map((item) => item.sessionId)).toEqual(['cs_new', 'cs_new']);
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledOnce();
    const [params, options] = stripeMocks.sessionsCreate.mock.calls[0];
    expect(params.line_items[0].price_data.unit_amount).toBe(5001);
    expect(params.metadata.installmentId).toBe(invoice.installments[0].id);
    expect(params.success_url).toContain('&installment=' + invoice.installments[0].id);
    expect(options.idempotencyKey).toBe(
      'equime-checkout:' + params.metadata.checkoutAttemptId + ':0'
    );
  });

  it('ne crée pas un deuxième Checkout pendant un paiement différé', async () => {
    const invoice = await installmentInvoice();
    stripeMocks.sessionsRetrieve.mockResolvedValue(
      installmentSession(invoice, 0, { payment_status: 'unpaid' })
    );
    expect(
      (
        await request(app)
          .post(installmentUrl(invoice, 0, 'checkout'))
          .set(authHeader(clientToken))
      ).status
    ).toBe(409);
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('permet une nouvelle tentative après un échec différé vérifié', async () => {
    const invoice = await installmentInvoice();
    const failed = installmentSession(invoice, 0, { payment_status: 'unpaid' });
    await paymentService.handleStripeWebhookEvent({
      type: 'checkout.session.async_payment_failed',
      data: { object: failed },
    });
    stripeMocks.sessionsRetrieve.mockResolvedValue(failed);
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_retry',
      url: 'https://checkout.stripe.com/c/pay/cs_retry',
    });
    await paymentService.createInvoiceCheckoutSession(
      clientId,
      invoice.id,
      invoice.installments[0].id
    );
    const stored = await prisma.invoiceInstallment.findUniqueOrThrow({
      where: { id: invoice.installments[0].id },
    });
    expect(stored.checkoutGeneration).toBe(1);
    expect(stored.stripePaymentFailedAt).toBeNull();
    expect(stripeMocks.sessionsCreate.mock.calls[0][1].idempotencyKey).toContain(':1');
  });

  it('garde la même clé de reprise si la création distante échoue', async () => {
    const invoice = await installmentInvoice();
    await prisma.invoiceInstallment.update({
      where: { id: invoice.installments[0].id },
      data: { stripeCheckoutSessionId: null },
    });
    stripeMocks.sessionsCreate
      .mockRejectedValueOnce(new Error('Timeout après réception distante'))
      .mockResolvedValueOnce({
        id: 'cs_recovered',
        url: 'https://checkout.stripe.com/c/pay/cs_recovered',
      });
    await expect(
      paymentService.createInvoiceCheckoutSession(clientId, invoice.id, invoice.installments[0].id)
    ).rejects.toThrow('Timeout');
    await paymentService.createInvoiceCheckoutSession(
      clientId,
      invoice.id,
      invoice.installments[0].id
    );
    expect(stripeMocks.sessionsCreate.mock.calls[0][1].idempotencyKey).toBe(
      stripeMocks.sessionsCreate.mock.calls[1][1].idempotencyKey
    );
  });
});
