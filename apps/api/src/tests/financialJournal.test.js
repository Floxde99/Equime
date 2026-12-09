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
let admin, client, adminToken, clientToken, familyId;

beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  admin = await createUser({ role: 'admin', firstName: 'Gestion', lastName: 'Club' });
  client = await createUser({ firstName: 'Profil', lastName: 'Famille' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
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
    data: { familyId, number: 'JOURNAL-TEST', totalCents: 0, ...data },
  });
}

function history(id, { token = adminToken, before } = {}) {
  const req = request(app).get(`/api/v1/admin/invoices/${id}/history`).set(authHeader(token));
  return before === undefined ? req : req.query({ before });
}

it('trace une émission gratuite sans encaissement et masque un auteur anonymisé', async () => {
  const bill = await invoice();
  const send = () =>
    request(app).post(`/api/v1/admin/invoices/${bill.id}/send`).set(authHeader(adminToken));
  const responses = await Promise.all([send(), send()]);
  expect(responses.map((res) => res.status).sort()).toEqual([200, 400]);

  const { body, headers } = await history(bill.id).expect(200);
  expect(headers['cache-control']).toBe('no-store');
  expect(body.items).toHaveLength(1);
  expect(body.items[0]).toMatchObject({
    kind: 'issued',
    source: 'staff',
    actor: 'Gestion Club',
    amountCents: null,
    before: { invoice: { status: 'draft', issuedAt: null } },
    after: { invoice: { status: 'paid', totalCents: 0, paidAt: expect.any(String) } },
  });
  expect(body.items[0]).not.toHaveProperty('actorId');
  expect(JSON.stringify(body)).not.toMatch(/billingIdentity|Adresse de facturation|Profil Famille/);
  await history(bill.id, { token: clientToken }).expect(403);
  await request(app).get(`/api/v1/admin/invoices/${bill.id}/history`).expect(401);

  const viewer = await createUser({ role: 'admin', email: 'journal-viewer@test.fr' });
  const viewerToken = await accessTokenFor(viewer);
  await prisma.user.update({ where: { id: admin.id }, data: { anonymizedAt: new Date() } });
  const masked = (await history(bill.id, { token: viewerToken }).expect(200)).body;
  expect(masked.items[0].actor).toBe('Compte anonymisé ou indisponible');
  expect(JSON.stringify(masked)).not.toContain('Gestion Club');
});

it('annule le règlement quand le journal refuse l’écriture puis enregistre un seul rejeu', async () => {
  const bill = await invoice({ status: 'sent', issuedAt: new Date(), totalCents: 4500 });
  const pay = () =>
    request(app).post(`/api/v1/client/invoices/${bill.id}/pay`).set(authHeader(clientToken));
  await prisma.$executeRaw`ALTER TABLE "financial_events" ADD CONSTRAINT test_financial_journal_failure CHECK (false) NOT VALID`;
  try {
    await pay().expect(500);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: bill.id } })).toMatchObject({
      status: 'sent',
      paidAt: null,
    });
    expect(await prisma.financialEvent.count({ where: { invoiceId: bill.id } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: client.id } })).toBe(0);
  } finally {
    await prisma.$executeRaw`ALTER TABLE "financial_events" DROP CONSTRAINT test_financial_journal_failure`;
  }

  const responses = await Promise.all([pay(), pay()]);
  expect(responses.map((res) => res.status)).toEqual([200, 200]);
  const { body } = await history(bill.id).expect(200);
  expect(body.items).toHaveLength(1);
  expect(body.items[0]).toMatchObject({
    kind: 'payment_recorded',
    source: 'simulation',
    amountCents: 4500,
    before: { invoice: { status: 'sent', paidAt: null } },
    after: { invoice: { status: 'paid', paidAt: expect.any(String) } },
  });
});

it('borne le curseur par facture et refuse les modifications, suppressions et vidages SQL', async () => {
  const bill = await invoice();
  const other = await invoice({ number: 'AUTRE-JOURNAL' });
  const row = (invoiceId) => ({
    invoiceId,
    kind: 'issued',
    source: 'system',
    after: { invoice: { status: 'sent' } },
  });
  await prisma.financialEvent.createMany({
    data: [...Array.from({ length: 21 }, () => row(bill.id)), row(other.id)],
  });
  const first = (await history(bill.id).expect(200)).body;
  expect(first.items).toHaveLength(20);
  expect(first.nextCursor).toBe(first.items.at(-1).sequence);
  await prisma.financialEvent.create({ data: row(bill.id) });
  const next = (await history(bill.id, { before: first.nextCursor }).expect(200)).body;
  expect(next.items).toHaveLength(1);
  expect(BigInt(next.items[0].sequence)).toBeLessThan(BigInt(first.nextCursor));
  expect(next.nextCursor).toBeNull();
  expect((await history(other.id).expect(200)).body.items).toHaveLength(1);
  await history(bill.id, { before: '9223372036854775808' }).expect(400);
  await history('facture-inconnue').expect(404);

  await expect(
    prisma.$executeRaw`UPDATE "financial_events" SET "actorId" = NULL WHERE "invoiceId" = ${bill.id}`
  ).rejects.toThrow(/append-only/);
  await expect(
    prisma.$executeRaw`DELETE FROM "financial_events" WHERE "invoiceId" = ${bill.id}`
  ).rejects.toThrow(/append-only/);
  await expect(prisma.$executeRaw`TRUNCATE TABLE "financial_events"`).rejects.toThrow(
    /append-only/
  );
  expect(await prisma.financialEvent.count({ where: { invoiceId: bill.id } })).toBe(22);
});
