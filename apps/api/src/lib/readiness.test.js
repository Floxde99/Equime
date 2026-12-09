import { expect, it, vi } from 'vitest';

import { createReadinessCheck } from './readiness.js';
import { createRuntimeState } from './runtimeState.js';

it('un arrêt ne peut pas être annulé dans le même processus', () => {
  const state = createRuntimeState();
  expect(state.isDraining()).toBe(false);
  state.drain();
  state.drain();
  expect(state.isDraining()).toBe(true);
});
it('un processus retiré ne sonde plus ses dépendances', async () => {
  const state = createRuntimeState();
  state.drain();
  const postgresProbe = vi.fn(),
    redisProbe = vi.fn();
  const check = createReadinessCheck({ postgresProbe, redisProbe, isDraining: state.isDraining });
  expect(await check()).toEqual({ postgres: null, redis: null, draining: true });
  expect(postgresProbe).not.toHaveBeenCalled();
  expect(redisProbe).not.toHaveBeenCalled();
});
it('un résultat de sonde commencé avant l’arrêt ne rétablit pas la readiness', async () => {
  const state = createRuntimeState();
  let finish;
  const check = createReadinessCheck({
    postgresProbe: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    redisProbe: async () => true,
    isDraining: state.isDraining,
  });
  const response = check();
  state.drain();
  finish(true);
  expect(await response).toEqual({ postgres: true, redis: true, draining: true });
});
it('les dépendances disponibles ne sont prêtes que hors arrêt', async () => {
  const check = createReadinessCheck({
    postgresProbe: async () => true,
    redisProbe: async () => true,
    isDraining: () => false,
  });
  expect(await check()).toEqual({ postgres: true, redis: true, draining: false });
});
