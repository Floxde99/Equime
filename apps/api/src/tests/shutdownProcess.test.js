import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

async function testPort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolve);
  });
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

it('le vrai point d’entrée de test ferme ses connexions après deux signaux locaux', async () => {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.DATABASE_URL !==
      'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' ||
    process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1'
  )
    throw new Error('Ce test de processus exige les services locaux isolés');
  const port = await testPort();
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    process.on('message', () => { process.emit('SIGTERM'); process.emit('SIGINT'); });
    await import('dotenv/config');
    if (process.env.NODE_ENV !== 'test' ||
      process.env.DATABASE_URL !== 'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' ||
      process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1')
      throw new Error('Environnement enfant non isolé');
    process.env.STRIPE_SECRET_KEY = '';
    process.env.STRIPE_WEBHOOK_SECRET = '';
    process.env.SENDGRID_API_KEY = '';
    await import('./src/index.js');
    process.send('started');
  `,
    ],
    {
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
      env: {
        ...process.env,
        PORT: String(port),
        LOG_LEVEL: 'silent',
        STRIPE_SECRET_KEY: '',
        STRIPE_WEBHOOK_SECRET: '',
        SENDGRID_API_KEY: '',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    }
  );
  // Ne pas exposer les éventuelles erreurs de configuration du processus enfant.
  child.stdout.resume();
  child.stderr.resume();
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
  const deadlines = new AbortController();
  try {
    const startup = await Promise.race([
      new Promise((resolve) => child.once('message', () => resolve(true))),
      exited.then(() => false),
      delay(10000, false, { signal: deadlines.signal }).catch(() => false),
    ]);
    expect(startup).toBe(true);
    let ready = false;
    for (let attempt = 0; attempt < 30 && !ready; attempt++) {
      if (child.exitCode !== null) break;
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health/ready`, {
          signal: AbortSignal.timeout(1000),
        });
        ready = response.status === 200;
      } catch {
        /* Attendre la seule API enfant créée pour ce test. */
      }
      if (!ready) await delay(100);
    }
    expect(ready).toBe(true);
    child.send('stop');
    const code = await Promise.race([
      exited,
      delay(12000, 'timeout', { signal: deadlines.signal }).catch(() => 'cancelled'),
    ]);
    expect(code).toBe(0);
  } finally {
    deadlines.abort();
    if (child.exitCode === null) child.kill('SIGKILL');
    await exited.catch(() => {});
  }
}, 20000);
