/**
 * Tests d'intégration — modules cœur Phase 3 (cavaliers, espaces, cours, planning).
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { purgeLegacyMedicalFiles } from '../lib/uploads.js';
import { getPlanningCached, invalidatePlanningCache } from '../services/planningCache.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  createBookingContract,
  createBookingSeason,
  nextSchoolCourseStart,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();

let adminToken;
let clientToken;
let instructorToken;
let instructorId;
let clientId;
let familyId;

beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();

  const admin = await createUser({ email: 'admin@test.fr', role: 'admin', firstName: 'Ada' });
  const instructor = await createUser({
    email: 'coach@test.fr',
    role: 'instructor',
    firstName: 'Marc',
  });
  const client = await createUser({ email: 'client@test.fr', role: 'client', firstName: 'Lina' });

  adminToken = await accessTokenFor(admin);
  instructorToken = await accessTokenFor(instructor);
  clientToken = await accessTokenFor(client);
  instructorId = instructor.id;
  clientId = client.id;
  familyId = await familyIdOf(clientId);
});

afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

describe('Cavaliers (famille)', () => {
  it.each([null, false, 0])(
    'refuse une naissance implicite %j sans persistance',
    async (birthdate) => {
      const response = await request(app)
        .post('/api/v1/riders')
        .set(authHeader(clientToken))
        .send({ firstName: 'Test', lastName: 'Naissance', birthdate });
      expect(response.status).toBe(400);
      expect(await prisma.rider.count({ where: { familyId } })).toBe(0);
    }
  );
  it('CRUD limité à la famille du client', async () => {
    const createRes = await request(app).post('/api/v1/riders').set(authHeader(clientToken)).send({
      firstName: 'Léa',
      lastName: 'Martin',
      birthdate: '2012-05-10',
      level: 'galop_2',
    });

    expect(createRes.status).toBe(201);
    const riderId = createRes.body.rider.id;

    const listRes = await request(app).get('/api/v1/riders').set(authHeader(clientToken));
    expect(listRes.body.riders).toHaveLength(1);

    const patchRes = await request(app)
      .patch(`/api/v1/riders/${riderId}`)
      .set(authHeader(clientToken))
      .send({ level: 'galop_3' });
    expect(patchRes.body.rider.level).toBe('galop_3');

    await request(app).delete(`/api/v1/riders/${riderId}`).set(authHeader(clientToken)).expect(204);
  });
});

describe('Espaces et conflits', () => {
  it('refuse deux cours simultanés dans le même espace', async () => {
    const spaceRes = await request(app)
      .post('/api/v1/spaces')
      .set(authHeader(adminToken))
      .send({ name: 'Manège A', type: 'indoor', capacity: 12 });
    const spaceId = spaceRes.body.space.id;

    const startAt = new Date(Date.now() + 86400000).toISOString();
    const endAt = new Date(Date.now() + 90000000).toISOString();
    await createBookingSeason(new Date(startAt));

    await request(app)
      .post('/api/v1/courses')
      .set(authHeader(adminToken))
      .send({
        title: 'Cours 1',
        instructorId,
        spaceId,
        startAt,
        endAt,
        capacity: 8,
        status: 'scheduled',
      })
      .expect(201);

    const conflict = await request(app).post('/api/v1/courses').set(authHeader(adminToken)).send({
      title: 'Cours 2',
      instructorId,
      spaceId,
      startAt,
      endAt,
      capacity: 8,
      status: 'scheduled',
    });

    expect(conflict.status).toBe(409);
  });

  it('accepte un box (stall) et refuse d’y placer un cours', async () => {
    const spaceRes = await request(app)
      .post('/api/v1/spaces')
      .set(authHeader(adminToken))
      .send({ name: 'Écurie test', type: 'stall', capacity: 8 });
    expect(spaceRes.status).toBe(201);
    expect(spaceRes.body.space.type).toBe('stall');

    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set(authHeader(adminToken))
      .send({
        title: 'Cours en box',
        instructorId,
        spaceId: spaceRes.body.space.id,
        startAt: new Date(Date.now() + 86400000).toISOString(),
        endAt: new Date(Date.now() + 90000000).toISOString(),
        capacity: 4,
        status: 'scheduled',
      });
    expect(courseRes.status).toBe(400);
  });
});

describe('Cours récurrents et inscriptions', () => {
  it('génère les occurrences hebdomadaires et inscrit un cavalier compatible', async () => {
    const space = await prisma.space.create({
      data: { name: 'Carrière', type: 'outdoor', capacity: 20 },
    });

    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Tom',
        lastName: 'Durand',
        birthdate: new Date('2010-01-01'),
        level: 'galop_2',
        medicalCertificateStatus: 'approved',
        licenseStatus: 'approved',
      },
    });

    const startAt = nextSchoolCourseStart();
    const endAt = new Date(startAt.getTime() + 3600000);
    // La borne inclut la troisième occurrence même si son offset Paris change entre-temps.
    const recurrenceEndDate = new Date(startAt.getTime() + 21 * 86400000 + 2 * 3600000);
    await createBookingSeason(startAt);

    const courseRes = await request(app).post('/api/v1/courses').set(authHeader(adminToken)).send({
      title: 'Galop 2',
      instructorId,
      spaceId: space.id,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      capacity: 6,
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
      status: 'scheduled',
      recurrenceRule: 'weekly',
      recurrenceEndDate: recurrenceEndDate.toISOString(),
    });

    expect(courseRes.status).toBe(201);
    const parentId = courseRes.body.course.id;

    const children = await prisma.course.count({ where: { parentCourseId: parentId } });
    expect(children).toBe(3);
    const contract = await createBookingContract(rider.id, startAt);

    const enrollRes = await request(app)
      .post(`/api/v1/courses/${parentId}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });

    expect(enrollRes.status).toBe(201);

    const family = await prisma.family.findUnique({ where: { id: familyId } });
    expect(family?.sessionQuota).toBe(10);
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: contract.id } }))
        .remainingSessions
    ).toBe(9);
  });
});

describe('Planning cache', () => {
  it('retourne les événements calendrier pour le moniteur', async () => {
    const space = await prisma.space.create({
      data: { name: 'Paddock', type: 'paddock', capacity: 5 },
    });

    await prisma.course.create({
      data: {
        title: 'Séance test',
        instructorId,
        spaceId: space.id,
        startAt: new Date('2026-10-01T09:00:00.000Z'),
        endAt: new Date('2026-10-01T10:00:00.000Z'),
        capacity: 4,
        status: 'scheduled',
      },
    });

    const res = await request(app)
      .get('/api/v1/courses/planning')
      .query({
        from: '2026-10-01T00:00:00.000Z',
        to: '2026-10-08T00:00:00.000Z',
        scope: 'mine',
      })
      .set(authHeader(instructorToken));

    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(1);
    expect(res.body.events[0].title).toBe('Séance test');
  });

  it('invalide le cache Redis après mutation de cours (T-4.7)', async () => {
    const space = await prisma.space.create({
      data: { name: 'Cache Arena', type: 'indoor', capacity: 10 },
    });

    const query = {
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-15T00:00:00.000Z',
      scope: 'all',
    };

    await request(app)
      .get('/api/v1/courses/planning')
      .query(query)
      .set(authHeader(adminToken))
      .expect(200);

    const keysAfterRead = await redis.keys('planning:*');
    expect(keysAfterRead.length).toBeGreaterThan(0);

    await createBookingSeason(new Date('2026-11-05T10:00:00.000Z'));

    await request(app)
      .post('/api/v1/courses')
      .set(authHeader(adminToken))
      .send({
        title: 'Nouveau cours cache',
        instructorId,
        spaceId: space.id,
        startAt: '2026-11-05T10:00:00.000Z',
        endAt: '2026-11-05T11:00:00.000Z',
        capacity: 6,
        status: 'scheduled',
      })
      .expect(201);

    const revision = await redis.get('planning:revision');
    expect(revision).toMatch(/^[a-f0-9-]{36}$/);
    expect(keysAfterRead.some((key) => key.startsWith(`planning:${revision}:`))).toBe(false);

    const after = await request(app)
      .get('/api/v1/courses/planning')
      .query(query)
      .set(authHeader(adminToken));
    expect(after.body.events.some((e) => e.title === 'Nouveau cours cache')).toBe(true);
  });

  it('ignore le résultat tardif d’une lecture démarrée avant une mutation', async () => {
    const query = {
      from: new Date('2026-11-01T00:00:00Z'),
      to: new Date('2026-11-08T00:00:00Z'),
      scope: 'mine',
      userId: clientId,
    };
    let start, release;
    const started = new Promise((resolve) => {
      start = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const inFlight = getPlanningCached(query, async () => {
      start();
      await gate;
      return ['ancien résultat'];
    });
    try {
      await Promise.race([started, inFlight]);
      await invalidatePlanningCache();
    } finally {
      release();
      await inFlight;
    }
    expect(await getPlanningCached(query, async () => ['résultat actuel'])).toEqual([
      'résultat actuel',
    ]);
    expect(await getPlanningCached(query, async () => ['recalcul inattendu'])).toEqual([
      'résultat actuel',
    ]);
  });

  it('isole le cache planning entre deux clients scope=mine (pas de collision avec all)', async () => {
    const otherClient = await createUser({
      email: 'client2-cache@test.fr',
      role: 'client',
      firstName: 'Paul',
    });
    const otherToken = await accessTokenFor(otherClient);

    const space = await prisma.space.create({
      data: { name: 'Manège isolation cache', type: 'indoor', capacity: 10 },
    });
    const course = await prisma.course.create({
      data: {
        title: 'Cours famille A',
        instructorId,
        spaceId: space.id,
        startAt: new Date('2026-12-01T10:00:00.000Z'),
        endAt: new Date('2026-12-01T11:00:00.000Z'),
        capacity: 6,
        status: 'scheduled',
      },
    });
    const riderA = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Léa',
        lastName: 'A',
        birthdate: new Date('2012-01-01'),
        level: 'galop_2',
      },
    });
    await prisma.courseEnrollment.create({
      data: { courseId: course.id, riderId: riderA.id },
    });

    const query = {
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-08T00:00:00.000Z',
      scope: 'mine',
    };

    const resA = await request(app)
      .get('/api/v1/courses/planning')
      .query(query)
      .set(authHeader(clientToken));
    const resB = await request(app)
      .get('/api/v1/courses/planning')
      .query(query)
      .set(authHeader(otherToken));
    const resAll = await request(app)
      .get('/api/v1/courses/planning')
      .query({ ...query, scope: 'all' })
      .set(authHeader(adminToken));

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect(resA.body.events).toHaveLength(1);
    expect(resB.body.events).toHaveLength(0);
    expect(resAll.body.events.some((e) => e.title === 'Cours famille A')).toBe(true);

    const mineKeys = (await redis.keys('planning:*')).filter((k) => k.includes(':mine:'));
    const allKeys = (await redis.keys('planning:*')).filter((k) => k.endsWith(':all'));
    expect(mineKeys.length).toBeGreaterThanOrEqual(2);
    expect(new Set(mineKeys).size).toBe(mineKeys.length);
    expect(allKeys.length).toBeGreaterThanOrEqual(1);
    expect(mineKeys.every((k) => !k.endsWith(':all'))).toBe(true);
  });
});

describe('GET /courses/:id — brouillon', () => {
  it('refuse un client et un moniteur non assigné ; autorise admin et moniteur assigné', async () => {
    const otherInstructor = await createUser({
      email: 'coach2@test.fr',
      role: 'instructor',
      firstName: 'Zoe',
    });
    const otherInstructorToken = await accessTokenFor(otherInstructor);

    const space = await prisma.space.create({
      data: { name: 'Manège draft', type: 'indoor', capacity: 8 },
    });
    const draft = await prisma.course.create({
      data: {
        title: 'Brouillon secret',
        instructorId,
        spaceId: space.id,
        startAt: new Date('2027-01-10T09:00:00.000Z'),
        endAt: new Date('2027-01-10T10:00:00.000Z'),
        capacity: 4,
        status: 'draft',
      },
    });

    const asClient = await request(app)
      .get(`/api/v1/courses/${draft.id}`)
      .set(authHeader(clientToken));
    expect(asClient.status).toBe(404);

    const asOtherCoach = await request(app)
      .get(`/api/v1/courses/${draft.id}`)
      .set(authHeader(otherInstructorToken));
    expect(asOtherCoach.status).toBe(404);

    const asAssigned = await request(app)
      .get(`/api/v1/courses/${draft.id}`)
      .set(authHeader(instructorToken));
    expect(asAssigned.status).toBe(200);
    expect(asAssigned.body.course.title).toBe('Brouillon secret');

    const asAdmin = await request(app)
      .get(`/api/v1/courses/${draft.id}`)
      .set(authHeader(adminToken));
    expect(asAdmin.status).toBe(200);
  });
});

describe('Annulation de séance (T-4.2)', () => {
  it('annule une séance et notifie les inscrits', async () => {
    const space = await prisma.space.create({
      data: { name: 'Manège B', type: 'indoor', capacity: 8 },
    });
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Nina',
        lastName: 'Test',
        birthdate: new Date('2011-01-01'),
        level: 'galop_2',
      },
    });
    const course = await prisma.course.create({
      data: {
        title: 'Séance à annuler',
        instructorId,
        spaceId: space.id,
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        capacity: 6,
        status: 'scheduled',
      },
    });
    await prisma.courseEnrollment.create({ data: { courseId: course.id, riderId: rider.id } });

    const cancelRes = await request(app)
      .post(`/api/v1/courses/${course.id}/cancel`)
      .set(authHeader(adminToken))
      .send({ cancelSeries: false });
    expect(cancelRes.status).toBe(204);

    const updated = await prisma.course.findUnique({ where: { id: course.id } });
    expect(updated?.status).toBe('cancelled');

    const notifications = await prisma.notification.findMany({
      where: { userId: clientId, type: 'course_cancelled' },
    });
    expect(notifications).toHaveLength(1);
    expect(notifications[0].body).toContain('Séance à annuler');
  });
});

describe('Documents cavaliers (T-2.3 à T-2.5)', () => {
  it('exige une naissance connue avant une déclaration et permet la reprise après correction', async () => {
    const rider = await prisma.rider.create({
      data: { familyId, firstName: 'Date', lastName: 'Inconnue', birthdate: null },
    });
    const declare = () =>
      request(app)
        .put(`/api/v1/riders/${rider.id}/medical-declaration`)
        .set(authHeader(clientToken))
        .send({ attestation: true, expiresAt: '2027-12-31' });
    expect((await declare()).status).toBe(409);
    const unchanged = await prisma.rider.findUnique({ where: { id: rider.id } });
    expect(unchanged.medicalDeclaredAt).toBeNull();
    expect(unchanged.medicalCertificateStatus).toBe('missing');

    const corrected = await request(app)
      .patch(`/api/v1/riders/${rider.id}`)
      .set(authHeader(clientToken))
      .send({ birthdate: '2012-05-10' });
    expect(corrected.status).toBe(200);
    expect((await declare()).status).toBe(200);
  });

  it.each(['2025-02-29', '2026-04-31', null])(
    'refuse une échéance de santé invalide %j sans persistance',
    async (expiresAt) => {
      const rider = await prisma.rider.create({
        data: {
          familyId,
          firstName: 'Date',
          lastName: 'Invalide',
          birthdate: new Date('2012-01-01'),
        },
      });
      const res = await request(app)
        .put(`/api/v1/riders/${rider.id}/medical-declaration`)
        .set(authHeader(clientToken))
        .send({ attestation: true, expiresAt });
      expect(res.status).toBe(400);
      expect(
        (await prisma.rider.findUnique({ where: { id: rider.id } })).medicalDeclaredAt
      ).toBeNull();
    }
  );

  it('enregistre la déclaration du certificat médical sans fichier (ADR 010)', async () => {
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Eva',
        lastName: 'Test',
        birthdate: new Date('2012-01-01'),
        level: 'initiation',
      },
    });

    const res = await request(app)
      .put(`/api/v1/riders/${rider.id}/medical-declaration`)
      .set(authHeader(clientToken))
      .send({ attestation: true, expiresAt: '2027-12-31' });

    expect(res.status).toBe(200);
    expect(res.body.rider.medicalCertificateStatus).toBe('pending');
    expect(res.body.rider.medicalCertificateExpiresAt).toBe('2027-12-31T00:00:00.000Z');
    expect(res.body.rider.medicalDeclaredAt).toEqual(expect.any(String));
  });

  it('refuse une déclaration sans attestation sur l’honneur (T-2.5)', async () => {
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Noa',
        lastName: 'Test',
        birthdate: new Date('2012-01-01'),
        level: 'initiation',
      },
    });

    const res = await request(app)
      .put(`/api/v1/riders/${rider.id}/medical-declaration`)
      .set(authHeader(clientToken))
      .send({ attestation: false, expiresAt: '2027-12-31' });

    expect(res.status).toBe(400);
  });

  it('refuse tout téléversement de certificat médical (aucune donnée de santé stockée)', async () => {
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Lou',
        lastName: 'Test',
        birthdate: new Date('2012-01-01'),
        level: 'initiation',
      },
    });

    const res = await request(app)
      .post(`/api/v1/riders/${rider.id}/documents/medical_certificate`)
      .set(authHeader(clientToken))
      .field('expiresAt', '2027-12-31')
      .attach('file', Buffer.from('%PDF-1.4 test'), {
        filename: 'certificat.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(400);
  });

  it('supprime les certificats médicaux stockés avant la minimisation', async () => {
    const dir = path.join(env.UPLOAD_DIR, 'riders', 'medical_certificate');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'ancien.pdf'), '%PDF-1.4');

    await expect(purgeLegacyMedicalFiles()).resolves.toBe(true);
    await expect(stat(dir)).rejects.toThrow();
    await expect(purgeLegacyMedicalFiles()).resolves.toBe(false);
  });

  it('refuse un fichier au MIME invalide (T-2.4)', async () => {
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Zoé',
        lastName: 'Test',
        birthdate: new Date('2012-01-01'),
        level: 'initiation',
      },
    });

    const exeBuffer = Buffer.from('MZ fake executable');

    const res = await request(app)
      .post(`/api/v1/riders/${rider.id}/documents/license`)
      .set(authHeader(clientToken))
      .field('expiresAt', '2027-06-01')
      .attach('file', exeBuffer, { filename: 'licence.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(400);
  });
});

async function createScheduledCourse() {
  const space = await prisma.space.create({
    data: { name: `Manège ${crypto.randomUUID().slice(0, 8)}`, type: 'indoor', capacity: 12 },
  });
  const startAt = nextSchoolCourseStart();
  await createBookingSeason(startAt);
  const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
  return prisma.course.create({
    data: {
      title: 'Galop 2 soir',
      instructorId,
      spaceId: space.id,
      startAt,
      endAt,
      capacity: 6,
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
      status: 'scheduled',
    },
  });
}

describe('Documents bloquants à l’inscription (Excel 7.2 / 10.4)', () => {
  it('refuse l’inscription client si certificat ou licence n’est pas approuvé', async () => {
    const course = await createScheduledCourse();
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Léa',
        lastName: 'Docs',
        birthdate: new Date('2012-04-01'),
        level: 'galop_2',
      },
    });

    const res = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/certificat médical et la licence/i);

    const withForce = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id, force: true });

    expect(withForce.status).toBe(400);
    expect(await prisma.courseEnrollment.count({ where: { courseId: course.id } })).toBe(0);
  });

  it('autorise l’admin à forcer l’inscription malgré des documents manquants', async () => {
    const course = await createScheduledCourse();
    await prisma.family.update({ where: { id: familyId }, data: { sessionQuota: 0 } });
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Tom',
        lastName: 'Force',
        birthdate: new Date('2011-02-02'),
        level: 'galop_2',
        medicalCertificateStatus: 'pending',
        licenseStatus: 'missing',
      },
    });

    const blocked = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(adminToken))
      .send({ riderId: rider.id });
    expect(blocked.status).toBe(400);

    const forced = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .query({ force: 'true' })
      .set(authHeader(adminToken))
      .send({ riderId: rider.id, force: true });

    expect(forced.status).toBe(201);
    expect(forced.body.enrollment.rider.firstName).toBe('Tom');

    const family = await prisma.family.findUnique({ where: { id: familyId } });
    expect(family?.sessionQuota).toBe(0);
  });

  it('refuse l’inscription si un document approuvé est expiré (Excel 7.2)', async () => {
    const course = await createScheduledCourse();
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Léa',
        lastName: 'Expiré',
        birthdate: new Date('2012-03-03'),
        level: 'galop_2',
        medicalCertificateStatus: 'approved',
        licenseStatus: 'approved',
        medicalCertificateExpiresAt: new Date('2020-01-01T00:00:00.000Z'),
        licenseExpiresAt: new Date('2028-01-01T00:00:00.000Z'),
      },
    });

    const blocked = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toMatch(/validité/i);

    const forced = await request(app)
      .post(`/api/v1/courses/${course.id}/enrollments`)
      .query({ force: 'true' })
      .set(authHeader(adminToken))
      .send({ riderId: rider.id, force: true });
    expect(forced.status).toBe(201);
  });
});

describe('Absence famille (Excel 3.7)', () => {
  it('permet au client d’excuser une séance à venir et notifie rider_absence', async () => {
    const course = await createScheduledCourse();
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Nina',
        lastName: 'Martin',
        birthdate: new Date('2012-06-01'),
        level: 'galop_2',
        medicalCertificateStatus: 'approved',
        licenseStatus: 'approved',
      },
    });
    const enrollment = await prisma.courseEnrollment.create({
      data: { courseId: course.id, riderId: rider.id },
    });

    const listRes = await request(app)
      .get('/api/v1/courses/my-enrollments')
      .set(authHeader(clientToken));
    expect(listRes.status).toBe(200);
    expect(listRes.body.enrollments).toHaveLength(1);
    expect(listRes.body.enrollments[0].id).toBe(enrollment.id);

    const presentRes = await request(app)
      .patch(`/api/v1/courses/${course.id}/enrollments/${enrollment.id}/attendance`)
      .set(authHeader(clientToken))
      .send({ attendance: 'present' });
    expect(presentRes.status).toBe(403);

    const excuseRes = await request(app)
      .patch(`/api/v1/courses/${course.id}/enrollments/${enrollment.id}/attendance`)
      .set(authHeader(clientToken))
      .send({ attendance: 'excused' });

    expect(excuseRes.status).toBe(200);
    expect(excuseRes.body.enrollment.attendance).toBe('excused');

    const notification = await prisma.notification.findFirst({
      where: { userId: clientId, type: 'rider_absence' },
    });
    expect(notification).not.toBeNull();
    expect(notification?.body).toContain('Nina');
  });

  it('refuse d’excuser une séance passée ou une inscription d’une autre famille', async () => {
    const space = await prisma.space.create({
      data: { name: 'Carrière passée', type: 'outdoor', capacity: 8 },
    });
    const pastCourse = await prisma.course.create({
      data: {
        title: 'Cours passé',
        instructorId,
        spaceId: space.id,
        startAt: new Date('2026-01-10T10:00:00.000Z'),
        endAt: new Date('2026-01-10T11:00:00.000Z'),
        capacity: 6,
        status: 'scheduled',
      },
    });
    const rider = await prisma.rider.create({
      data: {
        familyId,
        firstName: 'Léo',
        lastName: 'Past',
        birthdate: new Date('2013-01-01'),
        level: 'galop_1',
      },
    });
    const pastEnrollment = await prisma.courseEnrollment.create({
      data: { courseId: pastCourse.id, riderId: rider.id },
    });

    const pastRes = await request(app)
      .patch(`/api/v1/courses/${pastCourse.id}/enrollments/${pastEnrollment.id}/attendance`)
      .set(authHeader(clientToken))
      .send({ attendance: 'excused' });
    expect(pastRes.status).toBe(400);

    const otherClient = await createUser({ email: 'other-absence@test.fr', role: 'client' });
    const otherToken = await accessTokenFor(otherClient);
    const otherFamilyId = await familyIdOf(otherClient.id);
    const otherRider = await prisma.rider.create({
      data: {
        familyId: otherFamilyId,
        firstName: 'Ada',
        lastName: 'Autre',
        birthdate: new Date('2012-08-08'),
        level: 'galop_2',
      },
    });
    const futureCourse = await createScheduledCourse();
    const otherEnrollment = await prisma.courseEnrollment.create({
      data: { courseId: futureCourse.id, riderId: otherRider.id },
    });

    const foreignRes = await request(app)
      .patch(`/api/v1/courses/${futureCourse.id}/enrollments/${otherEnrollment.id}/attendance`)
      .set(authHeader(clientToken))
      .send({ attendance: 'excused' });
    expect(foreignRes.status).toBe(404);

    const otherList = await request(app)
      .get('/api/v1/courses/my-enrollments')
      .set(authHeader(otherToken));
    expect(otherList.body.enrollments).toHaveLength(1);
  });
});
