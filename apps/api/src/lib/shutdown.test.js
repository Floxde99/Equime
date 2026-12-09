import { afterEach, expect, it, vi } from 'vitest';

import { createShutdown } from './shutdown.js';

afterEach(() => vi.useRealTimers());
function fixture(overrides = {}) {
  let finishHttp, finishJobs;
  const calls = [];
  const options = {
    server: {
      close: vi.fn((callback) => {
        calls.push('http');
        finishHttp = callback;
      }),
      closeAllConnections: vi.fn(),
    },
    drain: vi.fn(() => calls.push('drain')),
    stopJobs: vi.fn(() => {
      calls.push('jobs');
      return new Promise((resolve) => {
        finishJobs = resolve;
      });
    }),
    closePrisma: vi.fn(async () => {
      calls.push('prisma');
    }),
    closeRedis: vi.fn(async () => {
      calls.push('redis');
    }),
    forceRedis: vi.fn(),
    exit: vi.fn(),
    logger: { info: vi.fn(), error: vi.fn() },
    ...overrides,
  };
  return {
    options,
    calls,
    stop: createShutdown(options),
    finishHttp: (error) => finishHttp(error),
    finishJobs: () => finishJobs(),
  };
}
async function begin(current) {
  const done = current.stop('SIGTERM');
  await Promise.resolve();
  return { done };
}
it('retire la readiness et attend le HTTP et les tâches avant de fermer Prisma/Redis', async () => {
  vi.useFakeTimers();
  const current = fixture();
  const { done } = await begin(current);
  expect(current.calls[0]).toBe('drain');
  current.finishHttp();
  await Promise.resolve();
  expect(current.options.closePrisma).not.toHaveBeenCalled();
  current.finishJobs();
  await done;
  expect(current.calls.slice(-2).sort()).toEqual(['prisma', 'redis']);
  expect(current.options.exit).toHaveBeenCalledExactlyOnceWith(0);
  expect(vi.getTimerCount()).toBe(0);
});
it('plusieurs signaux partagent le même arrêt', async () => {
  vi.useFakeTimers();
  const current = fixture();
  const { done } = await begin(current);
  expect(current.stop('SIGINT')).toBe(done);
  current.finishJobs();
  current.finishHttp();
  await done;
  for (const action of ['drain', 'stopJobs', 'closePrisma', 'closeRedis', 'exit'])
    expect(current.options[action]).toHaveBeenCalledTimes(1);
  expect(current.options.server.close).toHaveBeenCalledTimes(1);
});
it.each(['closePrisma', 'closeRedis'])(
  'une erreur %s ne masque pas le nettoyage de l’autre ressource',
  async (action) => {
    vi.useFakeTimers();
    const current = fixture({
      [action]: vi.fn(async () => {
        throw new Error('SECRET_FIXTURE');
      }),
    });
    const { done } = await begin(current);
    current.finishJobs();
    current.finishHttp();
    await done;
    expect(current.options.closePrisma).toHaveBeenCalledTimes(1);
    expect(current.options.closeRedis).toHaveBeenCalledTimes(1);
    expect(current.options.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(JSON.stringify(current.options.logger.error.mock.calls)).not.toContain('SECRET_FIXTURE');
    expect(current.options.forceRedis).toHaveBeenCalledTimes(action === 'closeRedis' ? 1 : 0);
    expect(vi.getTimerCount()).toBe(0);
  }
);
it('une erreur de fermeture HTTP ferme quand même les ressources et signale un échec', async () => {
  vi.useFakeTimers();
  const current = fixture();
  const { done } = await begin(current);
  current.finishJobs();
  current.finishHttp(new Error('http'));
  await done;
  expect(current.options.closePrisma).toHaveBeenCalledTimes(1);
  expect(current.options.exit).toHaveBeenCalledExactlyOnceWith(1);
});
it('le délai détruit les connexions et un résultat tardif ne produit pas de succès', async () => {
  vi.useFakeTimers();
  const current = fixture();
  const { done } = await begin(current);
  await vi.advanceTimersByTimeAsync(10000);
  expect(current.options.server.closeAllConnections).toHaveBeenCalledTimes(1);
  expect(current.options.forceRedis).toHaveBeenCalledTimes(1);
  expect(current.options.exit).toHaveBeenCalledExactlyOnceWith(1);
  current.finishHttp();
  current.finishJobs();
  await done;
  expect(current.options.exit).toHaveBeenCalledTimes(1);
  expect(current.options.closePrisma).not.toHaveBeenCalled();
});
it('le délai reste actif si une fermeture de dépendance ne termine jamais', async () => {
  vi.useFakeTimers();
  const current = fixture({ closePrisma: vi.fn(() => new Promise(() => {})) });
  await begin(current);
  current.finishHttp();
  current.finishJobs();
  await vi.advanceTimersByTimeAsync(10000);
  expect(current.options.closeRedis).toHaveBeenCalledTimes(1);
  expect(current.options.exit).toHaveBeenCalledExactlyOnceWith(1);
});
