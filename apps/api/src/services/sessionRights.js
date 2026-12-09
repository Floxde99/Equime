// @ts-check
import { AppError } from '../lib/appError.js';

/** Jour civil du club, même lorsque le serveur ou le navigateur utilise un autre fuseau.
 * @param {Date} instant
 */
export function clubDay(instant) {
  return new Date(`${instant.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })}T00:00:00Z`);
}

/** La séance entière doit se dérouler dans une saison publiée et hors fermeture.
 * @param {any} tx @param {{ startAt: Date, endAt: Date }} course
 */
export async function assertCourseSeasonOpen(tx, course) {
  const seasons = await tx.schoolSeason.findMany({
    where: { publishedAt: { not: null } },
    include: { closures: true },
  });
  const period = courseSeasonPeriod(course, seasons);
  if (!period)
    throw AppError.badRequest(
      'Ce cours est hors d’une saison publiée ou pendant une fermeture du club'
    );
  return period;
}

/** @param {{ startAt: Date, endAt: Date }} course @param {Array<any>} seasons */
export function courseSeasonPeriod(course, seasons) {
  const startOn = clubDay(course.startAt);
  // Une fin à minuit ne consomme pas le jour suivant.
  const endOn = clubDay(new Date(course.endAt.getTime() - 1));
  const season = seasons.find((item) => item.startOn <= startOn && item.endOn >= endOn);
  if (!season) return null;
  if (season.closures.some((closure) => closure.startOn <= endOn && closure.resumeOn > startOn))
    return null;
  return { season, startOn, endOn };
}

/** Débit atomique parmi les droits du cavalier pour cette saison. Les droits d'un
 * trimestre peuvent servir à un rattrapage jusqu'à la fin de la même saison.
 * @param {any} tx @param {string} riderId @param {any} period
 */
export async function debitRiderSession(tx, riderId, period) {
  const candidates = await tx.riderContract.findMany({
    where: {
      riderId,
      seasonId: period.season.id,
      startsOn: { lte: period.startOn },
      expiresOn: { gte: period.endOn },
      remainingSessions: { gt: 0 },
    },
    orderBy: [{ expiresOn: 'asc' }, { startsOn: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  for (const candidate of candidates) {
    const debit = await tx.riderContract.updateMany({
      where: { id: candidate.id, riderId, remainingSessions: { gt: 0 } },
      data: { remainingSessions: { decrement: 1 } },
    });
    if (debit.count === 1) return candidate.id;
  }
  throw AppError.badRequest(
    'Aucune séance disponible sur un engagement de ce cavalier pour cette saison'
  );
}
