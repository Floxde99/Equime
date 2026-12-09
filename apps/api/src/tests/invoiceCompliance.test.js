/**
 * Factures conformes pour un club pilote (ADR 010) : TVA figée à l'émission,
 * adresse du client, export comptable CSV réservé à l'admin.
 */
import { invoiceParties } from '@equime/shared';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { env } from '../config/env.js';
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

let adminToken;
let clientToken;
let familyId;
let clientId;
const originalIssuer = { name: env.CLUB_LEGAL_NAME, address: env.CLUB_ADDRESS };

async function resetInvoices() {
  await prisma.invoiceItem.deleteMany();
  await prisma.invoice.deleteMany();
}

beforeEach(async () => {
  await resetInvoices();
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();

  const admin = await createUser({ email: 'admin-fac@test.fr', role: 'admin' });
  const client = await createUser({ email: 'client-fac@test.fr', role: 'client' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  familyId = await familyIdOf(client.id);
  clientId = client.id;
});

afterEach(() => {
  env.CLUB_VAT_RATE_BP = 0;
  env.CLUB_LEGAL_NAME = originalIssuer.name;
  env.CLUB_ADDRESS = originalIssuer.address;
});

afterAll(async () => {
  await resetInvoices();
  await prisma.$disconnect();
  redis.disconnect();
});

/** @param {Record<string, unknown>} [data] */
function draftInvoice(data = {}) {
  return prisma.invoice.create({
    data: {
      familyId,
      number: 'FAC-2026-9001',
      totalCents: 8900,
      items: { create: [{ label: 'Stage', quantity: 1, unitCents: 8900, totalCents: 8900 }] },
      ...data,
    },
  });
}

describe('TVA figée à l’émission', () => {
  it('enregistre le taux et la TVA incluse quand la facture est envoyée', async () => {
    env.CLUB_VAT_RATE_BP = 550;
    const invoice = await draftInvoice();

    const res = await request(app)
      .post(`/api/v1/admin/invoices/${invoice.id}/send`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.invoice).toMatchObject({ vatRateBp: 550, vatCents: 464 });

    // Un changement de taux ultérieur ne modifie pas une facture émise.
    env.CLUB_VAT_RATE_BP = 2000;
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.vatRateBp).toBe(550);
  });

  it('ne calcule aucune TVA pour un club non assujetti', async () => {
    const invoice = await draftInvoice();
    const res = await request(app)
      .post(`/api/v1/admin/invoices/${invoice.id}/send`)
      .set(authHeader(adminToken));
    expect(res.body.invoice).toMatchObject({ vatRateBp: 0, vatCents: 0 });
  });
});

describe('Adresse du client et opposition du particulier', () => {
  it('se renseigne depuis « Mon compte » et s’efface avec une chaîne vide', async () => {
    const saved = await request(app)
      .patch('/api/v1/auth/me')
      .set(authHeader(clientToken))
      .send({ firstName: 'Lina', lastName: 'Martin', address: ' 3 rue des Lilas, 81000 Albi ' });
    expect(saved.status).toBe(200);
    expect(saved.body.user.address).toBe('3 rue des Lilas, 81000 Albi');

    const cleared = await request(app)
      .patch('/api/v1/auth/me')
      .set(authHeader(clientToken))
      .send({ firstName: 'Lina', lastName: 'Martin', address: '' });
    expect(cleared.body.user.address).toBeNull();
  });
});

describe('Identité figée à l’émission', () => {
  it('refuse une adresse absente sans opposition et laisse le brouillon intact', async () => {
    await prisma.user.update({ where: { id: clientId }, data: { address: null } });
    const invoice = await draftInvoice();
    const sent = await request(app)
      .post(`/api/v1/admin/invoices/${invoice.id}/send`)
      .set(authHeader(adminToken));
    expect(sent.status).toBe(400);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored).toMatchObject({ status: 'draft', issuedAt: null, billingIdentity: null });
    expect(await prisma.notification.count()).toBe(0);
  });

  it('enregistre le choix du client, omet son adresse et ne le change pas rétroactivement', async () => {
    const profile = await request(app).patch('/api/v1/auth/me').set(authHeader(clientToken)).send({
      firstName: 'Client',
      lastName: 'Fictif',
      address: null,
      billingAddressOpposed: true,
    });
    expect(profile.status).toBe(200);
    expect(profile.body.user.billingAddressOpposed).toBe(true);
    const invoice = await draftInvoice();
    const sent = await request(app)
      .post(`/api/v1/admin/invoices/${invoice.id}/send`)
      .set(authHeader(adminToken));
    expect(sent.status).toBe(200);
    expect(sent.body.invoice.billingIdentity.recipient).toMatchObject({
      address: null,
      billingAddressOpposed: true,
    });
    await request(app)
      .patch('/api/v1/auth/me')
      .set(authHeader(clientToken))
      .send({ firstName: 'Client', lastName: 'Fictif', billingAddressOpposed: false })
      .expect(200);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.billingIdentity.recipient.billingAddressOpposed).toBe(true);
    const day = stored.issuedAt.toISOString().slice(0, 10);
    const csv = await request(app)
      .get('/api/v1/admin/invoices/export')
      .query({ from: day, to: day })
      .set(authHeader(adminToken));
    expect(csv.text).toContain('Adresse omise à la demande du client');
    expect(csv.text).not.toContain('Adresse de facturation fictive de test');
  });
  async function emit() {
    await prisma.user.update({
      where: { id: clientId },
      data: { firstName: 'Client', lastName: 'Fictif', address: 'Adresse initiale fictive' },
    });
    env.CLUB_LEGAL_NAME = 'Club initial fictif';
    env.CLUB_ADDRESS = 'Adresse initiale du club';
    const draft = await draftInvoice();
    const res = await request(app)
      .post(`/api/v1/admin/invoices/${draft.id}/send`)
      .set(authHeader(adminToken));
    expect(res.status).toBe(200);
    return res.body.invoice;
  }

  it('fige destinataire et émetteur et ne suit plus leurs modifications', async () => {
    const invoice = await emit();
    expect(invoice.billingIdentity.capturedAt).toBe(invoice.issuedAt);
    await prisma.user.update({
      where: { id: clientId },
      data: { firstName: 'Après', address: 'Adresse modifiée' },
    });
    env.CLUB_LEGAL_NAME = 'Club modifié';
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    const parties = invoiceParties(stored, { name: env.CLUB_LEGAL_NAME });
    expect(parties.recipient.firstName).toBe('Client');
    expect(parties.recipient.address).toBe('Adresse initiale fictive');
    expect(parties.issuer.name).toBe('Club initial fictif');
    const portable = await request(app).get('/api/v1/auth/me/export').set(authHeader(clientToken));
    expect(portable.status).toBe(200);
    expect(
      portable.body.family.invoices.find((row) => row.id === invoice.id).billingIdentity
    ).toEqual(invoice.billingIdentity);
  });

  it('préserve l’identité facturée après suppression du compte, y compris dans le CSV', async () => {
    const invoice = await emit();
    await request(app)
      .delete('/api/v1/auth/me')
      .set(authHeader(clientToken))
      .send({ confirmation: 'SUPPRIMER MON COMPTE' })
      .expect(204);
    const detail = await request(app)
      .get(`/api/v1/admin/invoices/${invoice.id}`)
      .set(authHeader(adminToken));
    expect(detail.status).toBe(200);
    expect(detail.body.invoice.billingIdentity.recipient.firstName).toBe('Client');
    expect(detail.body.invoice.family.user.firstName).toBe('Utilisateur');
    const day = invoice.issuedAt.slice(0, 10);
    const csv = await request(app)
      .get('/api/v1/admin/invoices/export')
      .query({ from: day, to: day })
      .set(authHeader(adminToken));
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Client Fictif');
    expect(csv.text).toContain('Adresse initiale fictive');
    expect(csv.text).not.toContain('@anonymized.local');
  });

  it('empêche en SQL le remplacement de l’instantané et de la date émise', async () => {
    const invoice = await emit();
    await expect(
      prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          billingIdentity: {
            ...invoice.billingIdentity,
            recipient: { ...invoice.billingIdentity.recipient, firstName: 'Altéré' },
          },
        },
      })
    ).rejects.toThrow();
    await expect(
      prisma.invoice.update({ where: { id: invoice.id }, data: { issuedAt: null } })
    ).rejects.toThrow();
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.billingIdentity).toEqual(invoice.billingIdentity);
    expect(stored.issuedAt.toISOString()).toBe(invoice.issuedAt);
  });

  it('ne reconstitue pas l’identité d’une ancienne facture depuis le profil actuel', async () => {
    const invoice = await draftInvoice({
      status: 'sent',
      issuedAt: new Date('2026-09-10T09:00:00Z'),
    });
    const detail = await request(app)
      .get(`/api/v1/admin/invoices/${invoice.id}`)
      .set(authHeader(adminToken));
    expect(detail.body.invoice.billingIdentity).toBeNull();
    expect(invoiceParties(detail.body.invoice).mode).toBe('legacy');
    await expect(
      prisma.invoice.update({
        where: { id: invoice.id },
        data: { billingIdentity: { version: 1 } },
      })
    ).rejects.toThrow();
  });
});

describe('GET /api/v1/admin/invoices/export', () => {
  it('exporte en CSV les factures émises sur la période, sans les brouillons', async () => {
    await draftInvoice({
      number: 'FAC-2026-9002',
      status: 'sent',
      issuedAt: new Date('2026-09-10T09:00:00.000Z'),
      vatRateBp: 550,
      vatCents: 464,
    });
    await draftInvoice({ number: 'FAC-2026-9003' });
    await draftInvoice({
      number: 'FAC-2026-9004',
      status: 'sent',
      issuedAt: new Date('2026-10-02T09:00:00.000Z'),
    });

    const res = await request(app)
      .get('/api/v1/admin/invoices/export')
      .query({ from: '2026-09-01', to: '2026-09-30' })
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('factures-2026-09-01-2026-09-30.csv');
    expect(res.text).toContain('FAC-2026-9002;2026-09-10');
    expect(res.text).toContain(';84,36;5,5 %;4,64;89,00;');
    expect(res.text).not.toContain('FAC-2026-9003');
    expect(res.text).not.toContain('FAC-2026-9004');
  });

  it('est réservé à l’administrateur', async () => {
    const res = await request(app)
      .get('/api/v1/admin/invoices/export')
      .query({ from: '2026-09-01', to: '2026-09-30' })
      .set(authHeader(clientToken));
    expect(res.status).toBe(403);
  });

  it('refuse une période inversée', async () => {
    const res = await request(app)
      .get('/api/v1/admin/invoices/export')
      .query({ from: '2026-09-30', to: '2026-09-01' })
      .set(authHeader(adminToken));
    expect(res.status).toBe(400);
  });
});
