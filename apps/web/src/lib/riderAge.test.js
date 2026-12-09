import { expect, it } from 'vitest';

import { isMinor } from './riderAge.js';

it.each([null, undefined, '', 'invalid'])(
  'une date inconnue %s ne classe pas le cavalier comme majeur',
  (value) => {
    expect(isMinor(value)).toBeNull();
  }
);
it('conserve la limite de majorité des profils renseignés', () => {
  expect(isMinor('2010-01-01', new Date('2027-12-31'))).toBe(true);
  expect(isMinor('2010-01-01', new Date('2028-01-01'))).toBe(false);
});
