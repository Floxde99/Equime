import { clubCivilTime, clubInstantFromCivil } from './clubTime.js';

const DAY = 86400000;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Mêmes plages chaque jour ; pauses et nuits exclues. La fin du séjour est exclusive. */
export function eventWorkSlots(event, { allowUnknown = false } = {}) {
  const startAt = new Date(event.startAt),
    endAt = new Date(event.endAt);
  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt)
    throw new RangeError('Les dates du stage sont invalides');
  if (endAt - startAt > 366 * DAY) throw new RangeError('Un événement ne peut pas dépasser un an');
  const firstDay = Math.floor(clubCivilTime(startAt) / DAY) * DAY;
  const lastDay = Math.floor(clubCivilTime(new Date(endAt.getTime() - 1)) / DAY) * DAY;
  const periods = event.dailyWorkPeriods ?? [];
  if (!Array.isArray(periods) || periods.length > 4)
    throw new RangeError('Renseignez une à quatre plages de travail par jour');
  if (!periods.length) {
    if (firstDay !== lastDay && !allowUnknown)
      throw new RangeError(
        'Renseignez les horaires de travail quotidiens des chevaux pour ce stage sur plusieurs jours'
      );
    return [{ startAt, endAt }];
  }
  let previousEnd = -1;
  for (const period of periods) {
    if (
      !period ||
      !timePattern.test(period.start) ||
      !timePattern.test(period.end) ||
      period.end <= period.start ||
      minutes(period.start) < previousEnd
    )
      throw new RangeError(
        'Les plages doivent être ordonnées, sans chevauchement, et finir après leur début'
      );
    previousEnd = minutes(period.end);
  }
  const slots = [];
  for (let day = firstDay; day <= lastDay; day += DAY) {
    for (const period of periods) {
      const start = clubInstantFromCivil(day + minutes(period.start) * 60000);
      const end = clubInstantFromCivil(day + minutes(period.end) * 60000);
      if (start < startAt || end > endAt)
        throw new RangeError(
          'Chaque plage quotidienne doit rester entre le début et la fin du stage'
        );
      slots.push({ startAt: start, endAt: end });
    }
  }
  return slots;
}

export function eventWorkHours(event, options) {
  return eventWorkSlots(event, options).reduce(
    (sum, slot) => sum + (slot.endAt - slot.startAt) / 3600000,
    0
  );
}
