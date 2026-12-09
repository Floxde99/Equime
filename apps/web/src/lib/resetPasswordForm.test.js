import { resetPasswordFormSchema, resetPasswordSchema } from '@equime/shared';
import { expect, it } from 'vitest';

const valid = {
  token: 'lien-fictif',
  password: 'MotDePasseFictif123',
  confirmPassword: 'MotDePasseFictif123',
};
it('accepte deux mots de passe identiques et maintient le contrat API sans confirmation', () => {
  expect(resetPasswordFormSchema.parse(valid)).toEqual(valid);
  expect(resetPasswordSchema.parse(valid)).toEqual({
    token: valid.token,
    password: valid.password,
  });
});
it.each(['', 'MotDePasseFictif124'])(
  'une confirmation absente ou différente cible son champ : %s',
  (confirmPassword) => {
    const result = resetPasswordFormSchema.safeParse({ ...valid, confirmPassword });
    expect(result.success).toBe(false);
    expect(result.error.issues.some((issue) => issue.path[0] === 'confirmPassword')).toBe(true);
  }
);
it('la confirmation ne contourne pas la politique de mot de passe', () => {
  expect(
    resetPasswordFormSchema.safeParse({ ...valid, password: 'court', confirmPassword: 'court' })
      .success
  ).toBe(false);
});
