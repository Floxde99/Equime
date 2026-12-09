import { writeFile } from 'node:fs/promises';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { resolveStoredFilePath, persistHorsePhoto } from '../lib/uploads.js';
import { deleteHorse, deleteHorsePhoto, uploadHorsePhoto } from '../services/horseService.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual('node:fs/promises');
  return { ...actual, writeFile: vi.fn(actual.writeFile) };
});
const fs = await vi.importActual('node:fs/promises');
const app = createApp();
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const written = new Set();
let adminToken, coachToken, clientToken, admin, client;
const fixtureFile = () => ({ buffer: image, originalname: 'fixture.png', mimetype: 'image/png' });
const present = (relativePath) =>
  fs.access(resolveStoredFilePath(relativePath)).then(
    () => true,
    () => false
  );
const upload = (horseId, token = adminToken) =>
  request(app)
    .post(`/api/v1/horses/${horseId}/photo`)
    .set(authHeader(token))
    .attach('file', image, 'fixture.png');

beforeEach(async () => {
  vi.restoreAllMocks();
  writeFile.mockImplementation(async (filename, ...args) => {
    written.add(String(filename));
    return fs.writeFile(filename, ...args);
  });
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  admin = await createUser({ email: 'admin-photo@test.fr', role: 'admin' });
  const coach = await createUser({ email: 'coach-photo@test.fr', role: 'instructor' });
  client = await createUser({ email: 'client-photo@test.fr', role: 'client' });
  adminToken = await accessTokenFor(admin);
  coachToken = await accessTokenFor(coach);
  clientToken = await accessTokenFor(client);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "horses" DROP CONSTRAINT IF EXISTS test_photo_update_failure'
  );
  for (const file of written) await fs.unlink(file).catch(() => {});
  written.clear();
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

async function photographedHorse() {
  const horse = await prisma.horse.create({ data: { name: 'Photo synthétique' } });
  return uploadHorsePhoto(horse.id, fixtureFile());
}
async function expectOnlyReferencedFiles() {
  for (const file of written) {
    const relative = file.replaceAll('\\', '/').split('/horses/')[1];
    const references = await prisma.horse.count({ where: { photoUrl: `horses/${relative}` } });
    expect(
      await fs.access(file).then(
        () => true,
        () => false
      )
    ).toBe(references > 0);
  }
}
async function waitForBlocked(count) {
  await vi.waitFor(
    async () => {
      const [result] = await prisma.$queryRaw`SELECT count(*)::int AS total FROM pg_stat_activity
      WHERE wait_event_type = 'Lock' AND query ILIKE '%horses%'`;
      expect(result.total).toBeGreaterThanOrEqual(count);
    },
    { timeout: 5000, interval: 25 }
  );
}
async function holdHorse(horseId, callback) {
  let release, ready;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const locked = new Promise((resolve) => {
    ready = resolve;
  });
  const transaction = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "horses" WHERE id = ${horseId} FOR UPDATE`;
      ready();
      await gate;
    },
    { timeout: 15000 }
  );
  await locked;
  try {
    return await callback(release);
  } finally {
    release();
    await transaction;
  }
}

it('remplace et retire une photo, sert les vrais octets WebP et réserve la mutation à l’admin', async () => {
  const horse = await photographedHorse();
  const replaced = await upload(horse.id).expect(200);
  const current = replaced.body.horse.photoUrl;
  expect(current).not.toBe(horse.photoUrl);
  expect(await present(horse.photoUrl)).toBe(false);
  expect(await present(current)).toBe(true);
  const photo = await request(app)
    .get(`/api/v1/horses/${horse.id}/photo`)
    .set(authHeader(coachToken))
    .expect(200);
  expect(photo.headers['content-type']).toMatch(/image\/webp/);
  expect(photo.body.subarray(0, 4).toString()).toBe('RIFF');
  for (const token of [coachToken, clientToken]) {
    await upload(horse.id, token).expect(403);
    await request(app)
      .delete(`/api/v1/horses/${horse.id}/photo`)
      .set(authHeader(token))
      .expect(403);
  }
  await request(app)
    .delete(`/api/v1/horses/${horse.id}/photo`)
    .set(authHeader(adminToken))
    .expect(200);
  expect(await present(current)).toBe(false);
  await expectOnlyReferencedFiles();
});

it('un vrai refus SQL conserve la photo précédente et retire le nouveau fichier sans référence', async () => {
  const horse = await photographedHorse();
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "horses" ADD CONSTRAINT test_photo_update_failure CHECK ("photoUrl" NOT LIKE 'horses/%') NOT VALID`
  );
  await upload(horse.id).expect(500);
  expect((await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } })).photoUrl).toBe(
    horse.photoUrl
  );
  expect(await present(horse.photoUrl)).toBe(true);
  await expectOnlyReferencedFiles();
});

it('deux remplacements concurrents ne gardent que le fichier finalement référencé', async () => {
  const horse = await photographedHorse();
  await holdHorse(horse.id, async (release) => {
    const first = upload(horse.id).then((res) => res);
    const second = upload(horse.id).then((res) => res);
    await waitForBlocked(2);
    release();
    const results = await Promise.all([first, second]);
    expect(results.map((res) => res.status)).toEqual([200, 200]);
  });
  await expectOnlyReferencedFiles();
}, 20000);

it.each(['photo', 'horse'])(
  'un upload suivi d’une suppression %s ne laisse pas son nouveau fichier orphelin',
  async (kind) => {
    const horse = await photographedHorse();
    await holdHorse(horse.id, async (release) => {
      const posting = upload(horse.id).then((res) => res);
      await waitForBlocked(1);
      const removing = request(app)
        .delete(`/api/v1/horses/${horse.id}${kind === 'photo' ? '/photo' : ''}`)
        .set(authHeader(adminToken))
        .then((res) => res);
      await waitForBlocked(2);
      release();
      const [posted, removed] = await Promise.all([posting, removing]);
      expect(posted.status).toBe(200);
      expect(removed.status).toBe(kind === 'photo' ? 200 : 204);
    });
    await expectOnlyReferencedFiles();
  },
  20000
);

it('une réponse de commit perdue ne fait pas retirer la photo validée par PostgreSQL', async () => {
  const horse = await photographedHorse();
  const original = prisma.$transaction.bind(prisma);
  vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (...args) => {
    await original(...args);
    throw new Error('Commit confirmé en base, réponse perdue — fixture');
  });
  await expect(uploadHorsePhoto(horse.id, fixtureFile())).rejects.toThrow(/réponse perdue/);
  const current = await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } });
  expect(current.photoUrl).not.toBe(horse.photoUrl);
  expect(await present(current.photoUrl)).toBe(true);
  await expectOnlyReferencedFiles();
});

it('une panne de réconciliation ne détruit pas un fichier potentiellement validé', async () => {
  const horse = await photographedHorse();
  const original = prisma.$transaction.bind(prisma);
  vi.spyOn(prisma, '$transaction')
    .mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('Réponse de commit perdue — fixture');
    })
    .mockRejectedValueOnce(new Error('Base momentanément indisponible — fixture'));
  await expect(uploadHorsePhoto(horse.id, fixtureFile())).rejects.toThrow(/commit perdue/);
  const current = await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } });
  expect(await present(current.photoUrl)).toBe(true);
});

it.each(['photo', 'horse'])(
  'une suppression %s validée mais sans réponse de commit nettoie seulement les fichiers libérés',
  async (kind) => {
    const horse = await photographedHorse();
    const original = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('Suppression validée, réponse perdue — fixture');
    });
    await expect((kind === 'photo' ? deleteHorsePhoto : deleteHorse)(horse.id)).rejects.toThrow(
      /réponse perdue/
    );
    const current = await prisma.horse.findUnique({ where: { id: horse.id } });
    expect(kind === 'photo' ? current.photoUrl : current).toBeNull();
    await expectOnlyReferencedFiles();
  }
);

it('un refus SQL de suppression de photo conserve sa référence et ses octets', async () => {
  const horse = await photographedHorse();
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "horses" ADD CONSTRAINT test_photo_update_failure CHECK ("photoUrl" IS NOT NULL) NOT VALID'
  );
  await request(app)
    .delete(`/api/v1/horses/${horse.id}/photo`)
    .set(authHeader(adminToken))
    .expect(500);
  expect((await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } })).photoUrl).toBe(
    horse.photoUrl
  );
  await expectOnlyReferencedFiles();
});

it('une écriture disque partielle échouée est compensée avant toute référence SQL', async () => {
  writeFile.mockImplementationOnce(async (filename, bytes) => {
    written.add(String(filename));
    await fs.writeFile(filename, bytes.subarray(0, 5));
    throw Object.assign(new Error('Espace disque épuisé — fixture'), { code: 'ENOSPC' });
  });
  await expect(persistHorsePhoto(fixtureFile())).rejects.toThrow(/disque épuisé/);
  for (const file of written)
    expect(
      await fs.access(file).then(
        () => true,
        () => false
      )
    ).toBe(false);
});

it('ne supprime pas la photo encore référencée par un autre cheval', async () => {
  const horse = await photographedHorse();
  const other = await prisma.horse.create({
    data: { name: 'Référence partagée synthétique', photoUrl: horse.photoUrl },
  });
  await request(app).delete(`/api/v1/horses/${horse.id}`).set(authHeader(adminToken)).expect(204);
  expect(await present(other.photoUrl)).toBe(true);
  await expectOnlyReferencedFiles();
});

it('conserve cheval, photo et attribution historique de stage au lieu d’effacer silencieusement la monture', async () => {
  const horse = await photographedHorse();
  const rider = await prisma.rider.create({
    data: {
      familyId: await familyIdOf(client.id),
      firstName: 'Stage',
      lastName: 'Fictif',
      birthdate: new Date('2012-01-01'),
    },
  });
  const event = await prisma.event.create({
    data: {
      title: 'Historique synthétique',
      type: 'stage',
      startAt: new Date('2025-10-01T10:00:00Z'),
      endAt: new Date('2025-10-01T11:00:00Z'),
      capacity: 4,
    },
  });
  const registration = await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId: rider.id, horseId: horse.id, status: 'confirmed' },
  });
  await request(app).delete(`/api/v1/horses/${horse.id}`).set(authHeader(adminToken)).expect(409);
  expect(
    await prisma.eventRegistration.findUniqueOrThrow({ where: { id: registration.id } })
  ).toEqual(registration);
  expect(await present(horse.photoUrl)).toBe(true);
});

it('explique le refus de supprimer un cheval dont le carnet de santé est conservé', async () => {
  const horse = await photographedHorse();
  await prisma.horseHealthLog.create({
    data: {
      horseId: horse.id,
      authorId: admin.id,
      type: 'observation',
      notes: 'Observation synthétique',
      occurredAt: new Date(),
    },
  });
  await request(app).delete(`/api/v1/horses/${horse.id}`).set(authHeader(adminToken)).expect(409);
  expect(await present(horse.photoUrl)).toBe(true);
});

it.each(['affinity', 'incident'])(
  'conserve un cheval lié à un suivi %s et explique le refus',
  async (kind) => {
    const horse = await photographedHorse();
    if (kind === 'affinity') {
      const rider = await prisma.rider.create({
        data: {
          familyId: await familyIdOf(client.id),
          firstName: 'Affinité',
          lastName: 'Fictive',
          birthdate: new Date('2012-01-01'),
        },
      });
      await prisma.horseAffinity.create({ data: { horseId: horse.id, riderId: rider.id } });
    } else {
      await prisma.incident.create({
        data: {
          horseId: horse.id,
          reportedById: admin.id,
          severity: 'low',
          description: 'Incident synthétique',
          occurredAt: new Date(),
        },
      });
    }
    await request(app).delete(`/api/v1/horses/${horse.id}`).set(authHeader(adminToken)).expect(409);
    expect(await present(horse.photoUrl)).toBe(true);
  }
);
