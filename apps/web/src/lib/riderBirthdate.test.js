import {
  createRiderSchema,
  updateRiderSchema,
  riderPublicSchema,
  documentExpiresAtSchema,
} from '@equime/shared';
import { expect, it } from 'vitest';

it.each([null, false, true, 0, 1, ''])(
  'la création refuse une naissance implicite %j',
  (birthdate) => {
    expect(
      createRiderSchema.safeParse({ firstName: 'Test', lastName: 'Cavalier', birthdate }).success
    ).toBe(false);
    expect(updateRiderSchema.safeParse({ birthdate }).success).toBe(false);
  }
);
it('conserve les dates ISO des contrats existants', () => {
  for (const birthdate of ['2012-05-10', '2012-05-10T00:00:00.000Z', new Date('2012-05-10')])
    expect(
      createRiderSchema
        .parse({ firstName: 'Test', lastName: 'Cavalier', birthdate })
        .birthdate.toISOString()
    ).toBe('2012-05-10T00:00:00.000Z');
});
it('la réponse historique conserve null sans le convertir en date fictive', () => {
  expect(riderPublicSchema.shape.birthdate.parse(null)).toBeNull();
});

it.each([
  '2025-02-29',
  '2024-02-30',
  '2026-04-31',
  '2026-13-01',
  '2026-00-01',
  '2026-01-00',
  '2025-02-29T00:00:00.000Z',
  '0',
  '05/10/2012',
])('refuse une date civile impossible ou ambiguë %s', (value) => {
  expect(createRiderSchema.shape.birthdate.safeParse(value).success).toBe(false);
  expect(updateRiderSchema.safeParse({ birthdate: value }).success).toBe(false);
  expect(documentExpiresAtSchema.safeParse(value).success).toBe(false);
});

it('accepte un vrai jour bissextile et les dates ISO avec fuseau explicite', () => {
  expect(createRiderSchema.shape.birthdate.parse('2024-02-29').toISOString()).toBe(
    '2024-02-29T00:00:00.000Z'
  );
  expect(documentExpiresAtSchema.parse('2026-05-10T10:00:00+02:00').toISOString()).toBe(
    '2026-05-10T08:00:00.000Z'
  );
});

it.each([null, false, true, 0, 1, '', new Date('invalide')])(
  'refuse aussi une échéance implicite ou invalide %j',
  (value) => {
    expect(documentExpiresAtSchema.safeParse(value).success).toBe(false);
  }
);
