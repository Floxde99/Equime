import { describe, expect, it } from 'vitest';

import { envSchema } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://equime:secret@localhost:5432/equime',
  JWT_ACCESS_SECRET: 'a_real_secret_at_least_32_characters_long',
};

describe('envSchema secrets de production', () => {
  it('accepte un secret change_me hors production', () => {
    const result = envSchema.safeParse({
      ...valid,
      NODE_ENV: 'development',
      JWT_ACCESS_SECRET: 'change_me_dev_secret_at_least_32_characters_long',
    });
    expect(result.success).toBe(true);
  });

  it('refuse un secret commençant par change_me en production', () => {
    const result = envSchema.safeParse({
      ...valid,
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'change_me_dev_secret_at_least_32_characters_long',
    });
    expect(result.success).toBe(false);
  });

  it('accepte un secret réel en production', () => {
    const result = envSchema.safeParse({
      ...valid,
      NODE_ENV: 'production',
    });
    expect(result.success).toBe(true);
  });
});

describe('clés Stripe en préproduction', () => {
  const preprod = { ...valid, NODE_ENV: 'production', STRIPE_ALLOW_LIVE_MODE: 'false' };

  it('refuse une clé live même avec un secret webhook configuré', () => {
    const result = envSchema.safeParse({
      ...preprod,
      STRIPE_SECRET_KEY: 'sk_live_fictive',
      STRIPE_WEBHOOK_SECRET: 'whsec_fictif',
    });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['STRIPE_SECRET_KEY'], code: 'custom' }),
    ]);
  });

  it.each(['', 'sk_test_fictive'])('accepte la configuration de recette %s', (key) => {
    expect(
      envSchema.safeParse({
        ...preprod,
        STRIPE_SECRET_KEY: key,
        STRIPE_WEBHOOK_SECRET: key ? 'whsec_fictif' : '',
      }).success
    ).toBe(true);
  });

  it('conserve la possibilité de configurer Stripe live sur l’instance de production', () => {
    expect(
      envSchema.safeParse({
        ...valid,
        NODE_ENV: 'production',
        STRIPE_SECRET_KEY: 'sk_live_fictive',
        STRIPE_WEBHOOK_SECRET: 'whsec_fictif',
      }).success
    ).toBe(true);
  });
});
