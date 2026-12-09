import { afterEach, expect, it, vi } from 'vitest';

import { startPollingWorker } from './pollingWorker.js';

afterEach(() => vi.useRealTimers());
it('ne superpose pas les lots et attend la tâche engagée pendant son arrêt', async () => {
  vi.useFakeTimers();
  let release, shouldStop;
  const run = vi.fn((options) => {
    shouldStop = options.shouldStop;
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  const worker = startPollingWorker({ run, onError: vi.fn(), intervalMs: 100 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(run).toHaveBeenCalledTimes(1);
  let stopped = false;
  const completion = worker.stop().then(() => {
    stopped = true;
  });
  expect(shouldStop()).toBe(true);
  expect(stopped).toBe(false);
  release();
  await completion;
  await vi.advanceTimersByTimeAsync(1000);
  expect(run).toHaveBeenCalledTimes(1);
});
it('signale une erreur de lot sans arrêter les tentatives suivantes', async () => {
  vi.useFakeTimers();
  const onError = vi.fn(),
    run = vi.fn().mockRejectedValueOnce(new Error('DB indisponible')).mockResolvedValue(undefined);
  const worker = startPollingWorker({ run, onError, intervalMs: 100 });
  await vi.advanceTimersByTimeAsync(100);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledTimes(2);
  await worker.stop();
});
