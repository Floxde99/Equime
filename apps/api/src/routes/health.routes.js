// @ts-check
import { Router } from 'express';

import { pingRedis } from '../lib/redis.js';
import { checkReadiness } from '../services/healthService.js';

export function createHealthRouter({ check = checkReadiness, alive = pingRedis } = {}) {
  const router = Router();

  /**
   * GET /health — endpoint public de supervision.
   * Répond 200 dès que le process est vivant ; l'état Redis est informatif.
   */
  router.get('/', async (_req, res) => {
    const redisUp = await alive();
    res.set('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      uptime: Math.round(process.uptime()),
      redis: redisUp ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/ready', async (_req, res) => {
    let dependencies;
    try {
      dependencies = await check();
    } catch {
      dependencies = { postgres: false, redis: false };
    }
    const ready =
      !dependencies.draining && dependencies.postgres === true && dependencies.redis === true;
    res
      .set('Cache-Control', 'no-store')
      .status(ready ? 200 : 503)
      .json({
        status: ready ? 'ready' : 'not_ready',
        postgres:
          dependencies.postgres === null
            ? 'unknown'
            : dependencies.postgres === true
              ? 'up'
              : 'down',
        redis:
          dependencies.redis === null ? 'unknown' : dependencies.redis === true ? 'up' : 'down',
        draining: dependencies.draining === true,
        timestamp: new Date().toISOString(),
      });
  });
  return router;
}

export default createHealthRouter();
