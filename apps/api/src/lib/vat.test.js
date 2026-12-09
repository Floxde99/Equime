import { describe, expect, it } from 'vitest';

import { formatVatRate, splitVatIncluded } from './vat.js';

describe('splitVatIncluded', () => {
  it('extrait la TVA à 5,5 % d’un prix TTC', () => {
    // 89,00 € TTC → 84,36 € HT + 4,64 € de TVA
    expect(splitVatIncluded(8900, 550)).toEqual({ htCents: 8436, vatCents: 464 });
  });

  it('extrait la TVA à 20 %', () => {
    expect(splitVatIncluded(12000, 2000)).toEqual({ htCents: 10000, vatCents: 2000 });
  });

  it('ne calcule aucune TVA pour un club non assujetti', () => {
    expect(splitVatIncluded(8900, 0)).toEqual({ htCents: 8900, vatCents: 0 });
  });

  it('HT + TVA redonne toujours le TTC', () => {
    for (const total of [1, 99, 4567, 100001]) {
      const { htCents, vatCents } = splitVatIncluded(total, 550);
      expect(htCents + vatCents).toBe(total);
    }
  });
});

describe('formatVatRate', () => {
  it('affiche le taux à la française', () => {
    expect(formatVatRate(550)).toBe('5,5 %');
    expect(formatVatRate(2000)).toBe('20 %');
  });
});
