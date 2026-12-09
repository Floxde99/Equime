import { randomUUID } from 'node:crypto';
import process from 'node:process';

import { expect, test } from '@playwright/test';
import { Redis } from 'ioredis';

if (
  process.env.DATABASE_URL !==
    'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' ||
  process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1' ||
  process.env.STRIPE_SECRET_KEY
)
  throw new Error('Ce scénario exige les services isolés et Stripe non configuré');
const { prisma } = await import('../../apps/api/src/lib/prisma.js');
const { hashPassword } = await import('../../apps/api/src/lib/passwords.js');
const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
let fixture;
test.beforeAll(async () => {
  const tag = randomUUID();
  const passwordHash = await hashPassword('MotDePasse123');
  const users = [];
  for (const role of ['admin', 'client'])
    users.push(
      await prisma.user.create({
        data: {
          email: `${role}-checkout-${tag}@browser-test.local`,
          role,
          passwordHash,
          firstName: 'Compte',
          lastName: 'Fictif',
        },
      })
    );
  const family = await prisma.family.create({ data: { userId: users[1].id } });
  const invoice = await prisma.invoice.create({
    data: {
      familyId: family.id,
      number: `FACTURE-A-VERIFIER-${tag}`,
      status: 'sent',
      issuedAt: new Date(),
      totalCents: 4900,
    },
  });
  const attempt = await prisma.stripeCheckoutAttempt.create({
    data: {
      id: tag,
      invoiceId: invoice.id,
      targetKey: 'balance',
      generation: 0,
      amountCents: 4900,
      currency: 'eur',
      livemode: false,
      request: {
        params: { metadata: { checkoutAttemptId: tag } },
        credentialFingerprint: 'empreinte-fictive',
      },
    },
  });
  const historicalInvoice = await prisma.invoice.create({
    data: {
      familyId: family.id,
      number: `HISTORIQUE-${tag}`,
      status: 'paid',
      issuedAt: new Date(),
      paidAt: new Date(),
      totalCents: 4900,
      stripeCheckoutSessionId: `cs_history_${tag.replaceAll('-', '')}`,
    },
  });
  const historicalAttempt = await prisma.stripeCheckoutAttempt.create({
    data: {
      id: randomUUID(),
      invoiceId: historicalInvoice.id,
      targetKey: 'balance',
      generation: 0,
      amountCents: 4900,
      currency: 'eur',
      livemode: false,
      request: { params: {} },
      sessionId: historicalInvoice.stripeCheckoutSessionId,
    },
  });
  await prisma.stripeCheckoutRecovery.createMany({
    data: Array.from({ length: 21 }, (_, index) => ({
      attemptId: historicalAttempt.id,
      actorId: users[0].id,
      sessionId: historicalAttempt.sessionId,
      sessionPaid: true,
      associationCreated: index === 0,
      paymentRecorded: index === 0,
      createdAt: new Date(Date.now() - index * 1000),
    })),
  });
  fixture = { users, family, invoice, attempt, historicalInvoice };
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

test('le club consulte les auteurs et effets des vérifications sans confondre répétition et encaissement', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(fixture.users[0].email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const historyResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/admin/checkout-recoveries?page=0') &&
      response.request().method() === 'GET'
  );
  await page.goto('/admin/facturation');
  const history = await historyResponse;
  expect(history.status()).toBe(200);
  const historyData = await history.json();
  expect(historyData.total).toBe(21);
  expect(historyData.items).toHaveLength(20);
  const panel = page.getByRole('region', {
    name: 'Historique des vérifications Stripe',
    exact: true,
  });
  await expect(panel).toContainText('21 vérification(s) enregistrée(s)');
  await expect(panel.getByRole('listitem')).toHaveCount(20);
  await expect(panel).toContainText('Auteur : Compte Fictif');
  await expect(panel).toContainText('Paiement enregistré lors de cette vérification.');
  await expect(panel).toContainText('Paiement déjà enregistré ; aucun nouvel encaissement.');
  await panel.getByRole('button', { name: 'Page suivante', exact: true }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await expect(panel).toContainText('Page 2');
  const listUrl = '**/api/v1/admin/checkout-recoveries?**';
  await page.route(listUrl, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'SERVICE_UNAVAILABLE', message: 'Lecture indisponible' },
      }),
    })
  );
  await panel.getByRole('button', { name: 'Actualiser l’historique Stripe', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText(
    'Les dernières vérifications chargées restent affichées'
  );
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await page.unroute(listUrl);
  await panel.getByRole('button', { name: 'Actualiser l’historique Stripe', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await panel.screenshot({ path: test.info().outputPath('historique-verifications-stripe.png') });
  expect(
    await prisma.stripeCheckoutRecovery.count({ where: { actorId: fixture.users[0].id } })
  ).toBe(21);
});
test('le club retrouve une tentative et conserve sa référence lorsque Stripe n’est pas configuré', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(fixture.users[0].email);
  await page.getByLabel('Mot de passe').fill('MotDePasse123');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/facturation');
  const panel = page.getByRole('region', { name: 'Paiements Stripe à vérifier', exact: true });
  await expect(panel).toContainText(fixture.invoice.number);
  await expect(panel).toContainText('1 tentative(s) à vérifier');
  await panel.getByLabel('Session Stripe à vérifier').fill('cs_session_fictive');
  const listUrl = '**/api/v1/admin/checkout-attempts?**';
  await page.route(listUrl, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'SERVICE_UNAVAILABLE', message: 'Lecture momentanément indisponible' },
      }),
    })
  );
  await panel.getByRole('button', { name: 'Actualiser les tentatives', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText(
    'Les dernières données et votre saisie sont conservées'
  );
  await expect(panel.getByLabel('Session Stripe à vérifier')).toHaveValue('cs_session_fictive');
  await page.unroute(listUrl);
  await panel.getByRole('button', { name: 'Actualiser les tentatives', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  const rejected = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/checkout-attempts/${fixture.attempt.id}/recover`) &&
      res.request().method() === 'POST'
  );
  await panel.getByRole('button', { name: 'Vérifier et associer', exact: true }).click();
  expect((await rejected).status()).toBe(503);
  await expect(panel.getByRole('alert')).toContainText('Paiement Stripe non configuré');
  await expect(panel.getByLabel('Session Stripe à vérifier')).toHaveValue('cs_session_fictive');
  expect(
    await panel
      .getByLabel('Session Stripe à vérifier')
      .evaluate((element) => element.getBoundingClientRect().width)
  ).toBeGreaterThan(180);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width
  );
  await panel.screenshot({ path: test.info().outputPath('tentative-stripe-a-verifier.png') });
  await page.evaluate(() => globalThis.scrollTo(0, 0));
  await page.screenshot({
    path: test.info().outputPath('tentative-stripe-page-complete.png'),
    fullPage: true,
  });
  expect(await prisma.invoice.findUniqueOrThrow({ where: { id: fixture.invoice.id } })).toEqual(
    fixture.invoice
  );
  expect(
    await prisma.stripeCheckoutAttempt.findUniqueOrThrow({ where: { id: fixture.attempt.id } })
  ).toEqual(fixture.attempt);
});
