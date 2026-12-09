import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { exportFinancialMovementsCsv } from '../services/financialMovementService.js';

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
  admin = await createUser({ role: 'admin', email: 'movements-admin@test.fr' });
  client = await createUser({ email: 'movements-client@test.fr' });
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
const endpoint = '/api/v1/admin/financial-movements/export';
const period = '?from=2026-10-01&to=2026-10-31';
function exportCsv(query = period) {
  return request(app)
    .get(endpoint + query)
    .set(authHeader(adminToken));
}
function invoice(number, data = {}) {
  return prisma.invoice.create({
    data: {
      familyId,
      number,
      status: 'paid',
      totalCents: 5000,
      issuedAt: new Date('2025-09-01T10:00:00Z'),
      paidAt: new Date('2026-10-10T10:00:00Z'),
      ...data,
    },
  });
}

it('exporte les vrais paiements partiels et idempotents à leur date sans recompter le forfait', async () => {
  const bill = await invoice('FORFAIT-ANCIEN', {
    status: 'sent',
    paidAt: null,
    totalCents: 6000,
    installments: {
      create: [
        { dueOn: new Date('2026-09-01'), amountCents: 1000 },
        { dueOn: new Date('2027-01-01'), amountCents: 2000 },
        { dueOn: new Date('2027-04-01'), amountCents: 3000 },
      ],
    },
  });
  const parts = await prisma.invoiceInstallment.findMany({
    where: { invoiceId: bill.id },
    orderBy: { dueOn: 'asc' },
  });
  const pay = (id) =>
    request(app)
      .post(`/api/v1/client/invoices/${bill.id}/installments/${id}/pay`)
      .set(authHeader(clientToken));
  await pay(parts[0].id).expect(200);
  await pay(parts[0].id).expect(200);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  let csv = (await exportCsv(`?from=${today}&to=${today}`).expect(200)).text;
  expect(csv).toContain(';Échéance;FORFAIT-ANCIEN;2026-09-01;;10,00;0,00;10,00');
  expect(csv.trim().split('\r\n')).toHaveLength(2);
  await pay(parts[1].id).expect(200);
  await pay(parts[2].id).expect(200);
  const journal = await prisma.financialEvent.findMany({
    where: { invoiceId: bill.id },
    orderBy: { sequence: 'asc' },
  });
  expect(
    journal.map((entry) => [entry.kind, entry.amountCents, entry.after.installment.id])
  ).toEqual(parts.map((part) => ['installment_recorded', part.amountCents, part.id]));
  expect(journal[0].after.invoice.status).not.toBe('paid');
  expect(journal.at(-1)).toMatchObject({
    before: { invoice: { paidAt: null } },
    after: { invoice: { status: 'paid', paidAt: expect.any(String) } },
  });
  csv = (await exportCsv(`?from=${today}&to=${today}`).expect(200)).text;
  expect(csv.trim().split('\r\n')).toHaveLength(4);
  expect(csv).not.toContain(';Encaissement;FORFAIT-ANCIEN;');
  expect((await prisma.invoice.findUniqueOrThrow({ where: { id: bill.id } })).status).toBe('paid');
});

it('retrouve un remboursement actuel de paiement ancien sans recréer l’encaissement', async () => {
  const bill = await invoice('STAGE-ANCIEN', { paidAt: new Date('2026-09-05T12:00:00Z') });
  await prisma.invoiceRefund.create({
    data: {
      invoiceId: bill.id,
      amountCents: 5000,
      occurredOn: new Date('2026-10-02'),
      reference: 'Virement; club',
      recordedById: admin.id,
    },
  });
  const before = await prisma.invoice.findUniqueOrThrow({ where: { id: bill.id } });
  const csv = (await exportCsv().expect(200)).text;
  expect(csv).toContain(
    '2026-10-02;Remboursement;STAGE-ANCIEN;;"Virement; club";0,00;50,00;-50,00'
  );
  expect(csv.trim().split('\r\n')).toHaveLength(2);
  expect(await prisma.invoice.findUniqueOrThrow({ where: { id: bill.id } })).toEqual(before);
});

it.each([
  ['2026-03-29', '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z'],
  ['2026-10-25', '2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z'],
])(
  'respecte les deux minuits locaux du %s malgré le changement d’heure',
  async (day, start, end) => {
    await invoice('AVANT', { paidAt: new Date(Date.parse(start) - 1) });
    await invoice('DEBUT', { paidAt: new Date(start) });
    await invoice('FIN', { paidAt: new Date(Date.parse(end) - 1) });
    await invoice('APRES', { paidAt: new Date(end) });
    const csv = (await exportCsv(`?from=${day}&to=${day}`).expect(200)).text;
    expect(csv).toContain(`${day};Encaissement;DEBUT;`);
    expect(csv).toContain(`${day};Encaissement;FIN;`);
    expect(csv).not.toContain(';AVANT;');
    expect(csv).not.toContain(';APRES;');
  }
);

it.each(['America/New_York', 'Asia/Tokyo'])(
  'reste exact avec une session PostgreSQL réglée sur %s',
  async (zone) => {
    await invoice('DEBUT', { paidAt: new Date('2026-03-28T23:00:00Z') });
    await invoice('AVANT', { paidAt: new Date('2026-03-28T22:59:59.999Z') });
    await invoice('FIN', { paidAt: new Date('2026-03-29T21:59:59.999Z') });
    await invoice('APRES', { paidAt: new Date('2026-03-29T22:00:00Z') });
    const { csv } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('TimeZone', ${zone}, true)`;
      return exportFinancialMovementsCsv({ from: '2026-03-29', to: '2026-03-29' }, tx);
    });
    expect(csv).toContain('2026-03-29;Encaissement;DEBUT;');
    expect(csv).toContain('2026-03-29;Encaissement;FIN;');
    expect(csv).not.toContain(';AVANT;');
    expect(csv).not.toContain(';APRES;');
  }
);

it('ne transforme ni brouillon, gratuité, facture impayée ou historique inconnu en encaissement', async () => {
  await invoice('BROUILLON', { status: 'draft', issuedAt: null, paidAt: null });
  await invoice('GRATUIT', { totalCents: 0 });
  await invoice('IMPAYE', { status: 'sent', paidAt: null });
  await invoice('SANS-DATE', { paidAt: null });
  const response = await exportCsv().expect(200);
  expect(response.text.trim().split('\r\n')).toHaveLength(1);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['content-type']).toContain('text/csv');
  expect(response.headers['content-disposition']).toContain('mouvements-2026-10-01-2026-10-31.csv');
});

it('exporte les références sans identité familiale et neutralise les formules de tableur', async () => {
  const bill = await invoice(' =FORMULE()', { stripePaymentIntentId: '@intent' });
  await prisma.invoiceRefund.create({
    data: {
      invoiceId: bill.id,
      amountCents: 5000,
      occurredOn: new Date('2026-10-11'),
      reference: '\t=HYPERLINK("x")\n',
      recordedById: admin.id,
    },
  });
  const csv = (await exportCsv().expect(200)).text;
  expect(csv).toContain(";' =FORMULE();");
  expect(csv).toContain(";'@intent;");
  expect(csv).toContain('"\'\t=HYPERLINK(""x"")\n"');
  expect(csv).not.toContain(client.email);
  expect(csv).not.toContain('Adresse de facturation fictive');
});

it.each([
  '',
  '?from=2026-02-30&to=2026-03-01',
  '?from=2026-10-01&to=2026-09-30',
  '?from=2025-01-01&to=2026-01-02',
  '?from[]=2026-10-01&to=2026-10-31',
  '?from=2026-10-01&to=2026-10-31&familyId=autrui',
])('refuse une période invalide ou un paramètre inattendu : %s', async (query) => {
  await exportCsv(query).expect(400);
});

it('refuse l’accès sans session, à une famille et à un moniteur', async () => {
  await request(app)
    .get(endpoint + period)
    .expect(401);
  await request(app)
    .get(endpoint + period)
    .set(authHeader(clientToken))
    .expect(403);
  const instructor = await createUser({ role: 'instructor', email: 'movements-coach@test.fr' });
  await request(app)
    .get(endpoint + period)
    .set(authHeader(await accessTokenFor(instructor)))
    .expect(403);
});

it('refuse plus de dix mille mouvements sans fournir un fichier tronqué', async () => {
  // Préparer les lignes dans PostgreSQL évite de sérialiser 10 001 objets Prisma.
  // Le test porte sur les limites réelles de l'export, pas sur createMany.
  const inserted = await prisma.$executeRaw`
    INSERT INTO invoices
      (id, "familyId", number, status, "totalCents", "issuedAt", "paidAt", "updatedAt")
    SELECT 'movement-fixture-' || n, ${familyId}, 'MASS-' || n,
      'paid'::"InvoiceStatus", 100, TIMESTAMP '2025-09-01',
      TIMESTAMP '2026-10-01 12:00:00', NOW()
    FROM generate_series(0, 10000) AS n
  `;
  expect(inserted).toBe(10001);
  const response = await exportCsv().expect(413);
  expect(response.body.error.message).toContain('réduisez');
  await prisma.invoice.delete({ where: { number: 'MASS-10000' } });
  const csv = (await exportCsv().expect(200)).text;
  expect(csv.trim().split('\r\n')).toHaveLength(10001);
});
