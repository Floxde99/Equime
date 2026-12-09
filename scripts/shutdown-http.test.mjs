import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { test } from 'node:test';

import { createShutdown } from '../apps/api/src/lib/shutdown.js';

test(
  'une requête HTTP bloquée est interrompue au délai sans faux succès tardif',
  { timeout: 10000 },
  async () => {
    let enter, releaseJob;
    const entered = new Promise((resolve) => {
      enter = resolve;
    });
    const job = new Promise((resolve) => {
      releaseJob = resolve;
    });
    const calls = [];
    const server = createServer(() => enter());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const response = new Promise((resolve) => {
      const request = get({ hostname: '127.0.0.1', port: server.address().port, agent: false });
      request.once('error', (error) => resolve(error.code));
      request.once('response', (reply) => {
        reply.resume();
        resolve('unexpected-response');
      });
    });
    const stop = createShutdown({
      server,
      drain: () => calls.push('draining'),
      stopJobs: () => job,
      closePrisma: async () => calls.push('prisma-closed'),
      closeRedis: async () => calls.push('redis-closed'),
      forceRedis: () => calls.push('redis-forced'),
      exit: (code) => calls.push(`exit-${code}`),
      logger: { info() {}, error() {} },
      timeoutMs: 100,
    });
    try {
      await entered;
      const stopped = stop('SIGTERM');
      assert.equal(await response, 'ECONNRESET');
      assert.deepEqual(calls, ['draining', 'redis-forced', 'exit-1']);
      releaseJob();
      await stopped;
      assert.deepEqual(calls, ['draining', 'redis-forced', 'exit-1']);
    } finally {
      releaseJob();
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    }
  }
);

test(
  'le drain réel termine la réponse en vol et la tâche avant de fermer les dépendances',
  { timeout: 10000 },
  async () => {
    let releaseRequest, releaseJob, enteredRequest;
    const requestGate = new Promise((resolve) => {
      releaseRequest = resolve;
    });
    const jobGate = new Promise((resolve) => {
      releaseJob = resolve;
    });
    const entered = new Promise((resolve) => {
      enteredRequest = resolve;
    });
    const calls = [];
    const server = createServer(async (_request, response) => {
      enteredRequest();
      await requestGate;
      calls.push('mutation-finished');
      response.end('mutation terminée');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    const response = new Promise((resolve, reject) => {
      const request = get({ hostname: '127.0.0.1', port, agent: false }, (reply) => {
        let body = '';
        reply.setEncoding('utf8');
        reply.on('data', (chunk) => {
          body += chunk;
        });
        reply.on('end', () => resolve({ status: reply.statusCode, body }));
        reply.on('error', reject);
      });
      request.on('error', reject);
    });
    const stop = createShutdown({
      server,
      drain: () => calls.push('draining'),
      stopJobs: () => jobGate,
      closePrisma: async () => {
        calls.push('prisma-closed');
      },
      closeRedis: async () => {
        calls.push('redis-closed');
      },
      forceRedis: () => {
        calls.push('redis-forced');
      },
      exit: (code) => calls.push(`exit-${code}`),
      logger: { info() {}, error() {} },
      timeoutMs: 5000,
    });
    try {
      await entered;
      const stopped = stop('SIGTERM');
      assert.equal(server.listening, false);
      assert.deepEqual(calls, ['draining']);
      releaseRequest();
      assert.deepEqual(await response, { status: 200, body: 'mutation terminée' });
      assert.deepEqual(calls, ['draining', 'mutation-finished']);
      releaseJob();
      await stopped;
      assert.deepEqual(calls, [
        'draining',
        'mutation-finished',
        'prisma-closed',
        'redis-closed',
        'exit-0',
      ]);
    } finally {
      releaseRequest();
      releaseJob();
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      await response.catch(() => {});
    }
  }
);
