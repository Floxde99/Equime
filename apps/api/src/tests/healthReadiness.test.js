import express from 'express';
import request from 'supertest';
import { afterAll, expect, it } from 'vitest';

import { redis } from '../lib/redis.js';
import { createHealthRouter } from '../routes/health.routes.js';

function app(check) {
  const app = express();
  app.use('/health', createHealthRouter({ check, alive: async () => false }));
  return app;
}
it.each([
  [true, true, 200],
  [false, true, 503],
  [true, false, 503],
  [false, false, 503],
])('readiness PostgreSQL %s / Redis %s répond %s', async (postgres, redis, status) => {
  const response = await request(app(async () => ({ postgres, redis }))).get('/health/ready');
  expect(response.status).toBe(status);
  expect(response.body.status).toBe(status === 200 ? 'ready' : 'not_ready');
  expect(response.body.postgres).toBe(postgres ? 'up' : 'down');
  expect(response.body.redis).toBe(redis ? 'up' : 'down');
  expect(response.headers['cache-control']).toBe('no-store');
});
it('la vie du processus reste distincte de la disponibilité des dépendances', async () => {
  const service = app(async () => ({ postgres: false, redis: false }));
  const live = await request(service).get('/health');
  expect(live.status).toBe(200);
  expect(live.body.redis).toBe('down');
  expect((await request(service).get('/health/ready')).status).toBe(503);
});
it('une erreur inattendue de sonde ne révèle aucun détail technique', async () => {
  const response = await request(
    app(async () => {
      throw new Error('postgresql://SECRET_FIXTURE');
    })
  ).get('/health/ready');
  expect(response.status).toBe(503);
  expect(JSON.stringify(response.body)).not.toContain('SECRET_FIXTURE');
});
afterAll(() => redis.disconnect());
it('le retrait reste 503 même si les deux dépendances sont disponibles', async () => {
  const response = await request(
    app(async () => ({ postgres: true, redis: true, draining: true }))
  ).get('/health/ready');
  expect(response.status).toBe(503);
  expect(response.body.draining).toBe(true);
  expect(response.body.postgres).toBe('up');
});
