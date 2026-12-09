import request from 'supertest';
import { afterAll, beforeEach, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';

import {
  accessTokenFor,
  authHeader,
  createUser,
  createBookingSeason,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

const app = createApp();
let token, instructors, spaces, slot;
beforeEach(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  const admin = await createUser({ role: 'admin', email: 'schedule-owner@test.fr' });
  token = await accessTokenFor(admin);
  instructors = [
    await createUser({ role: 'instructor', email: 'schedule-first@test.fr' }),
    await createUser({ role: 'instructor', email: 'schedule-second@test.fr' }),
  ];
  spaces = [];
  for (const name of ['Manège', 'Carrière'])
    spaces.push(await prisma.space.create({ data: { name, type: 'outdoor', capacity: 8 } }));
  // Les tests de concurrence restent hors changement d'heure ; les cas DST ont leurs dates explicites.
  const startAt = new Date('2027-01-12T10:00:00Z');
  await createBookingSeason(startAt);
  slot = {
    title: 'Cours ressources',
    instructorId: instructors[0].id,
    spaceId: spaces[0].id,
    capacity: 6,
    startAt: startAt.toISOString(),
    endAt: new Date(startAt.getTime() + 3600000).toISOString(),
    status: 'scheduled',
  };
});
afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});
function create(overrides = {}) {
  return request(app)
    .post('/api/v1/courses')
    .set(authHeader(token))
    .send({ ...slot, ...overrides });
}
function patch(id, input) {
  return request(app).patch(`/api/v1/courses/${id}`).set(authHeader(token)).send(input);
}
function changeSpace(input) {
  return request(app).patch(`/api/v1/spaces/${spaces[0].id}`).set(authHeader(token)).send(input);
}
function offset(hours) {
  return {
    startAt: new Date(new Date(slot.startAt).getTime() + hours * 3600000).toISOString(),
    endAt: new Date(new Date(slot.endAt).getTime() + hours * 3600000).toISOString(),
  };
}

it('refuse le même moniteur dans deux espaces simultanés et accepte les bornes contiguës', async () => {
  await create().expect(201);
  await create({ spaceId: spaces[1].id }).expect(409);
  await create({ spaceId: spaces[1].id, ...offset(1) }).expect(201);
});
it.each(['instructor', 'space'])(
  'sérialise deux créations concurrentes en conflit : %s',
  async (resource) => {
    const other =
      resource === 'instructor' ? { spaceId: spaces[1].id } : { instructorId: instructors[1].id };
    const responses = await Promise.all([create(), create(other)]);
    expect(responses.map((row) => row.status).sort()).toEqual([201, 409]);
    expect(await prisma.course.count()).toBe(1);
  }
);
it('permet les brouillons superposés mais refuse leur publication en conflit', async () => {
  await create().expect(201);
  const draft = await create({ spaceId: spaces[1].id, status: 'draft' }).expect(201);
  await patch(draft.body.course.id, { status: 'scheduled' }).expect(409);
  expect(
    (await prisma.course.findUniqueOrThrow({ where: { id: draft.body.course.id } })).status
  ).toBe('draft');
});
it('refuse un changement de moniteur occupé en conservant la référence originale', async () => {
  await create().expect(201);
  const second = await create({ instructorId: instructors[1].id, spaceId: spaces[1].id }).expect(
    201
  );
  await patch(second.body.course.id, { instructorId: instructors[0].id }).expect(409);
  expect(
    (await prisma.course.findUniqueOrThrow({ where: { id: second.body.course.id } })).instructorId
  ).toBe(instructors[1].id);
});
it('protège deux déplacements concurrents vers le même créneau', async () => {
  const first = await create().expect(201);
  const second = await create({ ...offset(2), spaceId: spaces[1].id }).expect(201);
  const responses = await Promise.all([
    patch(first.body.course.id, offset(4)),
    patch(second.body.course.id, offset(4)),
  ]);
  expect(responses.map((row) => row.status).sort()).toEqual([200, 409]);
  expect(await prisma.course.count({ where: { startAt: new Date(offset(4).startAt) } })).toBe(1);
});
it('ne crée aucune occurrence si un cours ultérieur bloque la série', async () => {
  await create({ ...offset(168), spaceId: spaces[1].id }).expect(201);
  await create({ recurrenceRule: 'weekly', recurrenceEndDate: offset(336).startAt }).expect(409);
  expect(await prisma.course.count()).toBe(1);
});
it('refuse une série dont les occurrences se chevauchent entre elles', async () => {
  await create({
    endAt: new Date(new Date(slot.startAt).getTime() + 8 * 86400000).toISOString(),
    recurrenceRule: 'weekly',
    recurrenceEndDate: offset(168).startAt,
  }).expect(409);
  expect(await prisma.course.count()).toBe(0);
});
it('libère le créneau lors du passage en brouillon sans inscription', async () => {
  const first = await create().expect(201);
  await patch(first.body.course.id, { status: 'draft' }).expect(200);
  await create().expect(201);
});
it.each(['banned', 'anonymizedAt'])(
  'refuse un moniteur indisponible à la création : %s',
  async (field) => {
    await prisma.user.update({
      where: { id: instructors[0].id },
      data: { [field]: field === 'banned' ? true : new Date() },
    });
    await create().expect(400);
    expect(await prisma.course.count()).toBe(0);
  }
);
it('refuse une capacité supérieure à l’espace, à la création et à la modification', async () => {
  await create({ capacity: 9 }).expect(409);
  const first = await create().expect(201);
  await patch(first.body.course.id, { capacity: 9 }).expect(409);
  expect(
    (await prisma.course.findUniqueOrThrow({ where: { id: first.body.course.id } })).capacity
  ).toBe(6);
});
it('préserve les espaces dont la capacité n’est pas renseignée', async () => {
  await prisma.space.update({ where: { id: spaces[0].id }, data: { capacity: null } });
  await create().expect(201);
  await changeSpace({ name: 'Capacité non renseignée' }).expect(200);
  await changeSpace({ capacity: 5 }).expect(409);
});
it('empêche de rendre un espace incompatible avec un cours programmé', async () => {
  await create().expect(201);
  await changeSpace({ capacity: 5 }).expect(409);
  await changeSpace({ type: 'stall' }).expect(409);
  await changeSpace({ capacity: 6, name: 'Manège renommé' }).expect(200);
});
it('sérialise la réduction de capacité d’espace avec la création d’un cours', async () => {
  const responses = await Promise.all([create(), changeSpace({ capacity: 5 })]);
  expect(responses.map((row) => row.status).sort()).toEqual(
    responses[0].status === 201 ? [201, 409] : [200, 409]
  );
  const space = await prisma.space.findUniqueOrThrow({ where: { id: spaces[0].id } });
  expect(
    await prisma.course.count({ where: { spaceId: space.id, capacity: { gt: space.capacity } } })
  ).toBe(0);
});
it('conserve les espaces de l’historique annulé et supprime un espace sans référence', async () => {
  await create({ status: 'cancelled' }).expect(201);
  await request(app).delete(`/api/v1/spaces/${spaces[0].id}`).set(authHeader(token)).expect(409);
  await request(app).delete(`/api/v1/spaces/${spaces[1].id}`).set(authHeader(token)).expect(204);
});

it('persiste les occurrences à 10 h de Marseille au passage à l’heure d’hiver', async () => {
  const result = await create({
    startAt: '2026-10-18T08:00:00Z',
    endAt: '2026-10-18T09:00:00Z',
    recurrenceRule: 'weekly',
    recurrenceEndDate: '2026-11-01T09:00:00Z',
  }).expect(201);
  const children = await prisma.course.findMany({
    where: { parentCourseId: result.body.course.id },
    orderBy: { startAt: 'asc' },
  });
  expect(children.map((row) => row.startAt.toISOString())).toEqual([
    '2026-10-25T09:00:00.000Z',
    '2026-11-01T09:00:00.000Z',
  ]);
});
it('détecte un conflit sur l’heure locale corrigée après le changement d’heure', async () => {
  await create({
    startAt: '2026-10-25T09:00:00Z',
    endAt: '2026-10-25T10:00:00Z',
    spaceId: spaces[1].id,
  }).expect(201);
  await create({
    startAt: '2026-10-18T08:00:00Z',
    endAt: '2026-10-18T09:00:00Z',
    recurrenceRule: 'weekly',
    recurrenceEndDate: '2026-11-01T09:00:00Z',
  }).expect(409);
  expect(await prisma.course.count()).toBe(1);
});
it('ne crée rien pour une occurrence ambiguë ou une série dépassant un an', async () => {
  await create({
    startAt: '2026-10-18T00:30:00Z',
    endAt: '2026-10-18T01:30:00Z',
    recurrenceRule: 'weekly',
    recurrenceEndDate: '2026-10-25T10:00:00Z',
  }).expect(400);
  await create({ recurrenceRule: 'weekly', recurrenceEndDate: '9999-01-01T10:00:00Z' }).expect(400);
  expect(await prisma.course.count()).toBe(0);
});

async function closeSchoolWeek() {
  const season = await createBookingSeason(new Date(slot.startAt));
  await prisma.schoolClosure.create({
    data: {
      seasonId: season.id,
      label: 'Fermeture test',
      startOn: new Date('2027-01-19'),
      resumeOn: new Date('2027-01-26'),
    },
  });
  return season;
}
it('exclut une semaine fermée, conserve la reprise et ne réserve pas ses ressources', async () => {
  await closeSchoolWeek();
  // Cours ponctuel historique dans la fermeture : il ne bloque pas une occurrence exclue.
  await prisma.course.create({
    data: {
      ...slot,
      spaceId: spaces[1].id,
      startAt: new Date(offset(168).startAt),
      endAt: new Date(offset(168).endAt),
    },
  });
  const result = await create({
    recurrenceRule: 'weekly',
    recurrenceEndDate: offset(504).startAt,
  }).expect(201);
  expect(result.body.course.seriesSummary).toEqual({ createdCount: 3, excludedCount: 1 });
  const children = await prisma.course.findMany({
    where: { parentCourseId: result.body.course.id },
    orderBy: { startAt: 'asc' },
  });
  expect(children.map((row) => row.startAt.toISOString())).toEqual([
    offset(336).startAt,
    offset(504).startAt,
  ]);
});
it('refuse un premier cours fermé, y compris pour une série brouillon, sans écriture', async () => {
  await closeSchoolWeek();
  for (const status of ['scheduled', 'draft'])
    await create({
      ...offset(168),
      status,
      recurrenceRule: 'weekly',
      recurrenceEndDate: offset(504).startAt,
    }).expect(400);
  expect(await prisma.course.count()).toBe(0);
});
it('refuse une série sans calendrier publié sans créer de parent', async () => {
  await prisma.schoolSeason.updateMany({ data: { publishedAt: null } });
  await create({ recurrenceRule: 'weekly', recurrenceEndDate: offset(336).startAt }).expect(400);
  expect(await prisma.course.count()).toBe(0);
});
it('refuse de prolonger une série hors de la saison du premier cours', async () => {
  await create({ recurrenceRule: 'weekly', recurrenceEndDate: '2027-07-01T10:00:00Z' }).expect(400);
  expect(await prisma.course.count()).toBe(0);
});
it('refuse une occurrence dont la durée franchit la fin de saison', async () => {
  await create({
    startAt: '2027-06-23T21:00:00Z',
    endAt: '2027-06-23T23:00:00Z',
    recurrenceRule: 'weekly',
    recurrenceEndDate: '2027-06-30T21:00:00Z',
  }).expect(400);
  expect(await prisma.course.count()).toBe(0);
});
it('protège le calendrier utilisé par une série jusqu’à son annulation', async () => {
  const season = await createBookingSeason(new Date(slot.startAt));
  const result = await create({
    recurrenceRule: 'weekly',
    recurrenceEndDate: offset(336).startAt,
  }).expect(201);
  await request(app)
    .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
    .set(authHeader(token))
    .send({})
    .expect(409);
  await request(app)
    .post(`/api/v1/courses/${result.body.course.id}/cancel`)
    .set(authHeader(token))
    .send({ cancelSeries: true })
    .expect(204);
  await request(app)
    .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
    .set(authHeader(token))
    .send({})
    .expect(200);
});
it('sérialise une création de série avec la reprise de son calendrier', async () => {
  const season = await createBookingSeason(new Date(slot.startAt));
  const responses = await Promise.all([
    create({ recurrenceRule: 'weekly', recurrenceEndDate: offset(336).startAt }),
    request(app)
      .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
      .set(authHeader(token))
      .send({}),
  ]);
  expect(responses.map((row) => row.status)).toEqual(
    responses[0].status === 201 ? [201, 409] : [400, 200]
  );
  const current = await prisma.schoolSeason.findUniqueOrThrow({ where: { id: season.id } });
  if (!current.publishedAt) expect(await prisma.course.count()).toBe(0);
});

it('refuse de déplacer une occurrence vide pendant une fermeture ou dans une autre saison', async () => {
  await closeSchoolWeek();
  const result = await create({
    recurrenceRule: 'weekly',
    recurrenceEndDate: offset(336).startAt,
  }).expect(201);
  const child = await prisma.course.findFirstOrThrow({
    where: { parentCourseId: result.body.course.id },
  });
  await patch(child.id, offset(168)).expect(400);
  await patch(child.id, { startAt: '2027-09-07T10:00:00Z', endAt: '2027-09-07T11:00:00Z' }).expect(
    400
  );
  expect((await prisma.course.findUniqueOrThrow({ where: { id: child.id } })).startAt).toEqual(
    child.startAt
  );
});
it('refuse de publier une occurrence historique brouillon dans une fermeture', async () => {
  await closeSchoolWeek();
  const result = await create({
    status: 'draft',
    recurrenceRule: 'weekly',
    recurrenceEndDate: offset(336).startAt,
  }).expect(201);
  const child = await prisma.course.findFirstOrThrow({
    where: { parentCourseId: result.body.course.id },
  });
  await prisma.course.update({
    where: { id: child.id },
    data: { startAt: new Date(offset(168).startAt), endAt: new Date(offset(168).endAt) },
  });
  await patch(child.id, { status: 'scheduled' }).expect(400);
  expect((await prisma.course.findUniqueOrThrow({ where: { id: child.id } })).status).toBe('draft');
});

it.each(['scheduled', 'draft'])(
  'refuse un cours ponctuel %s dans une fermeture',
  async (status) => {
    await closeSchoolWeek();
    await create({ ...offset(168), status }).expect(400);
    expect(await prisma.course.count()).toBe(0);
  }
);
it.each(['scheduled', 'draft'])(
  'refuse un cours ponctuel %s sans saison publiée',
  async (status) => {
    await prisma.schoolSeason.updateMany({ data: { publishedAt: null } });
    await create({ status }).expect(400);
    expect(await prisma.course.count()).toBe(0);
  }
);
it('refuse un déplacement ponctuel en fermeture sans modifier les horaires', async () => {
  await closeSchoolWeek();
  const created = await create().expect(201);
  await patch(created.body.course.id, offset(168)).expect(400);
  const unchanged = await prisma.course.findUniqueOrThrow({
    where: { id: created.body.course.id },
  });
  expect(unchanged.startAt.toISOString()).toBe(slot.startAt);
  expect(unchanged.endAt.toISOString()).toBe(slot.endAt);
});
it.each(['draft', 'cancelled'])(
  'refuse de réactiver un cours ponctuel historique %s en fermeture',
  async (status) => {
    await closeSchoolWeek();
    const legacy = await prisma.course.create({
      data: {
        ...slot,
        status,
        startAt: new Date(offset(168).startAt),
        endAt: new Date(offset(168).endAt),
      },
    });
    await patch(legacy.id, { status: 'scheduled' }).expect(400);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: legacy.id } })).status).toBe(
      status
    );
    // Une correction de libellé ne republie ni ne déplace ce créneau historique.
    await patch(legacy.id, { title: 'Libellé historique corrigé' }).expect(200);
  }
);
it('refuse de transformer un cours annulé en brouillon pendant une fermeture', async () => {
  await closeSchoolWeek();
  const legacy = await prisma.course.create({
    data: {
      ...slot,
      status: 'cancelled',
      startAt: new Date(offset(168).startAt),
      endAt: new Date(offset(168).endAt),
    },
  });
  await patch(legacy.id, { status: 'draft' }).expect(400);
});
it('préserve la borne de minuit et le jour de reprise des cours ponctuels', async () => {
  await closeSchoolWeek();
  await create({ startAt: '2027-01-18T22:00:00Z', endAt: '2027-01-18T23:00:00Z' }).expect(201);
  await create({ startAt: '2027-01-25T23:00:00Z', endAt: '2027-01-26T00:00:00Z' }).expect(201);
  await create({ startAt: '2027-06-30T21:00:00Z', endAt: '2027-06-30T22:00:00Z' }).expect(201);
  await create({ startAt: '2027-06-30T22:00:00Z', endAt: '2027-06-30T23:00:00Z' }).expect(400);
  expect(await prisma.course.count()).toBe(3);
});
it.each(['scheduled', 'draft'])(
  'protège le calendrier d’un cours ponctuel %s jusqu’à son annulation',
  async (status) => {
    const season = await createBookingSeason(new Date(slot.startAt));
    const created = await create({ status }).expect(201);
    const unpublish = () =>
      request(app)
        .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
        .set(authHeader(token))
        .send({});
    await unpublish().expect(409);
    await request(app)
      .post(`/api/v1/courses/${created.body.course.id}/cancel`)
      .set(authHeader(token))
      .send({})
      .expect(204);
    await unpublish().expect(200);
  }
);
it('sérialise la création ponctuelle et la reprise du calendrier', async () => {
  const season = await createBookingSeason(new Date(slot.startAt));
  const responses = await Promise.all([
    create(),
    request(app)
      .post(`/api/v1/admin/school-seasons/${season.id}/unpublish`)
      .set(authHeader(token))
      .send({}),
  ]);
  expect(responses.map((row) => row.status)).toEqual(
    responses[0].status === 201 ? [201, 409] : [400, 200]
  );
  const current = await prisma.schoolSeason.findUniqueOrThrow({ where: { id: season.id } });
  expect(await prisma.course.count()).toBe(current.publishedAt ? 1 : 0);
});
