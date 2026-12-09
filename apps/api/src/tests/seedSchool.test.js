import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { eventWorkHours } from '@equime/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { demoStageDates } from '../../prisma/seed-events.js';
import { resetDatabase } from '../../prisma/seed-helpers.js';
import { assertDemoSeedEnvironment } from '../../prisma/seed-safety.js';
import { demoSeasonConfig } from '../../prisma/seed-school.js';
import { prisma } from '../lib/prisma.js';
import { updateAttendance } from '../services/courseService.js';
import { assertEventPlanningReady, EVENT_RESOURCE_SELECT } from '../services/eventReadiness.js';
import { assertEventResources } from '../services/eventScheduling.js';
import { courseSeasonPeriod } from '../services/sessionRights.js';

const reference = '2026-10-13T10:00:00Z';
const seedEnv = {
  ...process.env,
  SEED_CONFIRM_RESET: 'RESET_EQUI_ME_DEMO',
  SEED_REFERENCE_INSTANT: reference,
};
assertDemoSeedEnvironment(seedEnv);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(reference));
});

afterAll(async () => {
  const previous = process.env.SEED_CONFIRM_RESET;
  process.env.SEED_CONFIRM_RESET = seedEnv.SEED_CONFIRM_RESET;
  try {
    await resetDatabase(prisma);
  } finally {
    if (previous === undefined) delete process.env.SEED_CONFIRM_RESET;
    else process.env.SEED_CONFIRM_RESET = previous;
    await prisma.$disconnect();
    vi.useRealTimers();
  }
});

describe('jeux de démonstration saisonniers sur PostgreSQL isolé', () => {
  it('décale le concours quand le même moniteur encadre le stage de Noël', async () => {
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('../../prisma/seed.js', import.meta.url))],
      {
        env: { ...seedEnv, SEED_REFERENCE_INSTANT: '2026-11-10T12:00:00Z' },
        stdio: 'pipe',
        timeout: 90000,
      }
    );
    const stage = await prisma.event.findFirstOrThrow({ where: { type: 'stage' } });
    const competition = await prisma.event.findFirstOrThrow({
      where: { type: 'competition_internal' },
    });
    expect(stage.startAt.toISOString()).toBe('2026-12-19T08:00:00.000Z');
    expect(eventWorkHours(stage)).toBe(9);
    expect(competition.instructorId).toBe(stage.instructorId);
    expect(competition.startAt.toISOString()).toBe('2026-12-27T08:00:00.000Z');
    await assertEventResources(prisma, competition, competition.id);
  }, 120000);

  it.each(['seed.js', 'seed-recette.js'])(
    '%s respecte droits, calendrier et factures groupées',
    async (script) => {
      await prisma.horseReassignmentTask.create({
        data: { kind: 'event', parentId: 'orphan-seed-check', sourceHorseId: 'deleted-fixture' },
      });
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL(`../../prisma/${script}`, import.meta.url))],
        {
          env: seedEnv,
          stdio: 'pipe',
          timeout: 90000,
        }
      );
      const season = await prisma.schoolSeason.findFirstOrThrow({
        include: { closures: true, terms: true, paymentSchedules: true, offers: true },
      });
      expect(await prisma.horseReassignmentTask.count()).toBe(0);
      const events = await prisma.event.findMany({
        include: {
          instructor: EVENT_RESOURCE_SELECT.instructor,
          space: EVENT_RESOURCE_SELECT.space,
          registrations: {
            include: {
              invoiceItem: { include: { invoice: true } },
              rider: { include: { family: { include: { user: true } } } },
            },
          },
        },
      });
      const stage = events.find((event) => event.type === 'stage');
      expect(stage).toBeDefined();
      expect(eventWorkHours(stage)).toBe(9);
      for (const event of events) {
        expect(() => assertEventPlanningReady(event)).not.toThrow();
        await assertEventResources(prisma, event, event.id);
        for (const registration of event.registrations) {
          expect(registration.rider.medicalCertificateStatus).toBe('approved');
          expect(registration.rider.licenseStatus).toBe('approved');
          expect(registration.rider.family.user.banned).toBe(false);
          expect(registration.invoiceItem.invoice.totalCents).toBe(event.priceCents);
          expect(registration.invoiceItem.invoice.familyId).toBe(registration.rider.familyId);
        }
      }
      if (script === 'seed-recette.js')
        expect(
          events.reduce((count, event) => count + event.registrations.length, 0)
        ).toBeGreaterThan(0);
      expect(season.schoolZone).toBe('B');
      expect(season.publishedAt).not.toBeNull();
      expect(season.terms).toHaveLength(3);
      expect(season.paymentSchedules.map((s) => s.installments).sort((a, b) => a - b)).toEqual([
        3, 10,
      ]);
      const families = await prisma.family.findMany();
      expect(families.every((f) => f.sessionQuota === 0 && f.subscriptionPlanId === null)).toBe(
        true
      );
      const courses = await prisma.course.findMany();
      expect(courses.length).toBeGreaterThan(0);
      expect(courses.every((c) => courseSeasonPeriod(c, [season]))).toBe(true);
      const enrollments = await prisma.courseEnrollment.findMany({
        include: { riderContract: true, rider: { include: { family: true } }, course: true },
      });
      expect(enrollments.length).toBeGreaterThan(0);
      for (const e of enrollments) {
        expect(e.riderContract.riderId).toBe(e.riderId);
        expect(e.quotaDebited).toBe(e.releasedAt === null);
        if (e.releasedAt) expect(e.horseId).toBeNull();
      }
      const horseBookings = enrollments.filter((e) => e.horseId !== null && e.releasedAt === null);
      expect(new Set(horseBookings.map((e) => `${e.courseId}:${e.horseId}`)).size).toBe(
        horseBookings.length
      );
      const contracts = await prisma.riderContract.findMany();
      for (const c of contracts) {
        expect(c.remainingSessions).toBe(
          c.sessionCount -
            enrollments.filter((e) => e.riderContractId === c.id && e.quotaDebited).length
        );
        expect(c.totalCents + c.discountCents).toBe(c.priceCents);
      }
      const invoices = await prisma.invoice.findMany({
        include: { items: true, installments: true },
      });
      const grouped = invoices.filter((i) => i.installments.length);
      expect(grouped).toHaveLength(families.length);
      expect(grouped.some((i) => i.items.length > 1)).toBe(true);
      for (const invoice of invoices) {
        expect(invoice.items.reduce((sum, i) => sum + i.totalCents, 0)).toBe(invoice.totalCents);
        expect(
          invoice.items.some((i) => /Abonnement.*(?:juin|juillet)|mensuel/i.test(i.label))
        ).toBe(false);
        if (invoice.installments.length) {
          expect(invoice.installments.reduce((sum, i) => sum + i.amountCents, 0)).toBe(
            invoice.totalCents
          );
          expect(
            invoice.installments.every(
              (i) => i.stripeCheckoutSessionId === null && i.stripePaymentIntentId === null
            )
          ).toBe(true);
        }
      }
      // Le débit n'est pas décoratif : le vrai parcours d'absence doit le restituer une fois.
      const booked = enrollments.find((e) => e.quotaDebited && e.course.startAt > new Date());
      expect(booked).toBeDefined();
      const before = contracts.find((c) => c.id === booked.riderContractId).remainingSessions;
      await updateAttendance(booked.courseId, booked.id, 'excused', {
        id: booked.rider.family.userId,
        role: 'client',
      });
      await updateAttendance(booked.courseId, booked.id, 'excused', {
        id: booked.rider.family.userId,
        role: 'client',
      });
      expect(
        (await prisma.riderContract.findUniqueOrThrow({ where: { id: booked.riderContractId } }))
          .remainingSessions
      ).toBe(before + 1);
    },
    120000
  );

  it.each(['seed.js', 'seed-recette.js'])(
    '%s démarre la saison suivante avec les fermetures officielles d’Aix-Marseille',
    async (script) => {
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL(`../../prisma/${script}`, import.meta.url))],
        {
          env: { ...seedEnv, SEED_REFERENCE_INSTANT: '2027-10-13T10:00:00Z' },
          stdio: 'pipe',
          timeout: 90000,
        }
      );
      const season = await prisma.schoolSeason.findFirstOrThrow({
        include: { closures: true, paymentSchedules: true, terms: true },
      });
      expect(season.name).toBe('Démonstration 2027–2028');
      expect(season.terms.find(({ position }) => position === 2).startOn.toISOString()).toBe(
        '2027-12-18T00:00:00.000Z'
      );
      expect(season.closures.find(({ label }) => label === 'Hiver').resumeOn.toISOString()).toBe(
        '2028-02-21T00:00:00.000Z'
      );
      const [lastDue] = season.paymentSchedules
        .find(({ installments }) => installments === 10)
        .dueDays.slice(-1);
      expect(lastDue.toISOString()).toBe('2028-06-05T00:00:00.000Z');
      const courses = await prisma.course.findMany();
      expect(courses.length).toBeGreaterThan(0);
      expect(courses.every((course) => courseSeasonPeriod(course, [season]))).toBe(true);
      const stage = await prisma.event.findFirstOrThrow({ where: { type: 'stage' } });
      expect(stage.startAt.toISOString()).toBe('2027-10-23T07:00:00.000Z');
    },
    120000
  );
});

describe('calendrier des stages fictifs', () => {
  it('refuse une saison inconnue et la période entre deux saisons', () => {
    expect(() => demoSeasonConfig(new Date('2027-07-15T12:00:00Z'))).toThrow(/Actualiser/);
    expect(() => demoSeasonConfig(new Date('2028-09-10T12:00:00Z'))).toThrow(/Actualiser/);
  });
  const season = {
    endOn: new Date('2027-06-30'),
    closures: [{ startOn: new Date('2026-10-24'), resumeOn: new Date('2026-11-02') }],
  };
  it('garde trois matinées de Marseille au changement d’heure sans compter les nuits', () => {
    const stage = demoStageDates(season, new Date('2026-10-23T12:00:00Z'));
    expect(stage.startAt.toISOString()).toBe('2026-10-24T07:00:00.000Z');
    expect(stage.endAt.toISOString()).toBe('2026-10-26T11:00:00.000Z');
    expect(eventWorkHours(stage)).toBe(9);
  });
  it('ne crée pas un stage passé ni une saison suivante sans calendrier connu', () => {
    expect(demoStageDates(season, new Date('2027-06-29T12:00:00Z'))).toBeNull();
    expect(demoStageDates(season, new Date('2026-10-31T12:00:00Z'))).toBeNull();
  });
});
