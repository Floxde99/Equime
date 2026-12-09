import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { createIsolatedRuntimeRole, verifyIsolatedRuntimeRole } from './isolated-runtime-db.mjs';
import { isolatedTestEnv } from './isolated-test-env.mjs';

const network = 'equime-cda-tests_default';
const id = randomUUID().slice(0, 8);
const api = `equime-cda-web-api-${id}`;
const web = `equime-cda-web-${id}`;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 45_000 });
const inspect = (target) => JSON.parse(docker('inspect', target))[0];
const startedAt = new Date();
const revision = process.env.GITHUB_ACTIONS === 'true' ? process.env.GITHUB_SHA : null;
if (revision !== null) assert.match(revision, /^[a-f0-9]{40}$/);

for (const service of ['postgres', 'redis']) {
  const instance = inspect(`equime-cda-tests-${service}-1`);
  assert.equal(instance.Config.Labels['com.docker.compose.project'], 'equime-cda-tests');
  assert.equal(instance.Config.Labels['com.docker.compose.service'], service);
  assert.equal(instance.State.Health.Status, 'healthy');
  assert.ok(instance.NetworkSettings.Networks[network]);
  assert.ok(instance.Mounts.every(({ Type }) => Type === 'tmpfs'));
}
assert.equal(inspect(network).Labels['com.docker.compose.project'], 'equime-cda-tests');

const role = await createIsolatedRuntimeRole();
const containers = [];

function start(name, image, options = []) {
  const container = docker(
    'create',
    '--pull',
    'never',
    '--network',
    network,
    '--name',
    name,
    ...options,
    image
  ).trim();
  containers.push(container);
  docker('start', container);
}

// Effectue les requêtes à l’intérieur du réseau de recette, sans ouvrir de port hôte.
function verifyWeb() {
  const code = `
    import assert from 'node:assert/strict';
    const origin = 'http://${web}';
    const get = (path, headers) => fetch(origin + path, { headers, signal: AbortSignal.timeout(3000) });
    const ready = await get('/health/ready');
    assert.equal(ready.status, 200);
    const { timestamp, ...dependencies } = await ready.json();
    assert.ok(Number.isFinite(Date.parse(timestamp)));
    assert.deepEqual(dependencies, { status: 'ready', postgres: 'up', redis: 'up', draining: false });
    const home = await get('/');
    assert.equal(home.status, 200);
    const html = await home.text();
    const asset = html.match(/src="(\\/assets\\/[^"]+\\.js)"/)[1];
    assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
    const referer = origin + '/reinitialisation?token=referer-fictif-${id}';
    const legacy = await get('/reinitialisation?token=query-fictif-${id}', { referer });
    assert.equal(legacy.status, 200);
    assert.equal(await legacy.text(), html);
    const js = await get(asset, { referer });
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    assert.match(js.headers.get('cache-control'), /immutable/);
    await js.arrayBuffer();
    const catalog = await get('/api/v1/public/school-seasons');
    assert.equal(catalog.status, 200);
    assert.ok(Array.isArray((await catalog.json()).seasons));
    const account = await get('/api/v1/auth/me');
    assert.equal(account.status, 401);
    console.log(JSON.stringify({ asset, catalog: catalog.status, unauthenticated: account.status }));
  `;
  return JSON.parse(docker('exec', api, 'node', '--input-type=module', '-e', code));
}

let evidence;
try {
  execFileSync(process.execPath, ['scripts/deploy-database.js'], {
    cwd: fileURLToPath(new URL('../apps/api', import.meta.url)),
    env: { ...isolatedTestEnv(), DATABASE_APP_URL: role.url },
    stdio: 'inherit',
  });
  await verifyIsolatedRuntimeRole(role.url);
  const db = new URL(role.url);
  db.hostname = 'postgres';
  db.port = '5432';

  const apiImage = inspect('equime-cda-api:local').Id;
  const webImage = inspect('equime-cda-web:local').Id;
  start(api, apiImage, [
    '--network-alias',
    'api',
    '--tmpfs',
    '/app/uploads:uid=1000,gid=1000,mode=0700',
    '-e',
    'NODE_ENV=production',
    '-e',
    `DATABASE_URL=${db.href}`,
    '-e',
    'REDIS_URL=redis://redis:6379/1',
    '-e',
    'JWT_ACCESS_SECRET=isolated_equime_container_secret_not_for_production',
    '-e',
    'UPLOAD_DIR=/app/uploads',
  ]);
  for (let attempt = 0; ; attempt++) {
    try {
      docker(
        'exec',
        api,
        'node',
        '-e',
        'fetch("http://127.0.0.1:3000/health/ready", { signal: AbortSignal.timeout(1000) }).then(res => { if (!res.ok) process.exitCode = 1; }).catch(() => { process.exitCode = 1; });'
      );
      break;
    } catch (error) {
      if (attempt === 14 || !inspect(api).State.Running) throw error;
      await delay(500);
    }
  }
  start(web, webImage);
  const requests = verifyWeb();
  const logs = docker('logs', web);
  assert.match(logs, /GET \/reinitialisation HTTP\/1\.[01]" 200 /);
  assert.ok(logs.includes(`GET ${requests.asset} HTTP/1.`));
  assert.doesNotMatch(logs, new RegExp(`(?:query|referer)-fictif-${id}`));
  evidence = { revision, startedAt, apiImage, webImage, ...requests, webLogRedaction: true };
} finally {
  try {
    if (containers.length) docker('rm', '--force', ...containers.reverse());
  } finally {
    await role.cleanup();
  }
}

const directory = new URL('../test-results/web-container/', import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(
  new URL('latest.json', directory),
  JSON.stringify({ ...evidence, cleanup: true }, null, 2) + '\n'
);
console.log('Image web vérifiée : disponibilité, routes SPA et API, cache et journaux.');
