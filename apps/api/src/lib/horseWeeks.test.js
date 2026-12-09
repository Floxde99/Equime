import { describe, expect, it } from 'vitest';

import { fitsHorseWeeks, horseHoursByWeek, horseWeek } from './horseWeeks.js';

describe('Semaines de travail des chevaux à Marseille', () => {
  it('change de semaine à minuit local, même si UTC est encore dimanche', () => {
    expect(horseWeek(new Date('2027-04-11T22:00:00Z')).key).toBe('2027-04-12');
    expect(horseWeek(new Date('2027-04-11T21:59:59Z')).key).toBe('2027-04-05');
  });
  it('ventile un travail à cheval sur dimanche et lundi', () => {
    expect(
      Object.fromEntries(
        horseHoursByWeek([
          { startAt: new Date('2027-04-11T21:00:00Z'), endAt: new Date('2027-04-11T23:00:00Z') },
        ])
      )
    ).toEqual({ '2027-04-05': 1, '2027-04-12': 1 });
  });
  it.each([
    ['2027-03-28T12:00:00Z', 167],
    ['2027-10-31T12:00:00Z', 169],
  ])('compte le temps réel pendant la semaine du %s', (date, hours) => {
    const week = horseWeek(new Date(date));
    expect([...horseHoursByWeek([week]).values()]).toEqual([hours]);
  });
  it('vérifie chaque semaine sans comparer le total du séjour à un seul plafond', () => {
    const horse = {
      maxWeeklyLoadHours: 12,
      weeklyWork: {
        a: { assignedHours: 6, proposedHours: 6 },
        b: { assignedHours: 5, proposedHours: 6 },
      },
    };
    expect(fitsHorseWeeks(horse, 12)).toBe(true);
    expect(
      fitsHorseWeeks(
        {
          ...horse,
          weeklyWork: { ...horse.weeklyWork, b: { assignedHours: 7, proposedHours: 6 } },
        },
        12
      )
    ).toBe(false);
  });
});
