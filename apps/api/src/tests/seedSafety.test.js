import { describe, expect, it } from 'vitest';

import { assertDemoSeedEnvironment } from '../../prisma/seed-safety.js';

const safe = {
  NODE_ENV: 'test',
  SEED_CONFIRM_RESET: 'RESET_EQUI_ME_DEMO',
  DATABASE_URL: 'postgresql://demo:synthetic@127.0.0.1:55432/equime_test',
};

describe('protection des réinitialisations de démonstration', () => {
  it('autorise la cible isolée explicite', () => {
    expect(() => assertDemoSeedEnvironment(safe)).not.toThrow();
  });

  it('autorise une base locale nommée equime_demo en développement', () => {
    expect(() =>
      assertDemoSeedEnvironment({
        ...safe,
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://demo:synthetic@localhost:5432/equime_demo',
      })
    ).not.toThrow();
  });

  it.each([
    { NODE_ENV: 'production' },
    { NODE_ENV: 'preproduction' },
    { NODE_ENV: undefined },
    { SEED_CONFIRM_RESET: undefined },
    { SEED_CONFIRM_RESET: 'yes' },
    { DATABASE_URL: undefined },
    { DATABASE_URL: 'postgresql://demo:synthetic@remote.invalid:55432/equime_test' },
    { DATABASE_URL: 'postgresql://demo:synthetic@127.0.0.1:5432/equime' },
    { DATABASE_URL: 'postgresql://demo:synthetic@127.0.0.1:5432/equime_test' },
    { DATABASE_URL: 'postgresql://demo:synthetic@127.0.0.1:55432/equime_test?host=remote.invalid' },
    { DATABASE_URL: 'https://127.0.0.1:55432/equime_test' },
    { DATABASE_URL: 'postgresql://demo:synthetic@127.0.0.1:55432/equime_test_backup' },
  ])('refuse une configuration non dédiée sans exposer ses paramètres %#', (change) => {
    expect(() => assertDemoSeedEnvironment({ ...safe, ...change })).toThrow(/^Seed refusé/);
  });
});
