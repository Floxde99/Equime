import { afterEach, expect, it, vi } from 'vitest';

import { createHealthProbe } from './healthProbe.js';

afterEach(() => vi.useRealTimers());
it('partage les appels concurrents et nettoie le timer après succès', async () => {
  vi.useFakeTimers();
  let resolve;
  const task = vi.fn(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  const probe = createHealthProbe(task);
  const first = probe(),
    second = probe();
  await Promise.resolve();
  expect(task).toHaveBeenCalledTimes(1);
  resolve(true);
  expect(await first).toBe(true);
  expect(await second).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  expect(await probe()).toBe(true);
  expect(task).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  const next = probe();
  await Promise.resolve();
  resolve(true);
  expect(await next).toBe(true);
  expect(task).toHaveBeenCalledTimes(2);
});
it('borne la réponse sans accumuler de sondes si le transport reste bloqué', async () => {
  vi.useFakeTimers();
  let resolve;
  const task = vi.fn(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  const probe = createHealthProbe(task);
  const response = probe();
  await vi.advanceTimersByTimeAsync(500);
  expect(await response).toBe(false);
  for (let index = 0; index < 10; index++) expect(await probe()).toBe(false);
  expect(task).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
  resolve(false);
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(1000);
  const recovered = probe();
  await Promise.resolve();
  resolve(true);
  expect(await recovered).toBe(true);
  expect(task).toHaveBeenCalledTimes(2);
});
it.each([
  () => {
    throw new Error('secret');
  },
  () => Promise.reject(new Error('secret')),
])('convertit une erreur de dépendance en indisponibilité et nettoie le timer', async (task) => {
  vi.useFakeTimers();
  expect(await createHealthProbe(task)()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
