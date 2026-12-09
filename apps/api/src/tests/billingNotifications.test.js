import { afterAll, beforeEach, expect, it, vi } from 'vitest';

import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { anonymizeAccount } from '../services/authService.js';
import {
  processPendingBillingEmails,
  purgeExpiredBillingEmails,
} from '../services/billingNotifications.js';
import {
  markInvoicePaidFromPayment,
  remindInvoice,
  sendInvoice,
} from '../services/billingService.js';

import { createUser, familyIdOf, resetAuthTables, resetCoreTables } from './coreHelpers.js';

let client, familyId;

beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  client = await createUser({ firstName: 'Client <test>' });
  familyId = await familyIdOf(client.id);
});

afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

function invoice(data = {}) {
  return prisma.invoice.create({
    data: { familyId, number: 'AVIS-TEST', totalCents: 4500, ...data },
  });
}

it('annule le règlement et la cloche si la file refuse l’écriture, puis enregistre un seul rejeu', async () => {
  const bill = await invoice({ status: 'sent' });
  const pay = () => markInvoicePaidFromPayment(bill.id);
  await prisma.$executeRaw`ALTER TABLE "billing_emails" ADD CONSTRAINT test_billing_email_failure CHECK (false) NOT VALID`;
  try {
    await expect(pay()).rejects.toThrow();
    expect(await prisma.invoice.findUnique({ where: { id: bill.id } })).toMatchObject({
      status: 'sent',
      paidAt: null,
    });
    expect(await prisma.notification.count({ where: { userId: client.id } })).toBe(0);
    expect(await prisma.financialEvent.count({ where: { invoiceId: bill.id } })).toBe(0);
  } finally {
    await prisma.$executeRaw`ALTER TABLE "billing_emails" DROP CONSTRAINT test_billing_email_failure`;
  }
  await Promise.all([pay(), pay()]);
  expect(await prisma.notification.count({ where: { userId: client.id } })).toBe(1);
  expect(await prisma.billingEmail.count({ where: { invoiceId: bill.id } })).toBe(1);
  expect(await prisma.financialEvent.count({ where: { invoiceId: bill.id } })).toBe(1);
});

it('reprend un refus du fournisseur sans doubler la cloche et échappe le nom dans le HTML', async () => {
  const bill = await invoice();
  await sendInvoice(bill.id);
  const send = vi
    .fn()
    .mockRejectedValueOnce(new Error('panne simulée'))
    .mockResolvedValue(undefined);
  const started = new Date(Date.now() + 1000);
  await processPendingBillingEmails({ now: () => started, send });
  expect(await prisma.billingEmail.findFirstOrThrow()).toMatchObject({
    attempts: 1,
    nextAttemptAt: new Date(started.getTime() + 30_000),
    failedAt: null,
  });
  await processPendingBillingEmails({ now: () => started, send });
  expect(send).toHaveBeenCalledOnce();
  await processPendingBillingEmails({ now: () => new Date(started.getTime() + 30_000), send });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][0]).toMatchObject({
    to: client.email,
    subject: expect.stringContaining(bill.number),
    html: expect.stringContaining('Client &lt;test&gt;'),
  });
  expect(await prisma.billingEmail.count()).toBe(0);
  expect(await prisma.notification.count({ where: { userId: client.id } })).toBe(1);
});

it('une deuxième instance ne prend pas un avis déjà en cours de transmission', async () => {
  await sendInvoice((await invoice()).id);
  const send = vi.fn().mockResolvedValue(undefined);
  await Promise.all([processPendingBillingEmails({ send }), processPendingBillingEmails({ send })]);
  expect(send).toHaveBeenCalledOnce();
  expect(await prisma.billingEmail.count()).toBe(0);
});

it('reprend la réservation de l’avis après l’expiration du délai d’un processus arrêté', async () => {
  await sendInvoice((await invoice()).id);
  const nextAttemptAt = new Date(Date.now() + 120_000);
  await prisma.billingEmail.updateMany({ data: { attempts: 1, nextAttemptAt } });
  const send = vi.fn().mockResolvedValue(undefined);
  await processPendingBillingEmails({ send });
  expect(send).not.toHaveBeenCalled();
  await processPendingBillingEmails({ now: () => nextAttemptAt, send });
  expect(send).toHaveBeenCalledOnce();
  expect(await prisma.billingEmail.count()).toBe(0);
});

it('relit les préférences et ne transmet pas une relance après règlement', async () => {
  const bill = await invoice();
  await sendInvoice(bill.id);
  await remindInvoice(bill.id);
  await markInvoicePaidFromPayment(bill.id);
  await prisma.notificationPreference.create({
    data: { userId: client.id, type: 'invoice_created', emailEnabled: false, inAppEnabled: true },
  });
  const send = vi.fn().mockResolvedValue(undefined);
  await processPendingBillingEmails({ send });
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0].subject).toContain('Paiement confirmé');
  expect(await prisma.billingEmail.count()).toBe(0);
});

it('retire les demandes lors de l’anonymisation et conserve la facture', async () => {
  const bill = await invoice();
  await sendInvoice(bill.id);
  await anonymizeAccount(client.id);
  const send = vi.fn();
  await processPendingBillingEmails({ send });
  expect(send).not.toHaveBeenCalled();
  expect(await prisma.notification.count({ where: { userId: client.id } })).toBe(0);
  expect(await prisma.billingEmail.count()).toBe(0);
  expect(await prisma.invoice.count({ where: { id: bill.id } })).toBe(1);
});

it('clôt une demande à la huitième panne puis purge les anciennes demandes', async () => {
  await sendInvoice((await invoice()).id);
  const email = await prisma.billingEmail.findFirstOrThrow();
  await prisma.billingEmail.update({ where: { id: email.id }, data: { attempts: 7 } });
  const send = vi.fn().mockRejectedValue(new Error('panne simulée'));
  await processPendingBillingEmails({ send });
  await processPendingBillingEmails({ send });
  expect(send).toHaveBeenCalledOnce();
  expect(await prisma.billingEmail.findUniqueOrThrow({ where: { id: email.id } })).toMatchObject({
    attempts: 8,
    failedAt: expect.any(Date),
  });
  await prisma.billingEmail.update({ where: { id: email.id }, data: { createdAt: new Date(0) } });
  await purgeExpiredBillingEmails();
  expect(await prisma.billingEmail.count()).toBe(0);
});
