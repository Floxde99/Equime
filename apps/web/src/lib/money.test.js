import { describe, expect, it } from 'vitest';

import { formatEuroCents, formatEventPrice, parseEuroInput } from './money.js';

it('convertit la saisie en euros sans arrondir les fractions de centime', () => {
  expect(parseEuroInput('12,34')).toBe(1234);
  expect(parseEuroInput('12.3')).toBe(1230);
  expect(parseEuroInput('0')).toBe(0);
  expect(parseEuroInput('1,001')).toBeNaN();
  expect(parseEuroInput('')).toBeNaN();
});

describe('formatEuroCents', () => {
  it('formate un montant en euros (fr-FR)', () => {
    expect(formatEuroCents(8900)).toMatch(/89[,.]00/);
    expect(formatEuroCents(8900)).toContain('€');
  });

  it('tolère une valeur nulle', () => {
    expect(formatEuroCents(0)).toMatch(/0[,.]00/);
  });
});

describe('formatEventPrice', () => {
  it('affiche Gratuit si le prix est 0', () => {
    expect(formatEventPrice(0)).toBe('Gratuit');
  });

  it('formate un prix positif', () => {
    expect(formatEventPrice(4900)).toMatch(/49[,.]00/);
    expect(formatEventPrice(4900)).toContain('€');
  });

  it('n’invente pas de prix si la donnée est absente', () => {
    expect(formatEventPrice(undefined)).toBe('');
    expect(formatEventPrice(null)).toBe('');
  });
});
