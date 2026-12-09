import process from 'node:process';

import { test as base, expect } from '@playwright/test';
import { Redis } from 'ioredis';

import { assertDemoSeedEnvironment } from '../../apps/api/prisma/seed-safety.js';

export { expect };
export const test = base.extend({
  _rateRedis: [
    // Playwright exige un motif objet, même sans dépendance de fixture.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      assertDemoSeedEnvironment(process.env);
      if (process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1')
        throw new Error('Les tests navigateur exigent le Redis local isolé');
      const redis = new Redis(process.env.REDIS_URL);
      try {
        await use(redis);
      } finally {
        redis.disconnect();
      }
    },
    { scope: 'worker' },
  ],
  _isolatedRates: [
    async ({ _rateRedis }, use) => {
      const keys = await _rateRedis.keys('rl:*');
      if (keys.length) await _rateRedis.del(...keys);
      await use();
    },
    { auto: true },
  ],
});
