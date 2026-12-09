import { clubCivilTime, clubInstantFromCivil } from '@equime/shared';

const DAY = 86400000;

/** Semaine du club : lundi 00:00 inclus, lundi suivant exclu, en heure de Marseille. */
export function horseWeek(instant) {
  const wall = clubCivilTime(new Date(instant));
  const day = Math.floor(wall / DAY) * DAY;
  const monday = day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;
  return {
    key: new Date(monday).toISOString().slice(0, 10),
    startAt: clubInstantFromCivil(monday),
    endAt: clubInstantFromCivil(monday + 7 * DAY),
  };
}

/** Ventile le temps réel, y compris dimanche/lundi et les changements d'heure. */
export function horseHoursByWeek(slots) {
  const result = new Map();
  for (const slot of slots) {
    let cursor = new Date(slot.startAt);
    const end = new Date(slot.endAt);
    if (!Number.isFinite(cursor.getTime()) || !Number.isFinite(end.getTime()) || end <= cursor)
      throw new RangeError('Créneau de travail invalide');
    if (end - cursor > 366 * DAY)
      throw new RangeError('Un créneau de travail ne peut pas dépasser un an');
    while (cursor < end) {
      const week = horseWeek(cursor);
      const until = new Date(Math.min(end.getTime(), week.endAt.getTime()));
      result.set(week.key, (result.get(week.key) ?? 0) + (until - cursor) / 3600000);
      cursor = until;
    }
  }
  return result;
}

export function fitsHorseWeeks(horse, durationHours) {
  if (horse.weeklyWork)
    return Object.values(horse.weeklyWork).every(
      ({ assignedHours, proposedHours }) =>
        assignedHours + proposedHours <= horse.maxWeeklyLoadHours + 1e-9
    );
  return horse.weeklyLoadHours + durationHours <= horse.maxWeeklyLoadHours + 1e-9;
}
