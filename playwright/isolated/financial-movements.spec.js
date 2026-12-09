import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import process from 'node:process';

import { expect, test } from '@playwright/test';
import { Redis } from 'ioredis';

if (
  process.env.DATABASE_URL !==
    'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' ||
  process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1'
)
  throw new Error('Base et Redis isolés exigés');
const { prisma } = await import('../../apps/api/src/lib/prisma.js');
const { hashPassword } = await import('../../apps/api/src/lib/passwords.js');
const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
let fixture;
test.beforeAll(async ({ request }) => {
  const tag = randomUUID();
  const passwordHash = await hashPassword('MotDePasse123');
  const users = [];
  for (const role of ['admin', 'client'])
    users.push(
      await prisma.user.create({
        data: {
          role,
          passwordHash,
          firstName: 'Export',
          lastName: 'Fictif',
          email: `${role}-mouvements-${tag}@browser-test.local`,
        },
      })
    );
  const family = await prisma.family.create({ data: { userId: users[1].id } });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  const firstDay = `${today.slice(0, 7)}-01`;
  const oldDate = new Date(Date.parse(firstDay) - 86400000);
  const bill = await prisma.invoice.create({
    data: {
      familyId: family.id,
      number: `FORFAIT-${tag}`,
      status: 'sent',
      totalCents: 3000,
      issuedAt: oldDate,
      installments: {
        create: [
          { dueOn: oldDate, amountCents: 1000 },
          { dueOn: new Date(Date.parse(firstDay) + 50 * 86400000), amountCents: 2000 },
        ],
      },
    },
    include: { installments: { orderBy: { dueOn: 'asc' } } },
  });
  const refunded = await prisma.invoice.create({
    data: {
      familyId: family.id,
      number: `STAGE-${tag}`,
      issuedAt: oldDate,
      status: 'paid',
      paidAt: oldDate,
      totalCents: 5000,
      refund: {
        create: {
          amountCents: 5000,
          occurredOn: new Date(today),
          reference: 'Virement fictif',
          recordedById: users[0].id,
        },
      },
    },
  });
  fixture = { users, family, bill, refunded, today, firstDay };
  const login = await request.post('/api/v1/auth/login', {
    data: { email: users[1].email, password: 'MotDePasse123' },
  });
  expect(login.status()).toBe(200);
  const { accessToken } = await login.json();
  const paid = await request.post(
    `/api/v1/client/invoices/${bill.id}/installments/${bill.installments[0].id}/pay`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  expect(paid.status()).toBe(200);
});
test.beforeEach(async () => {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
});
test.afterAll(async () => {
  if (fixture) {
    const ids = fixture.users.map((user) => user.id);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: ids } } });
    await prisma.invoice.deleteMany({ where: { familyId: fixture.family.id } });
    await prisma.family.delete({ where: { id: fixture.family.id } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
  redis.disconnect();
});
test('exporter une échéance actuelle et un remboursement ancien par mouvement conserve les comptes', async ({
  page,
}) => {
  const before = await prisma.invoice.findMany({
    where: { familyId: fixture.family.id },
    include: { installments: true, refund: true },
    orderBy: { id: 'asc' },
  });
  await page.goto('/login');
  await page.getByLabel('Email').fill(fixture.users[0].email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/facturation');
  const panel = page.getByRole('region', { name: 'Encaissements et remboursements', exact: true });
  await panel.scrollIntoViewIfNeeded();
  await panel.getByLabel('Début de période').fill('2026-10-31');
  await panel.getByLabel('Fin de période').fill('2026-10-01');
  await panel.getByRole('button', { name: 'Télécharger les mouvements', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('La fin précède le début');
  await panel.getByLabel('Début de période').fill(fixture.firstDay);
  await panel.getByLabel('Fin de période').fill(fixture.today);
  await page.route('**/api/v1/admin/financial-movements/export?**', (route) => route.abort(), {
    times: 1,
  });
  await panel.getByRole('button', { name: 'Télécharger les mouvements', exact: true }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Télécharger les mouvements', exact: true }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe(`mouvements-${fixture.firstDay}-${fixture.today}.csv`);
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString('utf8');
  expect(csv).toContain(`;Échéance;${fixture.bill.number};`);
  expect(csv).toContain(';10,00;0,00;10,00');
  expect(csv).toContain(`;Remboursement;${fixture.refunded.number};`);
  expect(csv).toContain(';0,00;50,00;-50,00');
  expect(csv.trim().split('\r\n')).toHaveLength(3);
  await expect(panel.getByRole('status')).toContainText('Téléchargement des mouvements demandé');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await panel.screenshot({ path: test.info().outputPath('export-mouvements.png') });
  expect(
    await prisma.invoice.findMany({
      where: { familyId: fixture.family.id },
      include: { installments: true, refund: true },
      orderBy: { id: 'asc' },
    })
  ).toEqual(before);
});
