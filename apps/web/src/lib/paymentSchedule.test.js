import { tenMonthlyPaymentDays } from '@equime/shared';
import { describe, expect, it } from 'vitest';

describe('Préparation des dix échéances à partir d’une date choisie', () => {
  it('traverse l’année sans changer le jour choisi', () => {
    const dates = tenMonthlyPaymentDays('2026-09-05');
    expect(dates).toHaveLength(10);
    expect(dates[0]).toBe('2026-09-05');
    expect(dates[4]).toBe('2027-01-05');
    expect(dates[9]).toBe('2027-06-05');
  });

  it('borne les mois courts et retrouve le 31 en mars', () => {
    const dates = tenMonthlyPaymentDays('2027-01-31');
    expect(dates.slice(0, 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(new Set(dates).size).toBe(10);
  });

  it('conserve le 29 février d’une année bissextile sans décaler les autres mois', () => {
    expect(tenMonthlyPaymentDays('2028-01-31').slice(0, 3)).toEqual([
      '2028-01-31',
      '2028-02-29',
      '2028-03-31',
    ]);
  });

  it.each(['', 'invalide', '2027-02-31'])(
    'ne prépare rien depuis une date invalide : %s',
    (day) => {
      expect(tenMonthlyPaymentDays(day)).toEqual([]);
    }
  );
});
