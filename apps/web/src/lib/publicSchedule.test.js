import { describe, expect, it } from 'vitest';

import {
  formatCourseHours,
  formatEventDate,
  formatSessionsPerWeek,
  isRedundantPlanDescription,
} from './publicSchedule.js';

describe('formatCourseHours', () => {
  it('affiche 10 h au club en été comme en hiver pour des visiteurs hors de France', () => {
    expect(
      formatCourseHours({ startAt: '2027-01-05T09:00:00Z', endAt: '2027-01-05T10:00:00Z' })
    ).toContain('10:00 – 11:00');
    expect(
      formatCourseHours({ startAt: '2027-06-01T08:00:00Z', endAt: '2027-06-01T09:00:00Z' })
    ).toContain('10:00 – 11:00');
  });
  it('affiche le changement d’heure dans une séance qui traverse la transition', () => {
    expect(
      formatCourseHours({ startAt: '2027-03-28T00:30:00Z', endAt: '2027-03-28T01:30:00Z' })
    ).toContain('01:30 – 03:30');
  });
  it('affiche le jour et la plage horaire en français', () => {
    const label = formatCourseHours({
      startAt: '2026-09-01T08:00:00.000Z',
      endAt: '2026-09-01T09:00:00.000Z',
    });
    expect(label).toMatch(/·/);
    expect(label).toMatch(/–/);
  });
});

describe('formatEventDate', () => {
  it('utilise le jour du club lorsque le jour UTC diffère en hiver', () => {
    expect(formatEventDate('2027-01-01T23:30:00Z')).toEqual({ day: '02', month: 'JANV' });
  });
  it('utilise le jour du club lorsque le jour UTC diffère en été', () => {
    expect(formatEventDate('2027-06-01T22:30:00Z')).toEqual({ day: '02', month: 'JUIN' });
  });
});

describe('formatSessionsPerWeek', () => {
  it('accorde séance au singulier et au pluriel', () => {
    expect(formatSessionsPerWeek(1)).toBe('1 séance par semaine');
    expect(formatSessionsPerWeek(2)).toBe('2 séances par semaine');
    expect(formatSessionsPerWeek(3)).toBe('3 séances par semaine');
  });
});

describe('isRedundantPlanDescription', () => {
  it('masque une description qui recopie la fréquence', () => {
    expect(isRedundantPlanDescription('1 séance par semaine', 1)).toBe(true);
    expect(isRedundantPlanDescription('1 séance(s) par semaine', 1)).toBe(true);
    expect(isRedundantPlanDescription('2 séances par semaine', 2)).toBe(true);
  });

  it('conserve une description métier distincte', () => {
    expect(isRedundantPlanDescription('Cours d’initiation, matériel fourni', 1)).toBe(false);
  });

  it('traite une description vide comme redondante', () => {
    expect(isRedundantPlanDescription('', 1)).toBe(true);
    expect(isRedundantPlanDescription(null, 1)).toBe(true);
  });
});
