import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { blankToUndefined, toClubDatetimeLocalValue, withClubDatetimes } from './formValues.js';

describe('horaires des formulaires à Marseille', () => {
  const schema = z.object({ startAt: z.coerce.date(), endAt: z.coerce.date().optional() });

  it('convertit les horaires et conserve un champ facultatif vide', () => {
    const result = withClubDatetimes(schema, ['startAt', 'endAt']).parse({
      startAt: '2026-04-12T09:00',
      endAt: '',
    });
    expect(result.startAt.toISOString()).toBe('2026-04-12T07:00:00.000Z');
    expect(result.endAt).toBeUndefined();
  });

  it('rattache les heures inexistantes et répétées au champ concerné', () => {
    const result = withClubDatetimes(schema, ['startAt', 'endAt']).safeParse({
      startAt: '2026-03-29T02:30',
      endAt: '2026-10-25T02:30',
    });
    expect(result.error.issues.map(({ path }) => path)).toEqual([['startAt'], ['endAt']]);
  });

  it('préserve la seconde occurrence et les secondes d’un événement existant', () => {
    const startAt = '2026-10-25T01:30:42.000Z';
    expect(toClubDatetimeLocalValue(startAt)).toBe('2026-10-25T02:30');
    const result = withClubDatetimes(schema, ['startAt'], { startAt }).parse({
      startAt: '2026-10-25T02:30',
    });
    expect(result.startAt.toISOString()).toBe(startAt);
  });
});

describe('blankToUndefined', () => {
  it('convertit une chaîne vide en undefined', () => {
    expect(blankToUndefined('')).toBeUndefined();
  });

  it('laisse les autres valeurs inchangées', () => {
    expect(blankToUndefined('ok')).toBe('ok');
    expect(blankToUndefined(0)).toBe(0);
  });
});

describe('toClubDatetimeLocalValue', () => {
  it('retourne une chaîne vide si la date est absente', () => {
    expect(toClubDatetimeLocalValue(null)).toBe('');
    expect(toClubDatetimeLocalValue(undefined)).toBe('');
  });

  it('formate une date ISO en datetime-local', () => {
    expect(toClubDatetimeLocalValue('2026-08-20T14:05:00Z')).toBe('2026-08-20T16:05');
  });
});
