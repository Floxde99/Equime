import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';

import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { compensateRiderDocument } from '../lib/riderFiles.js';
import { deleteStoredFile, resolveStoredFilePath } from '../lib/uploads.js';
import { anonymizeAccount, updateMe, updateMemberProfile } from '../services/authService.js';
import {
  adminUploadLicense,
  createRider,
  declareMedicalCertificate,
  deleteRider,
  listPendingDocuments,
  listRidersMissingLicense,
  reviewRiderDocument,
  updateRider,
  uploadRiderDocument,
  upsertRiderAffinity,
} from '../services/riderService.js';

import { createUser, familyIdOf, resetAuthTables, resetCoreTables } from './coreHelpers.js';

let owner, admin, rider, familyId, horse;
const ownedFiles = new Set();
const fields = () => ({ expiresAt: new Date('2027-12-31') });
const pdf = () => ({ buffer: Buffer.from('%PDF-1.4\nJustificatif entierement fictif\n%%EOF') });
const profile = () => ({
  firstName: 'Identité',
  lastName: 'Fictive',
  birthdate: new Date('2012-05-10'),
});

beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  ownedFiles.clear();
  owner = await createUser({ email: 'privacy-owner@test.fr' });
  admin = await prisma.user.create({
    data: {
      email: 'privacy-admin@test.fr',
      passwordHash: owner.passwordHash,
      firstName: 'Admin',
      lastName: 'Fictif',
      role: 'admin',
    },
  });
  familyId = await familyIdOf(owner.id);
  rider = await prisma.rider.create({
    data: {
      familyId,
      ...profile(),
      licenseNumber: 'DEMO-PRIVACY',
      licenseStatus: 'pending',
      medicalCertificateStatus: 'pending',
      medicalDeclaredAt: new Date(),
    },
  });
  horse = await prisma.horse.create({ data: { name: 'Cheval fictif' } });
  await prisma.horseAffinity.create({
    data: { riderId: rider.id, horseId: horse.id, affinity: 'favorite' },
  });
});
afterEach(async () => {
  const rows = await prisma.rider.findMany({ where: { familyId }, select: { licenseUrl: true } });
  for (const row of rows) if (row.licenseUrl) ownedFiles.add(row.licenseUrl);
  for (const file of ownedFiles) await deleteStoredFile(file);
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

const operations = {
  profilCompte: () =>
    updateMe(owner.id, { ...profile(), phone: 'DEMO', address: 'Adresse fictive' }),
  profilCompteAdmin: () =>
    updateMemberProfile(owner.id, { ...profile(), phone: 'DEMO', address: 'Adresse fictive' }),
  création: () => createRider(owner.id, profile()),
  modification: () => updateRider(owner.id, rider.id, profile()),
  suppression: () => deleteRider(owner.id, rider.id),
  licence: () => uploadRiderDocument(owner.id, rider.id, 'license', pdf(), fields()),
  santé: () => declareMedicalCertificate(owner.id, rider.id, fields()),
  affinité: () => upsertRiderAffinity(owner.id, rider.id, horse.id, 'favorite'),
  licenceAdmin: () =>
    adminUploadLicense(admin.id, rider.id, pdf(), { ...fields(), licenseNumber: 'DEMO-NOUVELLE' }),
  validationAdmin: () =>
    reviewRiderDocument(rider.id, 'medical_certificate', 'approved', undefined, admin.id),
};

const erasedStatus = (name) => (name.endsWith('Admin') ? 409 : name === 'profilCompte' ? 403 : 401);

it.each(Object.keys(operations))(
  'refuse une requête déjà authentifiée après effacement : %s',
  async (name) => {
    await anonymizeAccount(owner.id);
    await expect(operations[name]()).rejects.toMatchObject({
      statusCode: erasedStatus(name),
    });
    const rows = await prisma.rider.findMany({ where: { familyId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].birthdate).toBeNull();
    expect(rows[0].licenseNumber).toBeNull();
    expect(rows[0].licenseUrl).toBeNull();
    expect(rows[0].medicalDeclaredAt).toBeNull();
    expect(await prisma.horseAffinity.count()).toBe(0);
  }
);

it.each([
  'création',
  'modification',
  'licence',
  'licenceAdmin',
  'validationAdmin',
  'affinité',
  'profilCompte',
  'profilCompteAdmin',
])('ne restaure pas le profil après un effacement concurrent : %s', async (name) => {
  const [erasure, mutation] = await Promise.allSettled([
    anonymizeAccount(owner.id),
    operations[name](),
  ]);
  expect(erasure.status).toBe('fulfilled');
  if (mutation.status === 'rejected') expect(mutation.reason.statusCode).toBe(erasedStatus(name));
  const account = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  expect(account.firstName).toBe('Utilisateur');
  expect(account.lastName).toBe('supprimé');
  expect(account.phone).toBeNull();
  expect(account.address).toBeNull();
  const rows = await prisma.rider.findMany({ where: { familyId } });
  expect(rows.length).toBeGreaterThanOrEqual(1);
  for (const row of rows) {
    expect(row.firstName).toBe('Anonyme');
    expect(row.birthdate).toBeNull();
    expect(row.licenseNumber).toBeNull();
    expect(row.licenseUrl).toBeNull();
    expect(row.medicalDeclaredAt).toBeNull();
    expect(row.licenseStatus).toBe('missing');
    expect(row.medicalCertificateStatus).toBe('missing');
  }
  expect(await prisma.horseAffinity.count()).toBe(0);
});

it('sérialise deux validations admin et conserve un seul journal de décision', async () => {
  const results = await Promise.allSettled([
    reviewRiderDocument(rider.id, 'medical_certificate', 'approved', undefined, admin.id),
    reviewRiderDocument(rider.id, 'medical_certificate', 'rejected', 'Motif fictif', admin.id),
  ]);
  expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((row) => row.status === 'rejected').reason.statusCode).toBe(409);
  expect(await prisma.adminAuditLog.count({ where: { riderId: rider.id } })).toBe(1);
});

it('bloque les mutations famille bannie sans empêcher le travail admin', async () => {
  await prisma.user.update({ where: { id: owner.id }, data: { banned: true } });
  await expect(updateRider(owner.id, rider.id, profile())).rejects.toMatchObject({
    statusCode: 401,
  });
  const result = await adminUploadLicense(admin.id, rider.id, pdf(), fields());
  expect(result.licenseStatus).toBe('approved');
});

it.each(['famille', 'admin'])(
  'retire le nouveau fichier si la persistance échoue : %s',
  async (actor) => {
    const oldPath = `riders/license/privacy-${rider.id}.pdf`;
    const absolute = resolveStoredFilePath(oldPath);
    ownedFiles.add(oldPath);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, 'Ancien justificatif fictif');
    await prisma.rider.update({ where: { id: rider.id }, data: { licenseUrl: oldPath } });
    const before = (await readdir(dirname(absolute))).sort();
    // Erreur réelle de validation Prisma après écriture du fichier, sans mock du stockage/SQL.
    const invalid = { expiresAt: new Date('invalide') };
    const upload =
      actor === 'admin'
        ? adminUploadLicense(admin.id, rider.id, pdf(), invalid)
        : uploadRiderDocument(owner.id, rider.id, 'license', pdf(), invalid);
    await expect(upload).rejects.toThrow();
    expect((await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } })).licenseUrl).toBe(
      oldPath
    );
    expect(await readFile(absolute, 'utf8')).toBe('Ancien justificatif fictif');
    expect((await readdir(dirname(absolute))).sort()).toEqual(before);
  }
);

it('conserve le scope famille même avec une requête directe au service', async () => {
  const other = await prisma.user.create({
    data: {
      email: 'privacy-other@test.fr',
      passwordHash: owner.passwordHash,
      firstName: 'Autre',
      lastName: 'Famille',
      role: 'client',
      family: { create: {} },
    },
  });
  await expect(updateRider(other.id, rider.id, profile())).rejects.toMatchObject({
    statusCode: 404,
  });
  await expect(
    uploadRiderDocument(other.id, rider.id, 'license', pdf(), fields())
  ).rejects.toMatchObject({ statusCode: 404 });
  expect((await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } })).licenseUrl).toBeNull();
});

it('retire les comptes effacés des files admin de justificatifs', async () => {
  expect((await listPendingDocuments()).map((row) => row.id)).toContain(rider.id);
  await anonymizeAccount(owner.id);
  expect((await listPendingDocuments()).map((row) => row.id)).not.toContain(rider.id);
  expect((await listRidersMissingLicense()).map((row) => row.id)).not.toContain(rider.id);
});

it('ne retire pas un fichier encore référencé lors d’une compensation', async () => {
  const file = `riders/license/privacy-committed-${rider.id}.pdf`;
  const absolute = resolveStoredFilePath(file);
  ownedFiles.add(file);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, 'Document fictif toujours référencé');
  await prisma.rider.update({ where: { id: rider.id }, data: { licenseUrl: file } });
  await compensateRiderDocument(rider.id, file);
  expect(await readFile(absolute, 'utf8')).toBe('Document fictif toujours référencé');
});

it.each(['medical_certificate', 'license'])(
  'annule la décision si le journal échoue en SQL : %s',
  async (docType) => {
    const field = docType === 'license' ? 'licenseStatus' : 'medicalCertificateStatus';
    const expiration = docType === 'license' ? 'licenseExpiresAt' : 'medicalCertificateExpiresAt';
    await expect(
      reviewRiderDocument(
        rider.id,
        docType,
        'approved',
        undefined,
        'auditeur-inexistant',
        new Date('2027-12-31')
      )
    ).rejects.toMatchObject({ code: 'P2003' });
    const unchanged = await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } });
    expect(unchanged[field]).toBe('pending');
    expect(unchanged[expiration]).toBeNull();
    expect(await prisma.adminAuditLog.count({ where: { riderId: rider.id } })).toBe(0);
  }
);

it('annule la licence et retire son nouveau fichier si le journal échoue en SQL', async () => {
  const file = `riders/license/audit-rollback-${rider.id}.pdf`;
  const absolute = resolveStoredFilePath(file);
  ownedFiles.add(file);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, 'Ancien document fictif conservé');
  await prisma.rider.update({ where: { id: rider.id }, data: { licenseUrl: file } });
  const before = (await readdir(dirname(absolute))).sort();
  await expect(
    adminUploadLicense('auditeur-inexistant', rider.id, pdf(), {
      ...fields(),
      licenseNumber: 'DEMO-REMPLACEMENT',
    })
  ).rejects.toMatchObject({ code: 'P2003' });
  const unchanged = await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } });
  expect(unchanged.licenseUrl).toBe(file);
  expect(unchanged.licenseStatus).toBe('pending');
  expect(unchanged.licenseNumber).toBe('DEMO-PRIVACY');
  expect(await readFile(absolute, 'utf8')).toBe('Ancien document fictif conservé');
  expect((await readdir(dirname(absolute))).sort()).toEqual(before);
  expect(await prisma.adminAuditLog.count({ where: { riderId: rider.id } })).toBe(0);
});

it.each(['approved', 'rejected'])(
  'trace la décision de licence avec son acteur : %s',
  async (decision) => {
    await reviewRiderDocument(rider.id, 'license', decision, 'Motif fictif', admin.id);
    const logs = await prisma.adminAuditLog.findMany({ where: { riderId: rider.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      adminId: admin.id,
      action: 'license_document_reviewed',
      details: decision,
    });
  }
);

it('refuse une décision documentaire sans acteur sans modifier son état', async () => {
  await expect(reviewRiderDocument(rider.id, 'license', 'approved')).rejects.toMatchObject({
    statusCode: 400,
  });
  expect((await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } })).licenseStatus).toBe(
    'pending'
  );
});
