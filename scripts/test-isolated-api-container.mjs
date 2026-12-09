import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Image construite explicitement avec le Dockerfile courant, jamais téléchargée ici.
const image = 'equime-cda-api:local';
const name = `equime-cda-runtime-${randomUUID()}`;
const network = 'equime-cda-tests_default';
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 45000 }).trim();
const inspect = (target) => JSON.parse(docker('inspect', target))[0];
const digest = (data) => createHash('sha256').update(data).digest('hex');
let created = false;
const started = new Date().toISOString();

try {
  for (const service of ['postgres', 'redis']) {
    const container = inspect(`equime-cda-tests-${service}-1`);
    assert.equal(container.Config.Labels['com.docker.compose.project'], 'equime-cda-tests');
    assert.equal(container.State.Health.Status, 'healthy');
    assert.equal(container.HostConfig.Binds?.length ?? 0, 0);
    assert.ok(Object.keys(container.HostConfig.Tmpfs ?? {}).length > 0);
  }
  const imageId = inspect(image).Id;
  const imageLock = docker(
    'run',
    '--rm',
    '--pull',
    'never',
    '--network',
    'none',
    image,
    'node',
    '--input-type=module',
    '-e',
    'import fs from "node:fs"; import crypto from "node:crypto"; console.log(crypto.createHash("sha256").update(fs.readFileSync("package-lock.json")).digest("hex"))'
  );
  assert.equal(imageLock, digest(readFileSync(new URL('../package-lock.json', import.meta.url))));
  docker(
    'create',
    '--name',
    name,
    '--pull',
    'never',
    '--network',
    network,
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--tmpfs',
    '/app/uploads:uid=1000,gid=1000,mode=0700',
    '--tmpfs',
    '/tmp:mode=1777',
    '-e',
    'NODE_ENV=production',
    '-e',
    'DATABASE_URL=postgresql://equime_test:local_test_only@postgres:5432/equime_test',
    '-e',
    'REDIS_URL=redis://redis:6379/1',
    '-e',
    'JWT_ACCESS_SECRET=isolated_equime_container_secret_not_for_production',
    '-e',
    'UPLOAD_DIR=/app/uploads',
    imageId
  );
  created = true;
  async function ready() {
    let last = '';
    for (let i = 0; i < 30; i++) {
      assert.equal(inspect(name).State.Running, true, docker('logs', name));
      try {
        last = docker(
          'exec',
          name,
          'node',
          '--input-type=module',
          '-e',
          'const r=await fetch("http://127.0.0.1:3000/health/ready",{signal:AbortSignal.timeout(2000)}); console.log(JSON.stringify({status:r.status,body:await r.json()}))'
        );
        const response = JSON.parse(last);
        if (response.status === 200) {
          assert.equal(response.body.postgres, 'up');
          assert.equal(response.body.redis, 'up');
          assert.equal(response.body.draining, false);
          return;
        }
      } catch (error) {
        last = error.message;
      }
      await delay(1000);
    }
    throw new Error(`Readiness absente : ${last}`);
  }
  docker('start', name);
  await ready();
  docker('stop', '-t', '15', name);
  const stopped = inspect(name);
  assert.equal(stopped.State.ExitCode, 0);
  assert.equal(stopped.State.OOMKilled, false);
  assert.equal(stopped.State.Running, false);
  assert.match(docker('logs', name), /SIGTERM/);
  docker('start', name);
  await ready();
  assert.equal(inspect(name).Image, imageId);
  docker('stop', '-t', '15', name);
  assert.equal(inspect(name).State.ExitCode, 0);
  console.log(
    JSON.stringify(
      {
        started,
        finished: new Date().toISOString(),
        imageId,
        lockSha256: imageLock,
        signal: 'SIGTERM',
        exitCode: 0,
        readinessAfterRestart: true,
        scope:
          'Processus index.js, dépendances réelles, arrêt au repos et reprise ; pas de mutation en vol ni sauvegarde complète.',
      },
      null,
      2
    )
  );
} finally {
  if (created) docker('rm', '-f', name);
}
