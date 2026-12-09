import { eventWorkSlots } from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { horseHoursByWeek, horseWeek } from '../lib/horseWeeks.js';

/** Deux requêtes groupées, limitées aux semaines et montures concernées. Le compteur historique
 * stocké n'est jamais une source de décision. L'appelant d'une attribution détient le mutex chevaux.
 */
export async function horsesWithDatedWork(db, horses, slots, exclude = {}) {
  let proposed;
  try {
    proposed = horseHoursByWeek(slots);
    if (!proposed.size) throw new RangeError('Aucun créneau de travail');
  } catch (error) {
    if (error instanceof RangeError) throw AppError.badRequest(error.message);
    throw error;
  }
  if (!horses.length) return [];
  const weeks = [...proposed.keys()].sort();
  const startAt = horseWeek(new Date(`${weeks[0]}T12:00:00Z`)).startAt;
  const endAt = horseWeek(new Date(`${weeks.at(-1)}T12:00:00Z`)).endAt;
  const horseIds = horses.map((horse) => horse.id);
  const courses = await db.courseEnrollment.findMany({
    where: {
      horseId: { in: horseIds },
      releasedAt: null,
      ...(exclude.courseId ? { courseId: { not: exclude.courseId } } : {}),
      course: {
        status: { notIn: ['cancelled', 'draft'] },
        startAt: { lt: endAt },
        endAt: { gt: startAt },
      },
    },
    select: { horseId: true, courseId: true, course: { select: { startAt: true, endAt: true } } },
  });
  const events = await db.eventRegistration.findMany({
    where: {
      horseId: { in: horseIds },
      status: { not: 'cancelled' },
      ...(exclude.eventId ? { eventId: { not: exclude.eventId } } : {}),
      event: { startAt: { lt: endAt }, endAt: { gt: startAt } },
    },
    select: {
      horseId: true,
      eventId: true,
      event: { select: { startAt: true, endAt: true, dailyWorkPeriods: true } },
    },
  });
  const totals = new Map(horseIds.map((id) => [id, new Map()]));
  const seen = new Set();
  const add = (horseId, key, work) => {
    const identity = `${horseId}:${key}`;
    if (seen.has(identity)) return;
    seen.add(identity);
    // Une ancienne ressource couvrant plusieurs années est bornée avant ventilation.
    const clipped = work
      .map((slot) => ({
        startAt: new Date(Math.max(slot.startAt.getTime(), startAt.getTime())),
        endAt: new Date(Math.min(slot.endAt.getTime(), endAt.getTime())),
      }))
      .filter((slot) => slot.startAt < slot.endAt);
    for (const [week, hours] of horseHoursByWeek(clipped)) {
      const byWeek = totals.get(horseId);
      byWeek.set(week, (byWeek.get(week) ?? 0) + hours);
    }
  };
  for (const row of courses) add(row.horseId, `course:${row.courseId}`, [row.course]);
  for (const row of events)
    add(row.horseId, `event:${row.eventId}`, eventWorkSlots(row.event, { allowUnknown: true }));
  return horses.map((horse) => {
    const byWeek = totals.get(horse.id);
    return {
      ...horse,
      weeklyLoadHours: Math.max(0, ...weeks.map((week) => byWeek.get(week) ?? 0)),
      weeklyWork: Object.fromEntries(
        weeks.map((week) => [
          week,
          {
            assignedHours: byWeek.get(week) ?? 0,
            proposedHours: proposed.get(week),
          },
        ])
      ),
    };
  });
}

/** Affichage de la semaine en cours ; aucune proposition de travail à ajouter. */
export async function horsesForCurrentWeek(db, horses, at = new Date()) {
  const week = horseWeek(at);
  const hydrated = await horsesWithDatedWork(db, horses, [week]);
  return hydrated.map(({ weeklyWork: _weeklyWork, ...horse }) => ({
    ...horse,
    loadWeekStart: week.key,
    weeklyLoadHours: Math.round(horse.weeklyLoadHours * 100) / 100,
  }));
}
