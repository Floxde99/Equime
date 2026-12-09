/**
 * Tests unitaires — expansion de récurrence hebdomadaire (US-4.1).
 */
import { describe, expect, it } from 'vitest';

import { expandWeeklyRecurrence, intervalsOverlap } from '../services/recurrence.js';

describe('expandWeeklyRecurrence', () => {
  it("génère une séance par semaine jusqu'à la date de fin", () => {
    const startAt = new Date('2026-01-06T10:00:00.000Z');
    const endAt = new Date('2026-01-06T11:00:00.000Z');
    const recurrenceEndDate = new Date('2026-01-27T10:00:00.000Z');

    const slots = expandWeeklyRecurrence({ startAt, endAt, recurrenceEndDate });

    expect(slots).toHaveLength(3);
    expect(slots[0].startAt.toISOString()).toBe('2026-01-13T10:00:00.000Z');
    expect(slots[2].startAt.toISOString()).toBe('2026-01-27T10:00:00.000Z');
    expect(slots[0].endAt.getTime() - slots[0].startAt.getTime()).toBe(60 * 60 * 1000);
  });

  it('ne génère rien si la fin de récurrence est la semaine du parent', () => {
    const startAt = new Date('2026-01-06T10:00:00.000Z');
    const endAt = new Date('2026-01-06T11:00:00.000Z');
    const recurrenceEndDate = new Date('2026-01-06T10:00:00.000Z');

    expect(expandWeeklyRecurrence({ startAt, endAt, recurrenceEndDate })).toHaveLength(0);
  });

  it.each([
    [
      '2026-03-22T09:00:00Z',
      '2026-04-05T08:00:00Z',
      ['2026-03-29T08:00:00.000Z', '2026-04-05T08:00:00.000Z'],
    ],
    [
      '2026-10-18T08:00:00Z',
      '2026-11-01T09:00:00Z',
      ['2026-10-25T09:00:00.000Z', '2026-11-01T09:00:00.000Z'],
    ],
  ])('conserve 10 h à Marseille au changement d’heure depuis %s', (start, until, expected) => {
    const startAt = new Date(start);
    const slots = expandWeeklyRecurrence({
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      recurrenceEndDate: new Date(until),
    });
    expect(slots.map((slot) => slot.startAt.toISOString())).toEqual(expected);
    for (const slot of slots) expect(slot.endAt.getTime() - slot.startAt.getTime()).toBe(3600000);
  });

  it('conserve le jour local et les millisecondes quand le jour UTC est différent', () => {
    const startAt = new Date('2026-10-17T22:15:12.345Z'); // dimanche 00 h 15
    const slots = expandWeeklyRecurrence({
      startAt,
      endAt: new Date(startAt.getTime() + 3600000),
      recurrenceEndDate: new Date('2026-11-01T00:00:00Z'),
    });
    expect(slots.map((slot) => slot.startAt.toISOString())).toEqual([
      '2026-10-24T22:15:12.345Z',
      '2026-10-31T23:15:12.345Z',
    ]);
  });

  it.each([
    ['2026-03-22T01:30:00Z', '2026-03-29T10:00:00Z'],
    ['2026-10-18T00:30:00Z', '2026-10-25T10:00:00Z'],
  ])(
    'refuse une heure locale inexistante ou double dans une occurrence depuis %s',
    (start, until) => {
      const startAt = new Date(start);
      expect(() =>
        expandWeeklyRecurrence({
          startAt,
          endAt: new Date(startAt.getTime() + 3600000),
          recurrenceEndDate: new Date(until),
        })
      ).toThrow(/inexistante ou ambiguë/);
    }
  );

  it('borne les séries à un an pour éviter une expansion non maîtrisée', () => {
    expect(() =>
      expandWeeklyRecurrence({
        startAt: new Date('2026-01-01T10:00:00Z'),
        endAt: new Date('2026-01-01T11:00:00Z'),
        recurrenceEndDate: new Date('9999-01-01T10:00:00Z'),
      })
    ).toThrow(/un an/);
  });
});

describe('intervalsOverlap', () => {
  it('détecte un chevauchement partiel', () => {
    const aStart = new Date('2026-01-01T10:00:00Z');
    const aEnd = new Date('2026-01-01T11:00:00Z');
    const bStart = new Date('2026-01-01T10:30:00Z');
    const bEnd = new Date('2026-01-01T12:00:00Z');
    expect(intervalsOverlap(aStart, aEnd, bStart, bEnd)).toBe(true);
  });

  it('ignore les créneaux adjacents', () => {
    const aStart = new Date('2026-01-01T10:00:00Z');
    const aEnd = new Date('2026-01-01T11:00:00Z');
    const bStart = new Date('2026-01-01T11:00:00Z');
    const bEnd = new Date('2026-01-01T12:00:00Z');
    expect(intervalsOverlap(aStart, aEnd, bStart, bEnd)).toBe(false);
  });
});
