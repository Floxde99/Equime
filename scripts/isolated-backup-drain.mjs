import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import pg from 'pg';
import sharp from 'sharp';

import { createIsolatedRuntimeRole, verifyIsolatedRuntimeRole } from './isolated-runtime-db.mjs';

const image = 'equime-cda-api:local';
const network = 'equime-cda-tests_default';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const photoPathPattern = /^horses\/[a-f0-9-]{36}\.webp$/;

async function photoForm(background) {
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background } })
    .png()
    .toBuffer();
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), 'fixture.png');
  return form;
}

async function waitFor(check, message, timeout = 6000) {
  const deadline = Date.now() + timeout;
  do {
    if (await check()) return;
    await delay(75);
  } while (Date.now() < deadline);
  throw new Error(message);
}

function isolatedRedis(docker) {
  const [redis] = JSON.parse(docker(['inspect', 'equime-cda-tests-redis-1']).stdout);
  assert.equal(redis.Config.Labels['com.docker.compose.project'], 'equime-cda-tests');
  assert.equal(redis.Config.Labels['com.docker.compose.service'], 'redis');
  assert.equal(redis.State.Health.Status, 'healthy');
  assert(Object.hasOwn(redis.HostConfig.Tmpfs ?? {}, '/data'));
  assert(!redis.Mounts.some(({ Type }) => Type === 'volume' || Type === 'bind'));
  const command = (arg) => docker(['exec', redis.Id, 'redis-cli', '-n', '14', arg]).stdout.trim();
  assert.equal(command('DBSIZE'), '0', 'Base Redis de restauration occupée');
  return command;
}

function createApi(docker, { name, runId, imageId, databaseUrl, uploadsMount }) {
  const [networkInfo] = JSON.parse(docker(['network', 'inspect', network]).stdout);
  assert.equal(networkInfo.Labels['com.docker.compose.project'], 'equime-cda-tests');
  return docker([
    'create',
    '--pull',
    'never',
    '--name',
    name,
    '--label',
    `equime.restoration-test=${runId}`,
    '--network',
    network,
    '--publish',
    '127.0.0.1::3000',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--tmpfs',
    '/tmp:mode=1777',
    '--mount',
    uploadsMount,
    '--stop-signal',
    'SIGTERM',
    '--health-interval',
    '1s',
    '--health-timeout',
    '2s',
    '--health-retries',
    '10',
    '--health-cmd',
    'node -e "fetch(\'http://127.0.0.1:3000/health/ready\').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"',
    '-e',
    'NODE_ENV=production',
    '-e',
    `DATABASE_URL=${databaseUrl}`,
    '-e',
    'REDIS_URL=redis://redis:6379/14',
    '-e',
    'JWT_ACCESS_SECRET=isolated_equime_backup_drain_fixture_secret',
    '-e',
    'UPLOAD_DIR=/app/uploads',
    '-e',
    'SENDGRID_API_KEY=',
    '-e',
    'STRIPE_SECRET_KEY=',
    '-e',
    'STRIPE_WEBHOOK_SECRET=',
    imageId,
  ]).stdout.trim();
}

function inspectContainer(docker, id) {
  return JSON.parse(docker(['inspect', id]).stdout)[0];
}

async function startAndAuthenticate(docker, id, credentials) {
  docker(['start', id]);
  await waitFor(
    () => inspectContainer(docker, id).State.Health.Status === 'healthy',
    'API de recette indisponible',
    25000
  );
  const [binding] = inspectContainer(docker, id).NetworkSettings.Ports['3000/tcp'];
  assert.equal(binding.HostIp, '127.0.0.1');
  assert.match(binding.HostPort, /^\d+$/);
  const url = `http://127.0.0.1:${binding.HostPort}`;
  const login = await fetch(`${url}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify(credentials),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(login.status, 200, 'Connexion du compte de recette refusée');
  const { accessToken } = await login.json();
  assert.equal(typeof accessToken, 'string');
  return { url, headers: { Authorization: `Bearer ${accessToken}`, Connection: 'close' } };
}

function removeApi(docker, id, runId, redis) {
  assert.equal(inspectContainer(docker, id).Config.Labels['equime.restoration-test'], runId);
  docker(['rm', '--force', id]);
  assert.equal(redis('FLUSHDB'), 'OK');
  assert.equal(redis('DBSIZE'), '0');
}

function removeVolume(docker, volumeName, runId) {
  const [volume] = JSON.parse(docker(['volume', 'inspect', volumeName]).stdout);
  assert.equal(volume.Labels['equime.restoration-test'], runId);
  docker(['volume', 'rm', volumeName]);
}

export async function exerciseBackupDrain({
  docker,
  runId,
  sourceDb,
  uploads,
  stopReady,
  stopRelease,
  credentials,
  horseId,
  startBackup,
  replacePhoto = false,
}) {
  assert.match(runId, /^[a-f0-9]{32}$/);
  assert.equal(sourceDb, `restore_source_${runId}`);
  const redis = isolatedRedis(docker);

  const name = `equime-restore-api-${runId}`;
  const [imageInfo] = JSON.parse(docker(['image', 'inspect', image]).stdout);
  const files = ['package-lock.json', 'apps/api/src/index.js', 'apps/api/src/lib/shutdown.js'];
  const expected = await Promise.all(
    files.map(async (file) => sha256(await readFile(new URL(`../${file}`, import.meta.url))))
  );
  const fingerprint = JSON.parse(
    docker([
      'run',
      '--rm',
      '--pull',
      'never',
      '--network',
      'none',
      '--entrypoint',
      'node',
      imageInfo.Id,
      '-e',
      'const fs=require("node:fs"), crypto=require("node:crypto"); console.log(JSON.stringify(process.argv.slice(1).map(file=>crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"))));',
      ...files,
    ]).stdout
  );
  assert.deepEqual(fingerprint, expected, 'L’image API locale ne correspond pas au dépôt courant');

  const connection = {
    connectionString: `postgresql://equime_test:local_test_only@127.0.0.1:55432/${sourceDb}`,
    connectionTimeoutMillis: 4000,
    query_timeout: 3000,
  };
  const blocker = new pg.Client(connection);
  const observer = new pg.Client(connection);
  const volumeName = `equime-restore-uploads-${runId}`;
  let volumeCreated = false;
  let containerId, backup, response;
  try {
    if (replacePhoto) {
      docker(['volume', 'create', '--label', `equime.restoration-test=${runId}`, volumeName]);
      volumeCreated = true;
    }
    containerId = createApi(docker, {
      name,
      runId,
      imageId: imageInfo.Id,
      databaseUrl: `postgresql://equime_test:local_test_only@postgres:5432/${sourceDb}`,
      uploadsMount: replacePhoto
        ? `type=volume,source=${volumeName},target=/app/uploads`
        : `type=bind,source=${uploads},target=/app/uploads,readonly`,
    });
    const { url, headers } = await startAndAuthenticate(docker, containerId, credentials);
    const horseUrl = `${url}/api/v1/horses/${horseId}`;
    const upload = (body) =>
      fetch(`${horseUrl}/photo`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(13000),
      });
    const digestFile = (path) => {
      assert.match(path, photoPathPattern);
      const digest = docker(['exec', containerId, 'sha256sum', `/app/uploads/${path}`])
        .stdout.trim()
        .split(' ')[0];
      assert.match(digest, /^[a-f0-9]{64}$/);
      return digest;
    };
    let previousPath, previousDigest, replacementForm;
    if (replacePhoto) {
      docker(['exec', containerId, 'mkdir', '/app/uploads/licenses']);
      docker([
        'cp',
        join(uploads, 'licenses', 'licence.txt'),
        `${containerId}:/app/uploads/licenses/`,
      ]);
      const initial = await upload(await photoForm('#338855'));
      assert.equal(initial.status, 200, 'Photo initiale de recette refusée');
      previousPath = (await initial.json()).horse.photoUrl;
      previousDigest = digestFile(previousPath);
      replacementForm = await photoForm('#993344');
    }
    await blocker.connect();
    await observer.connect();
    const {
      rows: [identity],
    } = await blocker.query('SELECT current_database() AS db, pg_backend_pid() AS pid');
    assert.equal(identity.db, sourceDb);

    backup = startBackup(name);
    await waitFor(stopReady, 'La sauvegarde n’a pas atteint son étape d’arrêt', 20000);
    await blocker.query('BEGIN');
    const locked = await blocker.query('SELECT id FROM horses WHERE id = $1 FOR UPDATE', [horseId]);
    assert.equal(locked.rowCount, 1);
    const updatedName = 'Cheval modifié pendant le drain';
    let received;
    const request = replacePhoto
      ? upload(replacementForm)
      : fetch(horseUrl, {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: updatedName }),
          signal: AbortSignal.timeout(13000),
        });
    response = request
      .then(async (res) => ({ status: res.status, body: await res.json() }))
      .catch((error) => ({ error }))
      .then((result) => (received = result));
    await waitFor(async () => {
      if (received?.error) throw received.error;
      if (received) throw new Error(`Réponse HTTP ${received.status} avant l’attente SQL`);
      const { rowCount } = await observer.query(
        `SELECT pid FROM pg_stat_activity WHERE datname = current_database()
          AND $1 = ANY(pg_blocking_pids(pid)) AND query ILIKE '%horses%'`,
        [identity.pid]
      );
      return rowCount > 0;
    }, 'La mutation HTTP ne s’est pas bloquée sur la ligne de recette');
    await writeFile(stopRelease, '');
    await waitFor(() => /SIGTERM reçu/.test(docker(['logs', name]).stdout), 'SIGTERM non observé');
    await blocker.query('ROLLBACK');

    const result = await response;
    if (result.error) throw result.error;
    assert.equal(result.status, 200, 'Le drain a interrompu la mutation HTTP');
    const saved = await blocker.query('SELECT name, "photoUrl" FROM horses WHERE id = $1', [
      horseId,
    ]);
    const photoPath = replacePhoto ? result.body.horse.photoUrl : undefined;
    if (replacePhoto) {
      assert.match(photoPath, photoPathPattern);
      assert.notEqual(photoPath, previousPath);
      assert.equal(saved.rows[0].photoUrl, photoPath);
    } else {
      assert.equal(result.body.horse.name, updatedName);
      assert.equal(saved.rows[0].name, updatedName);
    }
    const capture = await backup;
    assert.equal(capture.status, 0, capture.stderr);
    const restarted = inspectContainer(docker, containerId);
    assert.equal(restarted.Id, containerId);
    assert.equal(restarted.Image, imageInfo.Id);
    assert.equal(restarted.State.Health.Status, 'healthy');
    let photoReplacement;
    if (replacePhoto) {
      const sha256 = digestFile(photoPath);
      assert.notEqual(sha256, previousDigest);
      docker(['exec', containerId, 'test', '!', '-e', `/app/uploads/${previousPath}`]);
      photoReplacement = { photoPath, sha256, previousPath, writableNamedVolume: true };
    }
    return {
      imageId: imageInfo.Id,
      imageLockfileSha256: fingerprint[0],
      httpStatus: result.status,
      sqlWaitObserved: true,
      sigtermObservedBeforeUnlock: true,
      apiHealthyAfterBackup: true,
      ...(photoReplacement && { photoReplacement }),
    };
  } finally {
    try {
      await writeFile(stopRelease, '');
    } finally {
      await Promise.all([blocker.end(), observer.end()]);
      await Promise.allSettled([backup, response]);
      try {
        if (containerId) removeApi(docker, containerId, runId, redis);
      } finally {
        if (volumeCreated) removeVolume(docker, volumeName, runId);
      }
    }
  }
}

export async function exerciseRecoveredApi({
  docker,
  sql,
  runId,
  imageId,
  credentials,
  horseId,
  photo,
  dump,
  uploads,
}) {
  assert.match(runId, /^[a-f0-9]{32}$/);
  assert.match(imageId, /^sha256:[a-f0-9]{64}$/);
  const redis = isolatedRedis(docker);
  const database = `restore_runtime_${runId}`;
  const volume = `equime-restore-recovered-uploads-${runId}`;
  const uploadsMount = `type=volume,source=${volume},target=/app/uploads`;
  const ownerUrl = `postgresql://equime_test:local_test_only@postgres:5432/${database}`;
  const startedAt = performance.now();
  let databaseCreated = false;
  let volumeCreated = false;
  let role, id;
  let result;
  const errors = [];
  try {
    sql('postgres', `CREATE DATABASE "${database}" TEMPLATE template0;`);
    databaseCreated = true;
    sql(database, dump);
    docker(['volume', 'create', '--label', `equime.restoration-test=${runId}`, volume]);
    volumeCreated = true;
    docker(
      [
        'run',
        '--rm',
        '-i',
        '--pull',
        'never',
        '--network',
        'none',
        '--read-only',
        '--mount',
        uploadsMount,
        '--entrypoint',
        'tar',
        imageId,
        '-xzf',
        '-',
        '-C',
        '/app/uploads',
        '-o',
        '--no-same-permissions',
      ],
      { input: uploads }
    );

    role = await createIsolatedRuntimeRole(database);
    const runtimeUrl = new URL(role.url);
    runtimeUrl.host = 'postgres:5432';
    const [networkInfo] = JSON.parse(docker(['network', 'inspect', network]).stdout);
    assert.equal(networkInfo.Labels['com.docker.compose.project'], 'equime-cda-tests');
    const [migrationImage] = JSON.parse(
      docker(['image', 'inspect', 'equime-cda-migrate:local']).stdout
    );
    const migrationFiles = ['package-lock.json', 'apps/api/scripts/deploy-database.js'];
    const migrationDigests = docker([
      'run',
      '--rm',
      '--pull',
      'never',
      '--network',
      'none',
      '--entrypoint',
      'sha256sum',
      migrationImage.Id,
      ...migrationFiles.map((file) => `/app/${file}`),
    ])
      .stdout.trim()
      .split(/\r?\n/)
      .map((line) => line.split(' ')[0]);
    assert.deepEqual(
      migrationDigests,
      await Promise.all(
        migrationFiles.map(async (file) =>
          sha256(await readFile(new URL(`../${file}`, import.meta.url)))
        )
      ),
      'L’image de migration locale ne correspond pas au dépôt courant'
    );
    const migration = docker([
      'run',
      '--rm',
      '--pull',
      'never',
      '--network',
      network,
      '--workdir',
      '/app/apps/api',
      '-e',
      `DATABASE_URL=${ownerUrl}`,
      '-e',
      `DATABASE_APP_URL=${runtimeUrl.href}`,
      migrationImage.Id,
      'node',
      'scripts/deploy-database.js',
    ]);
    assert.match(migration.stdout, /No pending migrations to apply/);
    await verifyIsolatedRuntimeRole(role.url);

    id = createApi(docker, {
      name: `equime-restore-recovered-api-${runId}`,
      runId,
      imageId,
      databaseUrl: runtimeUrl.href,
      uploadsMount,
    });
    const { url, headers } = await startAndAuthenticate(docker, id, credentials);
    const horseUrl = `${url}/api/v1/horses/${horseId}`;
    const request = (path, options) =>
      fetch(`${horseUrl}${path}`, { headers, signal: AbortSignal.timeout(5000), ...options });
    const horse = await request('');
    assert.equal(horse.status, 200);
    assert.equal((await horse.json()).horse.photoUrl, photo.photoPath);
    const restored = await request('/photo');
    assert.equal(restored.status, 200);
    assert.match(restored.headers.get('content-type'), /^image\/webp\b/);
    assert.equal(sha256(Buffer.from(await restored.arrayBuffer())), photo.sha256);

    const replaced = await request('/photo', { method: 'POST', body: await photoForm('#2222aa') });
    assert.equal(replaced.status, 200);
    const newPath = (await replaced.json()).horse.photoUrl;
    assert.match(newPath, photoPathPattern);
    assert.notEqual(newPath, photo.photoPath);
    const fresh = await request('/photo');
    assert.equal(fresh.status, 200);
    assert.notEqual(sha256(Buffer.from(await fresh.arrayBuffer())), photo.sha256);
    result = {
      freshDatabase: true,
      freshUploadsVolume: true,
      migrationImageId: migrationImage.Id,
      pendingMigrations: 0,
      privilegedOperationsRefused: 7,
      readinessPassed: true,
      restoredAccountLoginStatus: 200,
      restoredPhotoReadStatus: restored.status,
      restoredPhotoSha256: photo.sha256,
      newPhotoWriteStatus: replaced.status,
      newPhotoReadStatus: fresh.status,
      validatedArchiveToWorkingApiSeconds: (performance.now() - startedAt) / 1000,
    };
  } catch (error) {
    errors.push(error);
  } finally {
    for (const cleanup of [
      () => {
        if (id) removeApi(docker, id, runId, redis);
      },
      () => {
        if (volumeCreated) removeVolume(docker, volume, runId);
      },
      () => role?.cleanup(),
      () => {
        if (databaseCreated) sql('postgres', `DROP DATABASE "${database}";`);
      },
    ]) {
      try {
        await cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, 'Exercice de reprise API incomplet');
  return result;
}
