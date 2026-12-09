import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import {
  createInvoice,
  createSentInvoiceForEventRegistration,
} from '../services/billingService.js';

import { createUser, familyIdOf, resetAuthTables, resetCoreTables } from './coreHelpers.js';

let familyId;

beforeEach(async () => {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  const client = await createUser({ email: 'billing-concurrency@test.fr' });
  familyId = await familyIdOf(client.id);
});

afterAll(async () => {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

function manualInvoice() {
  return createInvoice({ familyId, items: [{ label: 'Stage', quantity: 1, unitCents: 8900 }] });
}

async function eventInvoiceInputs() {
  const event = await prisma.event.create({
    data: {
      title: 'Stage de test',
      type: 'stage',
      startAt: new Date('2030-04-02T08:00:00Z'),
      endAt: new Date('2030-04-02T16:00:00Z'),
      capacity: 10,
      priceCents: 8900,
    },
  });
  return Promise.all(
    ['Camille', 'Bastien'].map(async (firstName) => {
      const rider = await prisma.rider.create({
        data: { familyId, firstName, lastName: 'Test', birthdate: new Date('2010-01-01') },
      });
      const registration = await prisma.eventRegistration.create({
        data: { eventId: event.id, riderId: rider.id },
      });
      return {
        registrationId: registration.id,
        familyId,
        riderName: firstName,
        eventTitle: event.title,
        priceCents: event.priceCents,
      };
    })
  );
}

describe('Numérotation et facturation concurrentes', () => {
  it('attribue dix numéros distincts à dix créations simultanées', async () => {
    const invoices = await Promise.all(Array.from({ length: 10 }, manualInvoice));
    expect(new Set(invoices.map((invoice) => invoice.number)).size).toBe(10);
    expect(
      invoices.map((invoice) => Number(invoice.number.split('-')[2])).sort((a, b) => a - b)
    ).toEqual(Array.from({ length: 10 }, (_, index) => index + 1));
  });

  it('continue après 9999 et ignore les suffixes non numériques', async () => {
    const year = new Date().getUTCFullYear();
    await prisma.invoice.createMany({
      data: ['9999', 'DRAFT'].map((suffix) => ({ familyId, number: `FAC-${year}-${suffix}` })),
    });
    expect((await manualInvoice()).number).toBe(`FAC-${year}-10000`);
    expect((await manualInvoice()).number).toBe(`FAC-${year}-10001`);
  });

  it('facture chacune de deux inscriptions simultanées sans résultat silencieux nul', async () => {
    const inputs = await eventInvoiceInputs();
    const invoices = await Promise.all(inputs.map(createSentInvoiceForEventRegistration));
    expect(invoices.every((invoice) => invoice?.totalCents === 8900)).toBe(true);
    expect(new Set(invoices.map((invoice) => invoice?.id)).size).toBe(2);
    expect(await prisma.invoiceItem.count()).toBe(2);
  });

  it('ne facture qu’une fois une inscription traitée simultanément deux fois', async () => {
    const [input] = await eventInvoiceInputs();
    const invoices = await Promise.all([
      createSentInvoiceForEventRegistration(input),
      createSentInvoiceForEventRegistration(input),
    ]);
    expect(invoices[0]?.id).toBeTruthy();
    expect(invoices[1]?.id).toBe(invoices[0].id);
    expect(await prisma.invoice.count()).toBe(1);
    expect(await prisma.invoiceItem.count()).toBe(1);
  });
});
