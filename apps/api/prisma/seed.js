// @ts-check
/**
 * Seed de DÉVELOPPEMENT — jeu de données minimal mais complet pour travailler.
 *
 * Comptes (mot de passe commun : Equime!2026) :
 *   admin@equime.local  (admin)  · coach@equime.local (moniteur)
 *   lina@equime.local   (client) · alex@equime.local  (client)
 * 15 chevaux, 4 espaces, saison 2026–2027 zone B, jusqu'à 8 occurrences de cours hors vacances,
 * factures variées, événements, incident, mission bénévolat, conversation.
 *
 * Usage : base locale dédiée + confirmation explicite (voir docs/contrats/jeux-demo.md).
 */
import 'dotenv/config';

import { NOTIFICATION_TYPE_VALUES } from '@equime/shared';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client.js';
import { captureInvoiceIdentity } from '../src/lib/invoiceIdentity.js';
import { nextInvoiceNumber } from '../src/services/invoiceNumber.js';

import { seedDemoEvents } from './seed-events.js';
import { addMinutes, addWeeks, hashPassword, resetDatabase } from './seed-helpers.js';
import { assertDemoSeedEnvironment } from './seed-safety.js';
import {
  demoReferenceInstant,
  demoSeasonConfig,
  createDemoContracts,
  createDemoEnrollment,
  createDemoSeason,
  demoTeachingStarts,
} from './seed-school.js';

assertDemoSeedEnvironment();
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const PASSWORD = 'Equime!2026';

async function main() {
  const referenceInstant = demoReferenceInstant();
  const seasonConfig = demoSeasonConfig(referenceInstant);
  await resetDatabase(prisma);
  const passwordHash = await hashPassword(PASSWORD);

  // --- Abonnements & réductions ---
  const plans = await Promise.all(
    [
      {
        name: 'Découverte',
        sessionsPerWeek: 1,
        description: '1 séance par semaine',
      },
      {
        name: 'Classique',
        sessionsPerWeek: 2,
        description: '2 séances par semaine',
      },
      {
        name: 'Intensif',
        sessionsPerWeek: 3,
        description: '3 séances par semaine',
      },
    ].map((data) => prisma.subscriptionPlan.create({ data }))
  );
  const [planDecouverte, planClassique] = plans;
  const season = await createDemoSeason(prisma, plans, seasonConfig);

  await prisma.discountRule.createMany({
    data: [
      {
        label: 'Famille nombreuse',
        description: '2 cavaliers ou plus dans la famille',
        percentage: 10,
        minRiders: 2,
      },
      {
        label: 'Tribu',
        description: '3 cavaliers ou plus dans la famille',
        percentage: 15,
        minRiders: 3,
      },
    ],
  });

  // --- Utilisateurs ---
  const admin = await prisma.user.create({
    data: {
      email: 'admin@equime.local',
      passwordHash,
      firstName: 'Sophie',
      lastName: 'Marchand',
      role: 'admin',
    },
  });
  const coach = await prisma.user.create({
    data: {
      email: 'coach@equime.local',
      passwordHash,
      firstName: 'Julien',
      lastName: 'Berger',
      role: 'instructor',
    },
  });
  const lina = await prisma.user.create({
    data: {
      email: 'lina@equime.local',
      address: 'Adresse de démonstration Lina',
      passwordHash,
      firstName: 'Lina',
      lastName: 'Moreau',
      role: 'client',
      family: { create: {} },
    },
    include: { family: true },
  });
  const alex = await prisma.user.create({
    data: {
      email: 'alex@equime.local',
      address: 'Adresse de démonstration Alex',
      passwordHash,
      firstName: 'Alex',
      lastName: 'Fontaine',
      role: 'client',
      family: { create: {} },
    },
    include: { family: true },
  });
  const linaFamily = /** @type {NonNullable<typeof lina.family>} */ (lina.family);
  const alexFamily = /** @type {NonNullable<typeof alex.family>} */ (alex.family);

  // --- Cavaliers ---
  const emma = await prisma.rider.create({
    data: {
      familyId: linaFamily.id,
      firstName: 'Emma',
      lastName: 'Moreau',
      birthdate: new Date('2014-03-12'),
      level: 'galop_3',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'approved',
      medicalDeclaredAt: new Date(referenceInstant),
    },
  });
  const lucas = await prisma.rider.create({
    data: {
      familyId: linaFamily.id,
      firstName: 'Lucas',
      lastName: 'Moreau',
      birthdate: new Date('2017-09-02'),
      level: 'initiation',
      medicalCertificateStatus: 'pending',
    },
  });
  const chloe = await prisma.rider.create({
    data: {
      familyId: alexFamily.id,
      firstName: 'Chloé',
      lastName: 'Fontaine',
      birthdate: new Date('2010-06-25'),
      level: 'galop_5',
      medicalCertificateStatus: 'approved',
      licenseStatus: 'pending',
      medicalDeclaredAt: new Date(referenceInstant),
    },
  });
  await createDemoContracts(prisma, season, linaFamily.id, [emma, lucas], planClassique, 10);
  await createDemoContracts(prisma, season, alexFamily.id, [chloe], planDecouverte, 3);

  // --- Espaces ---
  const [manege, carriere, paddock] = await Promise.all(
    [
      { name: 'Manège principal', type: 'indoor', capacity: 12 },
      { name: 'Carrière de dressage', type: 'outdoor', capacity: 16 },
      { name: 'Paddock des poneys', type: 'paddock', capacity: 8 },
      { name: 'Écurie principale', type: 'stall', capacity: 16 },
    ].map((data) => prisma.space.create({ data: /** @type {any} */ (data) }))
  );

  // --- Cavalerie : 15 chevaux ---
  /** @type {Array<[string, string, number, string, string, string, number]>} */
  const horsesData = [
    // [nom, race, année, statut, minLevel, maxLevel, charge hebdo]
    ['Ouragan', 'Selle Français', 2015, 'fit', 'galop_3', 'galop_7', 6],
    ['Caramel', 'Poney Landais', 2016, 'fit', 'initiation', 'galop_2', 4],
    ['Tempête', 'Anglo-Arabe', 2013, 'fit', 'galop_4', 'galop_7', 8],
    ['Réglisse', 'Shetland', 2018, 'fit', 'initiation', 'galop_1', 3],
    ['Indigo', 'Connemara', 2014, 'fit', 'galop_2', 'galop_5', 5],
    ['Perle', 'Camargue', 2012, 'rest', 'galop_1', 'galop_4', 0],
    ['Eclair', 'Selle Français', 2011, 'fit', 'galop_5', 'galop_7', 7],
    ['Noisette', 'Poney Français de Selle', 2017, 'fit', 'initiation', 'galop_3', 5],
    ['Baron', 'Trotteur Français', 2010, 'unavailable', 'galop_3', 'galop_6', 0],
    ['Luna', 'Pottok', 2016, 'fit', 'initiation', 'galop_2', 4],
    ['Sultan', 'Pur-sang Arabe', 2013, 'injured', 'galop_4', 'galop_7', 0],
    ['Biscotte', 'Haflinger', 2015, 'fit', 'galop_1', 'galop_4', 6],
    ['Orion', 'KWPN', 2014, 'fit', 'galop_5', 'galop_7', 9],
    ['Pompon', 'Shetland', 2019, 'fit', 'initiation', 'galop_1', 2],
    ['Vénus', 'Lusitanien', 2012, 'fit', 'galop_3', 'galop_6', 5],
  ];
  const horses = [];
  for (const [name, breed, birthYear, status, minLevel, maxLevel] of horsesData) {
    horses.push(
      await prisma.horse.create({
        data: /** @type {any} */ ({
          name,
          breed,
          birthYear,
          status,
          minLevel,
          maxLevel,
          weeklyLoadHours: 0,
        }),
      })
    );
  }
  const byName = /** @param {string} n */ (n) => {
    const horse = horses.find((h) => h.name === n);
    if (!horse) throw new Error(`Cheval de seed introuvable : ${n}`);
    return horse;
  };

  // --- Affinités ---
  await prisma.horseAffinity.createMany({
    data: [
      { riderId: emma.id, horseId: byName('Indigo').id, affinity: 'favorite' },
      { riderId: emma.id, horseId: byName('Tempête').id, affinity: 'avoid' },
      { riderId: lucas.id, horseId: byName('Réglisse').id, affinity: 'favorite' },
      { riderId: lucas.id, horseId: byName('Pompon').id, affinity: 'favorite' },
      { riderId: chloe.id, horseId: byName('Eclair').id, affinity: 'favorite' },
      { riderId: chloe.id, horseId: byName('Caramel').id, affinity: 'avoid' },
    ],
  });

  // --- Carnet de santé ---
  await prisma.horseHealthLog.createMany({
    data: [
      {
        horseId: byName('Sultan').id,
        authorId: admin.id,
        type: 'veterinarian',
        notes: 'Tendinite antérieur droit — repos 6 semaines',
        occurredAt: addWeeks(new Date(referenceInstant), -2),
      },
      {
        horseId: byName('Perle').id,
        authorId: admin.id,
        type: 'farrier',
        notes: 'Ferrure complète',
        occurredAt: addWeeks(new Date(referenceInstant), -1),
      },
      {
        horseId: byName('Ouragan').id,
        authorId: coach.id,
        type: 'observation',
        notes: 'Légère raideur au trot, à surveiller',
        occurredAt: new Date(referenceInstant),
      },
    ],
  });

  // --- Cours : jusqu'à 8 occurrences par série, dans le calendrier publié ---
  // La série est portée par la 1re séance (parent) ; les 7 suivantes pointent parentCourseId.
  /** @type {Array<{title: string, weekday: number, hour: number, durationMin: number, spaceId: string, minLevel: string, maxLevel: string, capacity: number}>} */
  const seriesDefs = [
    {
      title: 'Baby poney',
      weekday: 3,
      hour: 10,
      durationMin: 45,
      spaceId: paddock.id,
      minLevel: 'initiation',
      maxLevel: 'galop_1',
      capacity: 6,
    },
    {
      title: 'Cours Galop 2-4',
      weekday: 3,
      hour: 14,
      durationMin: 60,
      spaceId: manege.id,
      minLevel: 'galop_2',
      maxLevel: 'galop_4',
      capacity: 10,
    },
    {
      title: 'Perfectionnement Galop 5+',
      weekday: 6,
      hour: 9,
      durationMin: 90,
      spaceId: carriere.id,
      minLevel: 'galop_5',
      maxLevel: 'galop_7',
      capacity: 8,
    },
  ];
  /** @type {Record<string, import('../generated/prisma/client.js').Course[]>} */
  const seriesSessions = {};
  for (const def of seriesDefs) {
    const starts = demoTeachingStarts(season, def.weekday, def.hour)
      .filter((start) => start > new Date(referenceInstant))
      .slice(0, 8);
    if (!starts.length) continue;
    const firstStart = starts[0];
    const recurrenceEndDate = starts.at(-1);
    const parent = await prisma.course.create({
      data: /** @type {any} */ ({
        title: def.title,
        instructorId: coach.id,
        spaceId: def.spaceId,
        startAt: firstStart,
        endAt: addMinutes(firstStart, def.durationMin),
        capacity: def.capacity,
        minLevel: def.minLevel,
        maxLevel: def.maxLevel,
        status: 'scheduled',
        recurrenceRule: 'weekly',
        recurrenceEndDate,
      }),
    });
    const sessions = [parent];
    for (const startAt of starts.slice(1)) {
      sessions.push(
        await prisma.course.create({
          data: /** @type {any} */ ({
            title: def.title,
            instructorId: coach.id,
            spaceId: def.spaceId,
            startAt,
            endAt: addMinutes(startAt, def.durationMin),
            capacity: def.capacity,
            minLevel: def.minLevel,
            maxLevel: def.maxLevel,
            status: 'scheduled',
            parentCourseId: parent.id,
          }),
        })
      );
    }
    seriesSessions[def.title] = sessions;
  }

  // --- Inscriptions débitées : les dossiers incomplets restent non inscrits ---
  for (const session of seriesSessions['Baby poney'] ?? []) {
    await createDemoEnrollment(prisma, season, session, lucas);
  }
  for (const session of (seriesSessions['Cours Galop 2-4'] ?? []).slice(0, 7)) {
    await createDemoEnrollment(prisma, season, session, emma);
  }
  for (const session of seriesSessions['Perfectionnement Galop 5+'] ?? []) {
    await createDemoEnrollment(prisma, season, session, chloe);
  }
  // Un cheval déjà attribué sur la prochaine séance d'Emma (exemple d'attribution)
  const nextEmmaSession = seriesSessions['Cours Galop 2-4']?.[0];
  if (nextEmmaSession)
    await prisma.courseEnrollment.update({
      where: { courseId_riderId: { courseId: nextEmmaSession.id, riderId: emma.id } },
      data: { horseId: byName('Indigo').id, horseAssignedAt: new Date(referenceInstant) },
    });
  if (nextEmmaSession)
    await prisma.horse.update({ where: { id: byName('Indigo').id }, data: { weeklyLoadHours: 1 } });

  // --- Événements explicitement organisés ---
  await seedDemoEvents(prisma, {
    season,
    reference: referenceInstant,
    instructorId: coach.id,
    spaceId: manege.id,
    competitionSpaceId: carriere.id,
  });

  // --- Factures variées ---
  const invoiceDefs = /** @type {const} */ ([
    {
      family: linaFamily,
      status: 'paid',
      label: 'Séance individuelle de démonstration',
      total: 8010,
      paidAt: addWeeks(new Date(referenceInstant), -3),
    },
    {
      family: linaFamily,
      status: 'sent',
      label: 'Cours particulier de démonstration',
      total: 8010,
      paidAt: null,
    },
    {
      family: linaFamily,
      status: 'draft',
      label: 'Stage vacances — Emma',
      total: 15000,
      paidAt: null,
    },
    {
      family: alexFamily,
      status: 'overdue',
      label: 'Séance individuelle de démonstration',
      total: 4900,
      paidAt: null,
    },
    {
      family: alexFamily,
      status: 'cancelled',
      label: 'Concours interne — annulation',
      total: 800,
      paidAt: null,
    },
  ]);
  for (const def of invoiceDefs) {
    await prisma.$transaction(async (tx) =>
      tx.invoice.create({
        data: {
          familyId: def.family.id,
          number: await nextInvoiceNumber(tx),
          status: def.status,
          issuedAt: def.status === 'draft' ? null : addWeeks(new Date(referenceInstant), -4),
          ...(def.status === 'draft'
            ? {}
            : {
                billingIdentity: await captureInvoiceIdentity(
                  tx,
                  def.family.id,
                  addWeeks(new Date(referenceInstant), -4)
                ),
              }),
          dueAt: def.status === 'draft' ? null : addWeeks(new Date(referenceInstant), -1),
          totalCents: def.total,
          paidAt: def.paidAt,
          items: {
            create: [
              { label: def.label, quantity: 1, unitCents: def.total, totalCents: def.total },
            ],
          },
        },
      })
    );
  }

  // --- Incident, bénévolat, messagerie ---
  await prisma.incident.create({
    data: {
      reportedById: coach.id,
      horseId: byName('Ouragan').id,
      riderId: emma.id,
      severity: 'low',
      description:
        'Ouragan a trébuché à l’abord d’une cavalette, sans chute. Cavalier et cheval OK.',
      occurredAt: addWeeks(new Date(referenceInstant), -1),
    },
  });

  const mission = await prisma.volunteerMission.create({
    data: {
      title: 'Préparation du concours interne',
      description: 'Montage des lices, décoration de la carrière, buvette.',
      startAt: addWeeks(new Date(referenceInstant), 5),
      slots: 6,
    },
  });
  await prisma.volunteerSignup.create({ data: { missionId: mission.id, userId: lina.id } });

  await prisma.conversation.create({
    data: {
      subject: 'Progression d’Emma',
      participants: { create: [{ userId: lina.id }, { userId: coach.id }] },
      messages: {
        create: [
          {
            senderId: lina.id,
            body: 'Bonjour Julien, comment se passe la préparation du Galop 4 pour Emma ?',
          },
          {
            senderId: coach.id,
            body: 'Bonjour Lina ! Très bien, elle est à l’aise au trot enlevé. On travaille le galop en équilibre.',
          },
        ],
      },
    },
  });

  // --- Préférences de notification (défauts explicites pour les 4 comptes) ---
  const users = [admin, coach, lina, alex];
  const types = NOTIFICATION_TYPE_VALUES;
  await prisma.notificationPreference.createMany({
    data: users.flatMap((user) => types.map((type) => ({ userId: user.id, type }))),
  });

  const counts = {
    users: await prisma.user.count(),
    horses: await prisma.horse.count(),
    spaces: await prisma.space.count(),
    courses: await prisma.course.count(),
    enrollments: await prisma.courseEnrollment.count(),
    invoices: await prisma.invoice.count(),
  };
  console.error('Seed dev terminé :', JSON.stringify(counts));
}

main()
  .catch((err) => {
    console.error('Échec du seed :', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
