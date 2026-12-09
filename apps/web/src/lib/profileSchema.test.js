import { updateMeSchema, updateMemberProfileSchema } from '@equime/shared';
import { expect, it } from 'vitest';

const identity = { firstName: 'Profil', lastName: 'Fictif' };

it('l’opposition exige un booléen explicite et survit à JSON', () => {
  for (const billingAddressOpposed of [true, false]) {
    const parsed = updateMeSchema.parse({ ...identity, billingAddressOpposed });
    expect(updateMeSchema.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  }
  expect(updateMeSchema.safeParse({ ...identity, billingAddressOpposed: 'false' }).success).toBe(
    false
  );
});

it.each([
  { phone: '', address: '' },
  { phone: null, address: null },
  { phone: '', address: '   ' },
  { phone: '06 00 00 00 00', address: ' Adresse fictive ' },
])('le profil conserve son sens après formulaire, JSON et revalidation : %j', (contacts) => {
  const parsed = updateMeSchema.parse({ ...identity, ...contacts });
  const sent = JSON.parse(JSON.stringify(parsed));
  expect(updateMeSchema.parse(sent)).toEqual(parsed);
  expect(updateMemberProfileSchema.parse(sent)).toEqual(parsed);
});

it('une omission conserve les coordonnées alors qu’un champ vidé demande leur effacement', () => {
  expect(updateMeSchema.parse(identity)).toEqual(identity);
  expect(updateMeSchema.parse({ ...identity, phone: '', address: '' })).toEqual({
    ...identity,
    phone: null,
    address: null,
  });
});

it.each(['numéro invalide', 123456, true, {}])(
  'refuse toujours un téléphone invalide %j',
  (phone) => {
    expect(updateMeSchema.safeParse({ ...identity, phone }).success).toBe(false);
  }
);
