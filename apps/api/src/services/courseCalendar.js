import { AppError } from '../lib/appError.js';

import { assertCourseSeasonOpen, clubDay, courseSeasonPeriod } from './sessionRights.js';

/** Même frontière pour un cours ponctuel, même brouillon, et une série. */
export async function assertSchoolCourseOpen(tx, course) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(730013, 0)`;
  return assertCourseSeasonOpen(tx, course);
}

/** Le premier cours et toute la série appartiennent à la même saison publiée. */
export async function filterSchoolSeries(tx, first, slots) {
  // Même verrou que publication/reprise du calendrier : la décision et les écritures sont atomiques.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(730013, 0)`;
  const seasons = await tx.schoolSeason.findMany({
    where: { publishedAt: { not: null } },
    include: { closures: true },
  });
  const period = courseSeasonPeriod(first, seasons);
  if (!period)
    throw AppError.badRequest(
      'Le premier cours doit être dans une saison publiée et hors fermeture ; choisissez une date ouverte'
    );
  if (clubDay(first.recurrenceEndDate) > period.season.endOn)
    throw AppError.badRequest('La fin de récurrence doit rester dans la saison du premier cours');
  if (slots.some((slot) => clubDay(new Date(slot.endAt.getTime() - 1)) > period.season.endOn))
    throw AppError.badRequest(
      'Une occurrence dépasse la fin de saison ; réduisez sa durée ou la série'
    );
  const open = slots.filter((slot) => courseSeasonPeriod(slot, [period.season]));
  return { slots: open, excludedCount: slots.length - open.length };
}

/** Un calendrier utilisé par un cours actif ne doit pas être repris implicitement. */
export async function assertNoSchoolCourses(tx, season) {
  const candidates = await tx.course.findMany({
    where: {
      status: { not: 'cancelled' },
      startAt: { lt: new Date(season.endOn.getTime() + 2 * 86400000) },
      endAt: { gt: new Date(season.startOn.getTime() - 86400000) },
    },
    select: { startAt: true, endAt: true },
  });
  if (
    candidates.some(
      (slot) =>
        clubDay(slot.startAt) <= season.endOn &&
        clubDay(new Date(slot.endAt.getTime() - 1)) >= season.startOn
    )
  )
    throw AppError.conflict(
      'Des cours utilisent ce calendrier ; annulez-les avant de reprendre la saison'
    );
}

/** Le déplacement/publication d'une occurrence ne contourne pas les semaines exclues. */
export async function assertSchoolSeriesMove(tx, previous, next) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(730013, 0)`;
  const seasons = await tx.schoolSeason.findMany({
    where: { publishedAt: { not: null } },
    include: { closures: true },
  });
  const original = courseSeasonPeriod(
    previous,
    seasons.map((season) => ({ ...season, closures: [] }))
  );
  const target = courseSeasonPeriod(next, seasons);
  if (!original || !target || original.season.id !== target.season.id)
    throw AppError.badRequest(
      'Une occurrence doit rester dans sa saison publiée et hors fermeture'
    );
}
