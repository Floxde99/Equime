import { describe, expect, it } from 'vitest';

import { parisMonthRange } from './parisCalendar.js';

describe('Mois comptable Europe/Paris', () => {
  it.each([
    ['2026-01-15T12:00:00Z', '2025-12-31T23:00:00.000Z', '2026-01-01'],
    ['2026-07-15T12:00:00Z', '2026-06-30T22:00:00.000Z', '2026-07-01'],
    ['2026-07-31T22:30:00Z', '2026-07-31T22:00:00.000Z', '2026-08-01'],
    ['2026-10-31T23:30:00Z', '2026-10-31T23:00:00.000Z', '2026-11-01'],
  ])('calcule le mois français à %s', (instant, start, day) => {
    const result = parisMonthRange(new Date(instant));
    expect(result.startInstant.toISOString()).toBe(start);
    expect(result.firstDay.toISOString().slice(0, 10)).toBe(day);
  });
});
