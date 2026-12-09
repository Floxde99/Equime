// @ts-check
/**
 * Expansion hebdomadaire des séries de cours — logique pure, testée unitairement.
 * Chaque créneau généré est indépendant ; le parent porte la règle de récurrence.
 */
import { clubCivilTime as civilTime, clubInstantFromCivil } from '@equime/shared';

import { AppError } from '../lib/appError.js';

function instantFromCivil(wallTime) {
  try {
    return clubInstantFromCivil(wallTime);
  } catch (error) {
    throw AppError.badRequest(error.message);
  }
}

/**
 * @param {{ startAt: Date, endAt: Date, recurrenceEndDate: Date }} input
 * @returns {Array<{ startAt: Date, endAt: Date }>}
 */
export function expandWeeklyRecurrence({ startAt, endAt, recurrenceEndDate }) {
  const durationMs = endAt.getTime() - startAt.getTime();
  if (recurrenceEndDate.getTime() - startAt.getTime() > 366 * 86400000) {
    throw AppError.badRequest('Une série de cours ne peut pas dépasser un an');
  }
  const slots = [];
  let wallTime = civilTime(startAt) + 7 * 86400000;
  const lastWallTime = civilTime(recurrenceEndDate);
  while (wallTime <= lastWallTime) {
    const cursor = instantFromCivil(wallTime);
    if (cursor > recurrenceEndDate) break;
    slots.push({
      startAt: new Date(cursor),
      endAt: new Date(cursor.getTime() + durationMs),
    });
    wallTime += 7 * 86400000;
  }

  return slots;
}

/**
 * Vérifie le chevauchement de deux intervalles [start, end[.
 * @param {Date} aStart
 * @param {Date} aEnd
 * @param {Date} bStart
 * @param {Date} bEnd
 */
export function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}
