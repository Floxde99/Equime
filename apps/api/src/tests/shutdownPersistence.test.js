import { once } from 'node:events';

import { afterAll, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import { startPollingWorker } from '../lib/pollingWorker.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';
import { runtimeState } from '../lib/runtimeState.js';
import { createShutdown } from '../lib/shutdown.js';

import {
  accessTokenFor,
  createUser,
  resetAuthTables,
  resetCoreTables,
  resetRateLimits,
} from './coreHelpers.js';

afterAll(async () => {
  await resetCoreTables();
  await resetAuthTables();
  await prisma.$disconnect();
  redis.disconnect();
});

it('le drain de l’application attend la mutation SQL retenue avant de fermer PostgreSQL et Redis', async () => {
  await resetCoreTables();
  await resetAuthTables();
  await resetRateLimits();
  const admin = await createUser({ role: 'admin', email: 'drain-fixture@test.fr' });
  const token = await accessTokenFor(admin);
  const horse = await prisma.horse.create({ data: { name: 'Avant drain' } });
  let unlock, acquired;
  const gate = new Promise((resolve) => {
    unlock = resolve;
  });
  const locked = new Promise((resolve) => {
    acquired = resolve;
  });
  const holder = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM horses WHERE id = ${horse.id} FOR UPDATE`;
      acquired();
      await gate;
    },
    { timeout: 15000 }
  );
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const exit = vi.fn();
  const closePrisma = vi.fn(() => prisma.$disconnect());
  const closeRedis = vi.fn(() => redis.quit());
  let releaseJob, jobEntered;
  const jobGate = new Promise((resolve) => {
    releaseJob = resolve;
  });
  const jobStarted = new Promise((resolve) => {
    jobEntered = resolve;
  });
  const jobError = vi.fn();
  const runJob = vi.fn(async () => {
    jobEntered();
    await jobGate;
    // Une vraie lecture SQL après le HTTP détecte une fermeture prématurée
    // des dépendances ; la tâche est synthétique, le worker est celui du serveur.
    const saved = await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } });
    expect(saved.name).toBe('Après drain');
  });
  const worker = startPollingWorker({ run: runJob, onError: jobError });
  let pending;
  try {
    await locked;
    await jobStarted;
    pending = fetch(`http://127.0.0.1:${server.address().port}/api/v1/horses/${horse.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Connection: 'close',
      },
      body: JSON.stringify({ name: 'Après drain' }),
    });
    await vi.waitFor(
      async () => {
        const rows =
          await prisma.$queryRaw`SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%horses%'`;
        expect(rows.length).toBeGreaterThan(0);
      },
      { timeout: 5000, interval: 25 }
    );
    const stop = createShutdown({
      server,
      drain: runtimeState.drain,
      stopJobs: () => worker.stop(),
      closePrisma,
      closeRedis,
      forceRedis: () => redis.disconnect(),
      exit,
      logger: { info() {}, error() {} },
    });
    const stopped = stop('SIGTERM');
    expect(runtimeState.isDraining()).toBe(true);
    expect(server.listening).toBe(false);
    expect(closePrisma).not.toHaveBeenCalled();
    expect(closeRedis).not.toHaveBeenCalled();
    unlock();
    await holder;
    const response = await pending;
    expect(response.status).toBe(200);
    expect((await response.json()).horse.name).toBe('Après drain');
    expect(closePrisma).not.toHaveBeenCalled();
    expect(closeRedis).not.toHaveBeenCalled();
    releaseJob();
    await stopped;
    expect(jobError).not.toHaveBeenCalled();
    expect(runJob).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(closePrisma).toHaveBeenCalledTimes(1);
    expect(closeRedis).toHaveBeenCalledTimes(1);
    expect((await prisma.horse.findUniqueOrThrow({ where: { id: horse.id } })).name).toBe(
      'Après drain'
    );
  } finally {
    unlock();
    releaseJob();
    await worker.stop();
    await holder;
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await pending?.catch(() => {});
  }
}, 20000);
