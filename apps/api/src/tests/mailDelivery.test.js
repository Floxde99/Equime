import { once } from 'node:events';
import { createServer } from 'node:http';

import sgMail from '@sendgrid/mail';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { processPendingBillingEmails } from '../services/billingNotifications.js';
import { sendInvoice } from '../services/billingService.js';
import { hashToken } from '../services/tokenService.js';

import {
  createUser,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

vi.mock(import('../config/env.js'), async (importOriginal) => {
  const config = await importOriginal();
  return {
    ...config,
    env: {
      ...config.env,
      SENDGRID_API_KEY: 'SG.test-loopback-only',
      MAIL_FROM: 'club@equime.invalid',
      APP_URL: 'http://127.0.0.1:5173/',
    },
  };
});

const app = createApp();
const deliveries = [];
const responses = [];
const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v3/mail/send') {
    res.writeHead(404).end();
    return;
  }
  try {
    req.setEncoding('utf8');
    let raw = '';
    for await (const chunk of req) raw += chunk;
    deliveries.push({
      hasTestKey: req.headers.authorization === 'Bearer SG.test-loopback-only',
      payload: JSON.parse(raw),
    });
    res.writeHead(responses.shift() ?? 202).end();
  } catch {
    res.writeHead(400).end();
  }
});

let recipient;
let originalRequest;

beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  originalRequest = { ...sgMail.client.defaultRequest };
  sgMail.client.setDefaultRequest({
    baseUrl: `http://127.0.0.1:${server.address().port}/`,
    proxy: false,
    maxRedirects: 0,
  });
});

beforeEach(async () => {
  deliveries.length = 0;
  responses.length = 0;
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  recipient = await createUser({ email: 'famille@equime.invalid', firstName: 'Émilie & Cie' });
});

afterAll(async () => {
  if (originalRequest) sgMail.client.defaultRequest = originalRequest;
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

function readDelivery(index) {
  const { hasTestKey, payload } = deliveries[index];
  expect(hasTestKey).toBe(true);
  expect(payload.from).toEqual({ email: 'club@equime.invalid' });
  expect(payload.personalizations).toEqual([{ to: [{ email: recipient.email }] }]);
  const content = Object.fromEntries(payload.content.map(({ type, value }) => [type, value]));
  expect(content['text/plain']).toContain('Émilie & Cie');
  expect(content['text/html']).toContain('Émilie &amp; Cie');
  return { subject: payload.subject, text: content['text/plain'], html: content['text/html'] };
}

it('remet un vrai lien de récupération au destinataire fictif via le transport HTTP SendGrid', async () => {
  const forgot = (email) => request(app).post('/api/v1/auth/forgot-password').send({ email });
  const accepted = await forgot(recipient.email).expect(200);
  const unknown = await forgot('inconnu@equime.invalid').expect(200);
  expect(accepted.body).toEqual(unknown.body);
  expect(deliveries).toHaveLength(1);

  const { subject, text, html } = readDelivery(0);
  expect(subject).toContain('Réinitialisation');
  expect(deliveries[0].payload.tracking_settings).toEqual({
    click_tracking: { enable: false, enable_text: false },
    open_tracking: { enable: false },
  });
  const href = html.match(/href="([^"]+)"/)?.[1];
  expect(href).toBeDefined();
  const url = new URL(href);
  expect(url.origin).toBe('http://127.0.0.1:5173');
  expect(url.pathname).toBe('/reinitialisation');
  expect(text).toContain(href);
  expect(url.search).toBe('');
  const token = new URLSearchParams(url.hash.slice(1)).get('token');
  expect(token).toBeTruthy();
  expect(
    await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } })
  ).toMatchObject({ userId: recipient.id, usedAt: null });

  const reset = () =>
    request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'NouveauMotDePasse123' });
  await reset().expect(200);
  await reset().expect(400);
});

it('reprend un avis de facture après un 503 et clôt la file après le 202 du transport', async () => {
  const invoice = await prisma.invoice.create({
    data: { familyId: await familyIdOf(recipient.id), number: 'MAIL-RECETTE', totalCents: 4500 },
  });
  await sendInvoice(invoice.id);
  responses.push(503, 202);
  const now = new Date(Date.now() + 1000);
  const nextAttemptAt = new Date(now.getTime() + 30_000);

  await processPendingBillingEmails({ now: () => now });
  expect(
    await prisma.billingEmail.findFirstOrThrow({ where: { invoiceId: invoice.id } })
  ).toMatchObject({
    attempts: 1,
    nextAttemptAt,
    failedAt: null,
  });
  await processPendingBillingEmails({ now: () => now });
  expect(deliveries).toHaveLength(1);
  await processPendingBillingEmails({ now: () => nextAttemptAt });
  expect(deliveries).toHaveLength(2);
  const message = readDelivery(1);
  expect(message.subject).toContain('Facture MAIL-RECETTE disponible');
  expect(message.text).toContain('45.00 €');
  expect(readDelivery(0)).toEqual(message);
  expect(await prisma.billingEmail.count({ where: { invoiceId: invoice.id } })).toBe(0);
  expect(await prisma.notification.count({ where: { userId: recipient.id } })).toBe(1);
});
