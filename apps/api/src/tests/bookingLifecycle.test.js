import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { getHorse } from '../services/horseService.js';
import { getPlanningCached, invalidatePlanningCache } from '../services/planningCache.js';
import { clubDay } from '../services/sessionRights.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  createBookingContract,
  nextSchoolCourseStart,
  familyIdOf,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();
let clientToken;
let adminToken;
let familyId;
let course;
let rider;

beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  const admin = await createUser({ email: 'booking-admin@test.fr', role: 'admin' });
  const client = await createUser({ email: 'booking-client@test.fr', role: 'client' });
  adminToken = await accessTokenFor(admin);
  clientToken = await accessTokenFor(client);
  familyId = await familyIdOf(client.id);
  const space = await prisma.space.create({
    data: { name: 'Manège réservation', type: 'indoor', capacity: 12 },
  });
  const startAt = nextSchoolCourseStart();
  course = await prisma.course.create({
    data: {
      title: 'Cours réservation',
      instructorId: admin.id,
      spaceId: space.id,
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      capacity: 1,
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
      status: 'scheduled',
    },
  });
  rider = await createApprovedRider('Premier');
});

afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

async function createApprovedRider(firstName, riderFamilyId = familyId) {
  const result = await prisma.rider.create({
    data: {
      familyId: riderFamilyId,
      firstName,
      lastName: 'Test',
      birthdate: new Date('2012-06-01'),
      level: 'galop_2',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
    },
  });
  await createBookingContract(result.id, course.startAt);
  return result;
}

function enroll(token = clientToken, riderId = rider.id, force = false, courseId = course.id) {
  return request(app)
    .post(`/api/v1/courses/${courseId}/enrollments`)
    .set(authHeader(token))
    .send({ riderId, force });
}

function excuse(enrollmentId, token = clientToken) {
  return request(app)
    .patch(`/api/v1/courses/${course.id}/enrollments/${enrollmentId}/attendance`)
    .set(authHeader(token))
    .send({ attendance: 'excused' });
}

async function quota() {
  const result = await prisma.riderContract.aggregate({
    where: { rider: { familyId } },
    _sum: { remainingSessions: true },
  });
  return result._sum.remainingSessions;
}

async function currentContract() {
  return prisma.riderContract.findFirstOrThrow({ where: { riderId: rider.id } });
}

async function anotherCourse(overrides = {}) {
  return prisma.course.create({
    data: {
      title: 'Autre séance',
      instructorId: course.instructorId,
      spaceId: course.spaceId,
      startAt: new Date(course.startAt.getTime() + 3600000),
      endAt: new Date(course.endAt.getTime() + 3600000),
      capacity: 1,
      status: 'scheduled',
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
      ...overrides,
    },
  });
}

it('confirme la réservation et rétablit le planning après un refus Redis', async () => {
  const query = { from: course.startAt, to: course.endAt, scope: 'all' };
  const load = () => prisma.courseEnrollment.count({ where: { courseId: course.id } });
  expect(await getPlanningCached(query, load)).toBe(0);
  const set = redis.set.bind(redis);
  const publish = vi.spyOn(redis, 'set').mockImplementation((key, ...args) => {
    if (key === 'planning:revision')
      return Promise.reject(new Error('Cache indisponible en recette'));
    return set(key, ...args);
  });
  try {
    await enroll().expect(201);
    expect(await quota()).toBe(9);
    expect(await prisma.notification.count({ where: { type: 'course_enrolled' } })).toBe(1);
    expect(await getPlanningCached(query, load)).toBe(1);
  } finally {
    publish.mockRestore();
  }
  expect(await getPlanningCached(query, load)).toBe(1);
  expect(await getPlanningCached(query, async () => -1)).toBe(1);
  await enroll().expect(409);
  expect(await quota()).toBe(9);
});

it('reconstruit le planning après un redémarrage avant la reprise du cache', async () => {
  const query = { from: course.startAt, to: course.endAt, scope: 'all' };
  const load = () => prisma.courseEnrollment.count({ where: { courseId: course.id } });
  await invalidatePlanningCache();
  expect(await getPlanningCached(query, load)).toBe(0);
  const revision = await redis.get('planning:revision');
  const previousKeys = await redis.keys(`planning:${revision}:*:all`);
  expect(previousKeys).toHaveLength(1);

  const set = redis.set.bind(redis);
  const publish = vi.spyOn(redis, 'set').mockImplementation((key, ...args) => {
    if (key === 'planning:revision')
      return Promise.reject(new Error('Cache indisponible en recette'));
    return set(key, ...args);
  });
  try {
    await enroll().expect(201);
  } finally {
    publish.mockRestore();
  }

  // Recharger le module sans sa mémoire et conserver la même instance Redis.
  vi.resetModules();
  vi.doMock('../lib/redis.js', () => ({ redis }));
  try {
    const restarted = await import('../services/planningCache.js');
    expect(await redis.get('planning:revision')).toBe(revision);
    expect(await redis.get(previousKeys[0])).toBe('0');
    expect(await restarted.getPlanningCached(query, load)).toBe(1);
    expect(await restarted.getPlanningCached(query, async () => -1)).toBe(1);
    expect(await redis.get('planning:revision')).toBe(revision);
  } finally {
    vi.doUnmock('../lib/redis.js');
    vi.resetModules();
    await invalidatePlanningCache();
  }
  expect(await quota()).toBe(9);
});

it('garde une seule place et un seul débit pendant deux vagues de réservations', async () => {
  const candidates = [{ rider, token: clientToken }];
  for (let index = 2; index <= 12; index += 1) {
    const user = await createUser({ email: `booking-wave-${index}@example.invalid` });
    const participant = await createApprovedRider(`Cavalier ${index}`, await familyIdOf(user.id));
    candidates.push({ rider: participant, token: await accessTokenFor(user) });
  }

  const assertState = async (winner, released = null) => {
    const enrollments = await prisma.courseEnrollment.findMany({ where: { courseId: course.id } });
    expect(enrollments).toHaveLength(released ? 2 : 1);
    expect(enrollments.filter(({ releasedAt }) => !releasedAt)).toEqual([
      expect.objectContaining({ id: winner.id, riderId: winner.riderId, quotaDebited: true }),
    ]);
    if (released) {
      expect(enrollments.find(({ id }) => id === released.id)).toMatchObject({
        releasedAt: expect.any(Date),
        horseId: null,
      });
    }
    const contracts = await prisma.riderContract.findMany({
      where: { riderId: { in: candidates.map(({ rider }) => rider.id) } },
    });
    expect(contracts).toHaveLength(candidates.length);
    for (const contract of contracts) {
      const won = contract.riderId === winner.riderId;
      expect(contract.remainingSessions).toBe(won ? 9 : 10);
      if (won) expect(winner.riderContractId).toBe(contract.id);
    }
  };

  const bookLastPlace = async (entries) => {
    const started = performance.now();
    const responses = await Promise.all(entries.map(({ token, rider }) => enroll(token, rider.id)));
    const durationMs = Math.round(performance.now() - started);
    expect(responses.map(({ status }) => status).sort()).toEqual([
      201,
      ...entries.slice(1).map(() => 409),
    ]);
    const index = responses.findIndex(({ status }) => status === 201);
    for (const response of responses.filter(({ status }) => status === 409)) {
      expect(response.body.error.message).toBe('Ce cours est complet');
    }
    return {
      winner: responses[index].body.enrollment,
      owner: entries[index],
      durationMs,
    };
  };

  const first = await bookLastPlace(candidates);
  await assertState(first.winner);
  await excuse(first.winner.id, first.owner.token).expect(200);
  const second = await bookLastPlace(candidates.filter((entry) => entry !== first.owner));
  await assertState(second.winner, first.winner);
  expect(await prisma.notification.count({ where: { type: 'course_enrolled' } })).toBe(2);
  process.stdout.write(
    `Réservation simultanée : 12 demandes en ${first.durationMs} ms, puis 11 en ${second.durationMs} ms.\n`
  );
}, 15000);

it('réserve un autre cours pendant que le premier attend son verrou', async () => {
  const other = await anotherCourse();
  const otherRider = await createApprovedRider('Autre cavalier');
  let ready, release;
  const locked = new Promise((resolve) => {
    ready = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const hold = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "courses" WHERE id = ${course.id} FOR UPDATE`;
      ready();
      await gate;
    },
    { timeout: 10000 }
  );
  let pending;
  try {
    await Promise.race([locked, hold]);
    pending = enroll().then((response) => response);
    await expect
      .poll(async () => {
        const [result] = await prisma.$queryRaw`
        SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND query LIKE '%"courses"%FOR UPDATE%'
      `;
        return result.count;
      })
      .toBeGreaterThan(0);
    const response = await enroll(clientToken, otherRider.id, false, other.id)
      .timeout({ deadline: 2500 })
      .expect(201);
    expect(response.body.enrollment).toMatchObject({ courseId: other.id, riderId: otherRider.id });
    expect(await prisma.courseEnrollment.count({ where: { courseId: course.id } })).toBe(0);
  } finally {
    release();
    await hold;
    await pending;
  }
  expect((await pending).status).toBe(201);
  expect(await quota()).toBe(18);
}, 15000);

describe('Disponibilité du moniteur à la réservation', () => {
  async function assignCoach() {
    const coach = await createUser({ email: 'booking-coach@test.fr', role: 'instructor' });
    await prisma.course.update({ where: { id: course.id }, data: { instructorId: coach.id } });
    return coach;
  }

  it('réserve les présences et les montures au moniteur affecté et au club', async () => {
    const coach = await assignCoach();
    const assignedToken = await accessTokenFor(coach);
    const other = await createUser({
      email: 'booking-other-coach@example.invalid',
      role: 'instructor',
    });
    const otherToken = await accessTokenFor(other);
    const horse = await prisma.horse.create({ data: { name: 'Monture de recette' } });
    const booking = (await enroll().expect(201)).body.enrollment;
    const coursePath = `/api/v1/courses/${course.id}`;
    const bookingPath = `${coursePath}/enrollments/${booking.id}`;
    const operations = [
      (token) => request(app).get(`${coursePath}/enrollments`).set(authHeader(token)),
      (token) => request(app).get(`${bookingPath}/horse-options`).set(authHeader(token)),
      (token) =>
        request(app)
          .patch(`${bookingPath}/attendance`)
          .set(authHeader(token))
          .send({ attendance: 'present' }),
      (token) =>
        request(app)
          .patch(`${bookingPath}/horse`)
          .set(authHeader(token))
          .send({ horseId: horse.id }),
      (token) => request(app).post(`${coursePath}/assign-horses`).set(authHeader(token)),
    ];

    for (const operation of operations) await operation(otherToken).expect(404);
    const unchanged = await prisma.courseEnrollment.findUniqueOrThrow({
      where: { id: booking.id },
    });
    expect(unchanged).toMatchObject({ attendance: 'pending', horseId: null, releasedAt: null });
    expect(await quota()).toBe(9);

    for (const operation of operations) await operation(assignedToken).expect(200);
    await operations[0](adminToken).expect(200);
    await prisma.course.update({ where: { id: course.id }, data: { instructorId: other.id } });
    for (const operation of operations) await operation(assignedToken).expect(404);
    await operations[0](otherToken).expect(200);
    const updated = await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: booking.id } });
    expect(updated).toMatchObject({ attendance: 'present', horseId: horse.id });
    expect(await quota()).toBe(9);
  });

  it.each([{ banned: true }, { anonymizedAt: new Date() }, { role: 'client' }])(
    'refuse une nouvelle inscription sans débiter et retire la proposition : %j',
    async (data) => {
      const coach = await assignCoach();
      await prisma.user.update({ where: { id: coach.id }, data });
      const available = await request(app)
        .get('/api/v1/courses/enrollable')
        .set(authHeader(clientToken))
        .expect(200);
      expect(available.body.courses.map((entry) => entry.id)).not.toContain(course.id);
      await enroll().expect(409);
      await enroll(adminToken, rider.id, true).expect(409);
      expect(await quota()).toBe(10);
      expect(await prisma.courseEnrollment.count()).toBe(0);
      expect(await prisma.notification.count({ where: { type: 'course_enrolled' } })).toBe(0);
    }
  );

  it('préserve la réservation existante et permet son absence malgré une suspension', async () => {
    const coach = await assignCoach();
    const booking = (await enroll().expect(201)).body.enrollment;
    await prisma.user.update({ where: { id: coach.id }, data: { banned: true } });
    expect(
      await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: booking.id } })
    ).toMatchObject({ releasedAt: null, quotaDebited: true });
    expect(await quota()).toBe(9);
    await excuse(booking.id).expect(200);
    expect(await quota()).toBe(10);
    await enroll().expect(409);
    expect(
      (await prisma.courseEnrollment.findUniqueOrThrow({ where: { id: booking.id } })).releasedAt
    ).not.toBeNull();
  });

  it('rend la proposition réservable après remplacement explicite par un responsable actif', async () => {
    const coach = await assignCoach();
    await prisma.user.update({ where: { id: coach.id }, data: { banned: true } });
    await enroll().expect(409);
    const replacement = await createUser({
      email: 'booking-replacement@test.fr',
      role: 'instructor',
    });
    await request(app)
      .patch(`/api/v1/courses/${course.id}`)
      .set(authHeader(adminToken))
      .send({ instructorId: replacement.id })
      .expect(200);
    const available = await request(app)
      .get('/api/v1/courses/enrollable')
      .set(authHeader(clientToken))
      .expect(200);
    expect(available.body.courses.map((entry) => entry.id)).toContain(course.id);
    await enroll().expect(201);
    expect(await quota()).toBe(9);
  });

  it('attend une suspension concurrente puis refuse sans créer de réservation ni débit', async () => {
    const coach = await assignCoach();
    let locked, release;
    const ready = new Promise((resolve) => {
      locked = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const ban = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${coach.id} FOR UPDATE`;
        await tx.user.update({ where: { id: coach.id }, data: { banned: true } });
        locked();
        await gate;
      },
      { timeout: 10000 }
    );
    await ready;
    const attempt = enroll().then((response) => response);
    try {
      await expect
        .poll(async () => {
          const rows =
            await prisma.$queryRaw`SELECT COUNT(*)::int AS count FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%FOR SHARE OF u%'`;
          return rows[0].count;
        })
        .toBeGreaterThan(0);
    } finally {
      release();
      await ban;
    }
    expect((await attempt).status).toBe(409);
    expect(await quota()).toBe(10);
    expect(await prisma.courseEnrollment.count()).toBe(0);
  });
});

describe('Modification cohérente des cours', () => {
  function patch(input) {
    return request(app)
      .patch(`/api/v1/courses/${course.id}`)
      .set(authHeader(adminToken))
      .send(input);
  }

  it.each(['startAt', 'endAt'])(
    'rejette une date isolée qui inverse la durée : %s',
    async (field) => {
      const invalid = field === 'startAt' ? course.endAt : course.startAt;
      await patch({ [field]: invalid.toISOString() }).expect(400);
      const stored = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
      expect(stored.startAt).toEqual(course.startAt);
      expect(stored.endAt).toEqual(course.endAt);
    }
  );

  it.each([{ minLevel: 'galop_5' }, { maxLevel: 'initiation' }])(
    'rejette une plage inversée : %j',
    async (input) => {
      await patch(input).expect(400);
    }
  );

  it('conserve les horaires, niveaux, état et droits lors du renommage', async () => {
    await enroll().expect(201);
    const renamed = await patch({ title: 'Cours renommé' }).expect(200);
    expect(renamed.body.course).toMatchObject({
      title: 'Cours renommé',
      status: 'scheduled',
      minLevel: 'galop_1',
      maxLevel: 'galop_3',
    });
    expect((await currentContract()).remainingSessions).toBe(9);
  });

  it('refuse une baisse de capacité sous les inscriptions actives mais ignore les places libérées', async () => {
    await patch({ capacity: 2 }).expect(200);
    const second = await createApprovedRider('Second');
    await enroll().expect(201);
    const booking = await enroll(clientToken, second.id).expect(201);
    await patch({ capacity: 1 }).expect(409);
    await excuse(booking.body.enrollment.id).expect(200);
    await patch({ capacity: 1 }).expect(200);
  });

  it('ne masque pas un cours réservé et ne rend pas son niveau incompatible', async () => {
    await enroll().expect(201);
    await patch({ status: 'draft' }).expect(409);
    await patch({ minLevel: 'galop_3' }).expect(409);
    await patch({ minLevel: 'galop_2', maxLevel: 'galop_2' }).expect(200);
    expect((await currentContract()).remainingSessions).toBe(9);
  });

  it('refuse un client comme moniteur et une référence inexistante', async () => {
    const family = await prisma.family.findUniqueOrThrow({ where: { id: familyId } });
    await patch({ instructorId: family.userId }).expect(400);
    await patch({ instructorId: 'inexistant' }).expect(400);
  });

  it('ne déplace pas un débit dans une fermeture ou une autre saison', async () => {
    await enroll().expect(201);
    const contract = await currentContract();
    const nextDay = new Date(clubDay(course.startAt).getTime() + 86400000);
    await prisma.schoolClosure.create({
      data: {
        seasonId: contract.seasonId,
        label: 'Fermeture',
        startOn: nextDay,
        resumeOn: new Date(nextDay.getTime() + 86400000),
      },
    });
    await patch({
      startAt: new Date(course.startAt.getTime() + 86400000),
      endAt: new Date(course.endAt.getTime() + 86400000),
    }).expect(400);
    const futureStart = new Date(`${contract.expiresOn.getUTCFullYear()}-09-05T10:00:00Z`);
    await createBookingContract(rider.id, futureStart);
    await patch({ startAt: futureStart, endAt: new Date(futureStart.getTime() + 3600000) }).expect(
      409
    );
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: contract.id } }))
        .remainingSessions
    ).toBe(9);
  });

  it('protège la charge des chevaux contre une modification de durée', async () => {
    const booking = await enroll().expect(201);
    const horse = await prisma.horse.create({
      data: { name: 'Cheval déplacement', status: 'fit', weeklyLoadHours: 1 },
    });
    await prisma.courseEnrollment.update({
      where: { id: booking.body.enrollment.id },
      data: { horseId: horse.id },
    });
    await patch({ endAt: new Date(course.endAt.getTime() + 3600000) }).expect(409);
    expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(1);
  });

  it('sérialise deux PATCH individuellement valides mais incompatibles ensemble', async () => {
    const responses = await Promise.all([
      patch({ startAt: new Date(course.startAt.getTime() + 40 * 60000) }),
      patch({ endAt: new Date(course.startAt.getTime() + 20 * 60000) }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
    const stored = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
    expect(stored.endAt.getTime()).toBeGreaterThan(stored.startAt.getTime());
  });

  it('sérialise la baisse de capacité avec une inscription concurrente', async () => {
    await patch({ capacity: 2 }).expect(200);
    await enroll().expect(201);
    const second = await createApprovedRider('Second');
    const [modified, booked] = await Promise.all([
      patch({ capacity: 1 }),
      enroll(clientToken, second.id),
    ]);
    expect([
      [200, 409],
      [409, 201],
    ]).toContainEqual([modified.status, booked.status]);
    const stored = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
    const count = await prisma.courseEnrollment.count({
      where: { courseId: course.id, releasedAt: null },
    });
    expect(count).toBeLessThanOrEqual(stored.capacity);
  });
});

describe('Créneaux individuels et déplacements', () => {
  async function overlappingCourse() {
    const space = await prisma.space.create({
      data: { name: 'Autre manège', type: 'indoor', capacity: 12 },
    });
    return anotherCourse({
      spaceId: space.id,
      startAt: new Date(course.startAt.getTime() + 30 * 60000),
      endAt: new Date(course.endAt.getTime() + 30 * 60000),
    });
  }

  it('ne réserve pas deux cours qui se chevauchent même dans des espaces différents', async () => {
    const other = await overlappingCourse();
    const booking = await enroll().expect(201);
    await request(app)
      .post(`/api/v1/courses/${other.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(409);
    const available = await request(app)
      .get('/api/v1/courses/enrollable')
      .set(authHeader(clientToken))
      .expect(200);
    expect(available.body.courses.map((entry) => entry.id)).not.toContain(other.id);
    expect((await currentContract()).remainingSessions).toBe(9);
    await excuse(booking.body.enrollment.id).expect(200);
    await request(app)
      .post(`/api/v1/courses/${other.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(201);
  });

  it('ne peut pas contourner le conflit individuel en forçant l’inscription', async () => {
    const other = await overlappingCourse();
    await enroll().expect(201);
    await request(app)
      .post(`/api/v1/courses/${other.id}/enrollments`)
      .set(authHeader(adminToken))
      .send({ riderId: rider.id, force: true })
      .expect(409);
  });

  it('sérialise deux inscriptions simultanées sur des cours différents qui se chevauchent', async () => {
    const other = await overlappingCourse();
    const responses = await Promise.all([
      enroll(),
      request(app)
        .post(`/api/v1/courses/${other.id}/enrollments`)
        .set(authHeader(clientToken))
        .send({ riderId: rider.id }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await currentContract()).remainingSessions).toBe(9);
  });

  it('autorise les séances adjacentes et refuse de déplacer la première sur la seconde', async () => {
    const other = await anotherCourse();
    await enroll().expect(201);
    await request(app)
      .post(`/api/v1/courses/${other.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(201);
    await request(app)
      .patch(`/api/v1/courses/${course.id}`)
      .set(authHeader(adminToken))
      .send({ endAt: new Date(course.endAt.getTime() + 30 * 60000) })
      .expect(409);
    expect((await currentContract()).remainingSessions).toBe(8);
  });

  it('déplace une séance dans la même saison et notifie une seule fois la famille de deux enfants', async () => {
    await prisma.course.update({ where: { id: course.id }, data: { capacity: 2 } });
    const second = await createApprovedRider('Second');
    await enroll().expect(201);
    await enroll(clientToken, second.id).expect(201);
    const startAt = new Date(course.startAt.getTime() + 2 * 3600000);
    const endAt = new Date(course.endAt.getTime() + 2 * 3600000);
    await request(app)
      .patch(`/api/v1/courses/${course.id}`)
      .set(authHeader(adminToken))
      .send({ startAt, endAt })
      .expect(200);
    expect(await prisma.notification.count({ where: { title: 'Créneau de cours modifié' } })).toBe(
      1
    );
    expect(await quota()).toBe(18);
    await request(app)
      .patch(`/api/v1/courses/${course.id}`)
      .set(authHeader(adminToken))
      .send({ startAt, endAt })
      .expect(200);
    expect(await prisma.notification.count({ where: { title: 'Créneau de cours modifié' } })).toBe(
      1
    );
  });
});

describe('Droits individuels et calendrier scolaire', () => {
  it('refuse une réservation sans contrat même si l’ancien quota familial est élevé', async () => {
    await prisma.riderContract.deleteMany({ where: { riderId: rider.id } });
    await prisma.family.update({ where: { id: familyId }, data: { sessionQuota: 9999 } });
    const response = await enroll();
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/engagement de ce cavalier/);
    expect(await prisma.courseEnrollment.count()).toBe(0);
    expect(
      (await request(app).get('/api/v1/courses/enrollable').set(authHeader(clientToken))).body
        .courses
    ).toHaveLength(0);
  });

  it('n’emprunte aucune séance au frère ou à la sœur du cavalier', async () => {
    const contract = await currentContract();
    await prisma.riderContract.update({
      where: { id: contract.id },
      data: { remainingSessions: 0 },
    });
    const second = await createApprovedRider('Second');
    await enroll().expect(400);
    const available = await request(app)
      .get('/api/v1/courses/enrollable')
      .set(authHeader(clientToken));
    expect(available.body.courses[0].eligibleRiderIds).toEqual([second.id]);
    const booking = await enroll(clientToken, second.id).expect(201);
    const secondContract = await prisma.riderContract.findFirstOrThrow({
      where: { riderId: second.id },
    });
    expect(secondContract.remainingSessions).toBe(9);
    expect(booking.body.enrollment.riderContractId).toBe(secondContract.id);
    await excuse(booking.body.enrollment.id).expect(200);
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: contract.id } }))
        .remainingSessions
    ).toBe(0);
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: secondContract.id } }))
        .remainingSessions
    ).toBe(10);
  });

  it('ne dépense pas deux fois la dernière séance sur deux cours concurrents', async () => {
    const contract = await currentContract();
    await prisma.riderContract.update({
      where: { id: contract.id },
      data: { remainingSessions: 1 },
    });
    const other = await anotherCourse();
    const responses = await Promise.all([
      enroll(),
      request(app)
        .post(`/api/v1/courses/${other.id}/enrollments`)
        .set(authHeader(clientToken))
        .send({ riderId: rider.id }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 400]);
    expect((await currentContract()).remainingSessions).toBe(0);
    expect(await prisma.courseEnrollment.count({ where: { quotaDebited: true } })).toBe(1);
    expect((await prisma.family.findUniqueOrThrow({ where: { id: familyId } })).sessionQuota).toBe(
      10
    );
  });

  it('bloque une fermeture pour le client et le forçage gratuit du secrétariat', async () => {
    const contract = await currentContract();
    const day = clubDay(course.startAt);
    await prisma.schoolClosure.create({
      data: {
        seasonId: contract.seasonId,
        label: 'Vacances',
        startOn: day,
        resumeOn: new Date(day.getTime() + 86400000),
      },
    });
    await enroll().expect(400);
    await enroll(adminToken, rider.id, true).expect(400);
    expect((await currentContract()).remainingSessions).toBe(10);
    expect(
      (await request(app).get('/api/v1/courses/enrollable').set(authHeader(clientToken))).body
        .courses
    ).toHaveLength(0);
  });

  it('utilise le jour de Marseille, pas le jour UTC, pour vérifier les vacances', async () => {
    const contract = await currentContract();
    const day = clubDay(course.startAt);
    const next = new Date(day.getTime() + 86400000);
    await prisma.course.update({
      where: { id: course.id },
      data: {
        startAt: new Date(`${day.toISOString().slice(0, 10)}T23:30:00Z`),
        endAt: new Date(`${next.toISOString().slice(0, 10)}T00:30:00Z`),
      },
    });
    await prisma.schoolClosure.create({
      data: {
        seasonId: contract.seasonId,
        label: 'Jour fermé',
        startOn: next,
        resumeOn: new Date(next.getTime() + 86400000),
      },
    });
    await enroll().expect(400);
  });

  it('autorise le jour de reprise mais refuse un cours qui déborde sur une fermeture', async () => {
    const contract = await currentContract();
    const day = clubDay(course.startAt);
    await prisma.schoolClosure.create({
      data: {
        seasonId: contract.seasonId,
        label: 'Veille',
        startOn: new Date(day.getTime() - 86400000),
        resumeOn: day,
      },
    });
    const booking = await enroll().expect(201);
    await excuse(booking.body.enrollment.id).expect(200);
    await prisma.schoolClosure.create({
      data: {
        seasonId: contract.seasonId,
        label: 'Lendemain',
        startOn: new Date(day.getTime() + 86400000),
        resumeOn: new Date(day.getTime() + 172800000),
      },
    });
    await prisma.course.update({
      where: { id: course.id },
      data: { endAt: new Date(day.getTime() + 172800000) },
    });
    await enroll().expect(400);
  });

  it('autorise un rattrapage après le trimestre, uniquement jusqu’à la fin de sa saison', async () => {
    const contract = await currentContract();
    const beforeCourse = new Date(clubDay(course.startAt).getTime() - 86400000);
    await prisma.riderContract.update({
      where: { id: contract.id },
      data: { period: 1, paymentCount: 1, endsOn: beforeCourse },
    });
    const booking = await enroll().expect(201);
    expect(booking.body.enrollment.riderContractId).toBe(contract.id);
    await excuse(booking.body.enrollment.id).expect(200);
    await prisma.course.update({
      where: { id: course.id },
      data: {
        startAt: new Date(contract.expiresOn.getTime() + 86400000 + 36000000),
        endAt: new Date(contract.expiresOn.getTime() + 86400000 + 39600000),
      },
    });
    await enroll().expect(400);
    await enroll(adminToken, rider.id, true).expect(400);
    expect((await currentContract()).remainingSessions).toBe(10);
  });

  it('empêche PostgreSQL de relier le débit d’un enfant au contrat d’un autre', async () => {
    const contract = await currentContract();
    const second = await createApprovedRider('Second');
    await expect(
      prisma.courseEnrollment.create({
        data: {
          courseId: course.id,
          riderId: second.id,
          riderContractId: contract.id,
          quotaDebited: true,
        },
      })
    ).rejects.toMatchObject({ code: 'P2003' });
    expect(await prisma.courseEnrollment.count()).toBe(0);
  });

  it('une inscription historique sans débit identifié ne crée aucun crédit lors de l’absence', async () => {
    const legacy = await prisma.courseEnrollment.create({
      data: { courseId: course.id, riderId: rider.id },
    });
    await excuse(legacy.id).expect(200);
    expect((await currentContract()).remainingSessions).toBe(10);
    expect((await prisma.family.findUniqueOrThrow({ where: { id: familyId } })).sessionQuota).toBe(
      10
    );
  });
});

describe('Isolation entre saisons', () => {
  it('ne reporte pas les séances restantes sur une nouvelle saison', async () => {
    const old = await currentContract();
    const nextYear = old.expiresOn.getUTCFullYear();
    const nextStart = new Date(`${nextYear}-09-05T10:00:00Z`);
    const newer = await createBookingContract(rider.id, nextStart, 5);
    await prisma.riderContract.update({ where: { id: newer.id }, data: { remainingSessions: 0 } });
    const futureCourse = await anotherCourse({
      startAt: nextStart,
      endAt: new Date(nextStart.getTime() + 3600000),
    });
    await request(app)
      .post(`/api/v1/courses/${futureCourse.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(400);
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: old.id } })).remainingSessions
    ).toBe(10);
    expect(
      (await prisma.riderContract.findUniqueOrThrow({ where: { id: newer.id } })).remainingSessions
    ).toBe(0);
  });
});

describe('Cycle de réservation et restitution des séances', () => {
  it('une annulation par PATCH suit aussi la restitution métier', async () => {
    await enroll().expect(201);
    const response = await request(app)
      .patch(`/api/v1/courses/${course.id}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(response.body.course.status).toBe('cancelled');
    expect(await quota()).toBe(10);
    expect(await prisma.courseEnrollment.count({ where: { releasedAt: null } })).toBe(0);
  });

  it('une annulation de cours simultanée à une absence ne restitue qu’une séance', async () => {
    const booking = await enroll().expect(201);
    const responses = await Promise.all([
      excuse(booking.body.enrollment.id),
      request(app).post(`/api/v1/courses/${course.id}/cancel`).set(authHeader(adminToken)).send({}),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 204]);
    expect(await quota()).toBe(10);
    await request(app)
      .post(`/api/v1/courses/${course.id}/cancel`)
      .set(authHeader(adminToken))
      .send({})
      .expect(204);
    expect(await quota()).toBe(10);
  });

  it('annule les séances futures d’une série depuis un enfant et rend leurs débits', async () => {
    await prisma.course.update({
      where: { id: course.id },
      data: {
        recurrenceRule: 'weekly',
        recurrenceEndDate: new Date(course.startAt.getTime() + 14 * 86400000),
      },
    });
    const child = await prisma.course.create({
      data: {
        title: 'Enfant',
        instructorId: course.instructorId,
        spaceId: course.spaceId,
        startAt: new Date(course.startAt.getTime() + 7 * 86400000),
        endAt: new Date(course.endAt.getTime() + 7 * 86400000),
        capacity: 1,
        status: 'scheduled',
        parentCourseId: course.id,
      },
    });
    await enroll().expect(201);
    await request(app)
      .post(`/api/v1/courses/${child.id}/enrollments`)
      .set(authHeader(clientToken))
      .send({ riderId: rider.id })
      .expect(201);
    expect(await quota()).toBe(8);
    await request(app)
      .post(`/api/v1/courses/${child.id}/cancel`)
      .set(authHeader(adminToken))
      .send({ cancelSeries: true })
      .expect(204);
    expect(await quota()).toBe(10);
    expect(await prisma.course.count({ where: { status: 'cancelled' } })).toBe(2);
    expect(await prisma.courseEnrollment.count({ where: { releasedAt: null } })).toBe(0);
  });

  it('rend une seule séance pour deux absences simultanées et libère place et cheval', async () => {
    const booking = await enroll().expect(201);
    expect(await quota()).toBe(9);
    const horse = await prisma.horse.create({
      data: {
        name: 'Cheval test',
        status: 'fit',
        minLevel: 'initiation',
        maxLevel: 'galop_7',
        maxWeeklyLoadHours: 10,
      },
    });
    await request(app)
      .post(`/api/v1/courses/${course.id}/assign-horses`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(
      (
        await prisma.courseEnrollment.findUniqueOrThrow({
          where: { id: booking.body.enrollment.id },
        })
      ).horseId
    ).toBe(horse.id);

    const responses = await Promise.all([
      excuse(booking.body.enrollment.id),
      excuse(booking.body.enrollment.id),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await quota()).toBe(10);
    const stored = await prisma.courseEnrollment.findUniqueOrThrow({
      where: { id: booking.body.enrollment.id },
    });
    expect(stored.horseId).toBeNull();
    expect(stored.horseAssignedAt).toBeNull();
    expect(stored.releasedAt).not.toBeNull();
    expect(stored.quotaDebited).toBe(false);
    expect((await getHorse(horse.id, course.startAt)).weeklyLoadHours).toBe(0);
    const detail = await request(app)
      .get(`/api/v1/courses/${course.id}`)
      .set(authHeader(clientToken));
    expect(detail.body.course._count.enrollments).toBe(0);
    const available = await request(app)
      .get('/api/v1/courses/enrollable')
      .set(authHeader(clientToken));
    expect(available.body.courses.map((entry) => entry.id)).toContain(course.id);
    const publicCourses = await request(app).get('/api/v1/public/courses');
    expect(
      publicCourses.body.courses?.find((entry) => entry.id === course.id)?.remainingSpots
    ).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'rider_absence' } })).toBe(1);
    const assignment = await request(app)
      .post(`/api/v1/courses/${course.id}/assign-horses`)
      .set(authHeader(adminToken));
    expect(assignment.body.assignments).toHaveLength(0);
  });

  it('ne crédite pas une inscription forcée qui n’a consommé aucune séance', async () => {
    const booking = await enroll(adminToken, rider.id, true).expect(201);
    await excuse(booking.body.enrollment.id).expect(200);
    expect(await quota()).toBe(10);
  });

  it('permet de se réinscrire après une absence, puis de rendre la nouvelle séance', async () => {
    const booking = await enroll().expect(201);
    await excuse(booking.body.enrollment.id).expect(200);
    const rebooking = await enroll().expect(201);
    expect(rebooking.body.enrollment.id).toBe(booking.body.enrollment.id);
    expect(rebooking.body.enrollment.attendance).toBe('pending');
    expect(rebooking.body.enrollment.releasedAt).toBeNull();
    expect(await quota()).toBe(9);
    await excuse(rebooking.body.enrollment.id).expect(200);
    expect(await quota()).toBe(10);
  });

  it('autorise un autre cavalier à prendre la place libérée', async () => {
    const second = await createApprovedRider('Second');
    const booking = await enroll().expect(201);
    await excuse(booking.body.enrollment.id).expect(200);
    await enroll(clientToken, second.id).expect(201);
    await enroll().expect(409);
    expect(await quota()).toBe(19);
  });

  it('ne réactive pas une réservation libérée en modifiant seulement la présence', async () => {
    const booking = await enroll().expect(201);
    await excuse(booking.body.enrollment.id).expect(200);
    await request(app)
      .patch(`/api/v1/courses/${course.id}/enrollments/${booking.body.enrollment.id}/attendance`)
      .set(authHeader(adminToken))
      .send({ attendance: 'present' })
      .expect(409);
    expect(await quota()).toBe(10);
    await request(app)
      .patch(`/api/v1/courses/${course.id}/enrollments/${booking.body.enrollment.id}/horse`)
      .set(authHeader(adminToken))
      .send({ horseId: 'unknown' })
      .expect(404);
  });

  it('empêche deux cavaliers de prendre simultanément la dernière place', async () => {
    const second = await createApprovedRider('Second');
    const responses = await Promise.all([enroll(), enroll(clientToken, second.id)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await quota()).toBe(19);
    expect(await prisma.courseEnrollment.count({ where: { courseId: course.id } })).toBe(1);
  });

  it('ne débite qu’une séance pour deux inscriptions simultanées du même cavalier', async () => {
    const responses = await Promise.all([enroll(), enroll()]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await quota()).toBe(9);
  });

  it.each(['completed', 'ongoing'])('refuse les inscriptions à un cours %s', async (status) => {
    await prisma.course.update({ where: { id: course.id }, data: { status } });
    await enroll().expect(400);
    await enroll(adminToken, rider.id, true).expect(400);
    expect(await quota()).toBe(10);
  });

  it('refuse une inscription après le début, même en mode forcé', async () => {
    await prisma.course.update({
      where: { id: course.id },
      data: { startAt: new Date(Date.now() - 1000) },
    });
    await enroll().expect(400);
    await enroll(adminToken, rider.id, true).expect(400);
    expect(await quota()).toBe(10);
  });

  it('une présence excusée après le début ne rend pas de séance ni de place', async () => {
    const booking = await enroll().expect(201);
    await prisma.course.update({
      where: { id: course.id },
      data: { startAt: new Date(Date.now() - 1000) },
    });
    await excuse(booking.body.enrollment.id).expect(400);
    await excuse(booking.body.enrollment.id, adminToken).expect(200);
    expect(await quota()).toBe(9);
    const stored = await prisma.courseEnrollment.findUniqueOrThrow({
      where: { id: booking.body.enrollment.id },
    });
    expect(stored.releasedAt).toBeNull();
  });
});
