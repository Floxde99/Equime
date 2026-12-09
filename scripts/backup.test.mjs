import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
assert(existsSync(shell), 'Bash requis');
const script = fileURLToPath(new URL('./backup-instance.sh', import.meta.url));
const posix = (path) => path.replaceAll('\\', '/');
const project = 'equime-fixture';
const fixedStamp = '2026-10-16_120000';
const previousStamp = '2010-01-01_1200';
const previousNames = [
  `${project}_db_${previousStamp}.sql.gz`,
  `${project}_uploads_${previousStamp}.tar.gz`,
  `${project}_${previousStamp}.sha256`,
];

async function scenario({
  failure = '',
  retention = '14',
  remote = false,
  concurrent = false,
  collision = false,
  emptyUploads = false,
  staleLock = false,
} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'equime-backup-test-'));
  try {
    const destination = join(directory, 'backups');
    await mkdir(destination);
    await mkdir(join(directory, 'uploads'));
    await mkdir(join(directory, 'ready'));
    if (staleLock) {
      await mkdir(join(directory, 'locks', `${project}.lock`), { recursive: true });
      await writeFile(join(directory, 'locks', `${project}.lock`, 'owner'), '999999');
    }
    if (!emptyUploads)
      await writeFile(join(directory, 'uploads', 'licence.txt'), 'fichier synthetique\n');
    await writeFile(join(directory, 'invalid.tar.gz'), gzipSync('ceci nest pas une archive tar'));
    await writeFile(join(directory, 'env'), 'POSTGRES_USER=equime_test\nPOSTGRES_DB=equime_test\n');
    await writeFile(join(directory, 'calls'), '');
    const oldDate = new Date(Date.now() - 31 * 86400000);
    for (const name of [...previousNames, 'autre_projet.sha256', `${project}_note.txt`]) {
      await writeFile(join(destination, name), 'archive anterieure a conserver en cas de panne');
      await utimes(join(destination, name), oldDate, oldDate);
    }
    const collisionNames = [
      `${project}_db_${fixedStamp}_COLLISION.sql.gz`,
      `${project}_uploads_${fixedStamp}_COLLISION.tar.gz`,
      `${project}_${fixedStamp}_COLLISION.sha256`,
    ];
    if (collision)
      for (const name of collisionNames) await writeFile(join(destination, name), 'ne pas ecraser');
    await writeFile(
      join(directory, 'driver.sh'),
      `#!/usr/bin/env bash
set -euo pipefail
date() { if [[ "$1" == +%F_* ]]; then printf '%s\\n' "$MOCK_STAMP"; else command date "$@"; fi; }
mktemp() {
  if [ "$MOCK_COLLISION" = 1 ]; then
    local target="$MOCK_DEST/.equime-fixture_backup_$MOCK_STAMP.COLLISION"
    command mkdir "$target"
    printf '%s\\n' "$target"
  else command mktemp "$@"; fi
}
docker() {
  printf 'docker:%s\\n' "$*" >> "$MOCK_CALLS"
  if [ "$1" = inspect ]; then
    if [[ "$*" == *'{{.Image}}'* ]]; then printf 'sha256:%064d\\n' 0
    elif [[ "$*" == *'{{.State.Status}}'* ]]; then
      case "$MOCK_FAILURE" in
        exit137) printf 'exited 137 false\\n' ;;
        oom) printf 'exited 0 true\\n' ;;
        changed)
          if [ "$(grep -c '{{.State.Status}}' "$MOCK_CALLS")" -gt 1 ]; then printf 'running 0 false\\n'
          else printf 'exited 0 false\\n'; fi ;;
        *) printf 'exited 0 false\\n' ;;
      esac
    else
      if [ "$MOCK_FAILURE" = health ]; then printf 'true unhealthy\\n'
      else printf 'true healthy\\n'; fi
    fi
    return
  fi
  if [ "$1" = start ]; then [ "$MOCK_FAILURE" != start ]; return; fi
  if [[ "$*" == *' stop -t 15 api' ]]; then [ "$MOCK_FAILURE" != stop ]; return; fi
  if [[ "$*" == *' config'* ]]; then
    [ "$MOCK_FAILURE" != config ] || return 11
    printf 'name: equime-fixture\\n'; return
  fi
  if [[ "$*" == *' ps '* ]]; then
    [ "$MOCK_FAILURE" != ps ] || return 12
    [ "$MOCK_FAILURE" != stopped ] || return 0
    printf 'fixture-api\\n'; return
  fi
  if [[ "$*" == *' pg_dump '* ]]; then
    if [ "$MOCK_FAILURE" = signal ]; then kill -TERM "$$"; return 19; fi
    if [ "$MOCK_CONCURRENT" = 1 ]; then
      touch "$MOCK_READY/$MOCK_RUN"
      for ((i=0;i<500;i++)); do [ ! -f "$MOCK_RELEASE" ] || break; sleep 0.02; done
      [ -f "$MOCK_RELEASE" ] || return 90
    fi
    printf '%s\\n' "-- fixture $MOCK_RUN" 'SELECT 1;'
    [ "$MOCK_FAILURE" != dump ]; return
  fi
  if [[ "$*" == *'--entrypoint tar '* ]]; then
    if [ "$MOCK_FAILURE" = tar ]; then printf 'partiel'; return 13; fi
    if [ "$MOCK_FAILURE" = invalidtar ]; then cat "$MOCK_INVALID_TAR"; return; fi
    command tar czf - -C "$MOCK_UPLOADS" .; return
  fi
  return 99
}
sha256sum() {
  if [ "$MOCK_FAILURE" = hash ]; then printf 'incomplet\\n'; return 14; fi
  command sha256sum "$@"
}
ln() {
  MOCK_LINK_COUNT=$((MOCK_LINK_COUNT+1))
  printf 'ln:%s\\n' "$*" >> "$MOCK_CALLS"
  if [ "$MOCK_FAILURE" = link2 ] && [ "$MOCK_LINK_COUNT" = 2 ]; then return 15; fi
  if [ "$MOCK_FAILURE" = link3 ] && [ "$MOCK_LINK_COUNT" = 3 ]; then return 16; fi
  command ln "$@"
}
rclone() {
  MOCK_REMOTE_COUNT=$((MOCK_REMOTE_COUNT+1))
  printf 'rclone:%s\\n' "$*" >> "$MOCK_CALLS"
  if [ "$MOCK_FAILURE" = remote1 ] && [ "$MOCK_REMOTE_COUNT" = 1 ]; then return 17; fi
  if [ "$MOCK_FAILURE" = remote3 ] && [ "$MOCK_REMOTE_COUNT" = 3 ]; then return 18; fi
}
export -f date mktemp docker sha256sum ln rclone
if [ "$MOCK_CONCURRENT" = 1 ]; then
  MOCK_RUN=first bash "$MOCK_SCRIPT" compose.fixture "$MOCK_ENV" "$MOCK_DEST" & first=$!
  for ((i=0;i<500;i++)); do [ ! -f "$MOCK_READY/first" ] || break; sleep 0.02; done
  MOCK_RUN=second bash "$MOCK_SCRIPT" compose.fixture "$MOCK_ENV" "$MOCK_DEST" & second=$!
  set +e
  wait "$second"; b=$?
  set -e
  early="$(find "$MOCK_DEST" -maxdepth 1 -type f -name '*2026-10-16*' -print)"
  printf '%s' "$early" > "$MOCK_EARLY"
  touch "$MOCK_RELEASE"
  set +e
  wait "$first"; a=$?
  set -e
  printf '%s|%s' "$a" "$b" > "$MOCK_STATUSES"
  [ "$a" = 0 ] && [ "$b" != 0 ]
else bash "$MOCK_SCRIPT" compose.fixture "$MOCK_ENV" "$MOCK_DEST"; fi
`
    );
    const result = spawnSync(shell, [posix(join(directory, 'driver.sh'))], {
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        BACKUP_RETENTION_DAYS: retention,
        BACKUP_RCLONE_REMOTE: remote ? 'fixture-crypt:' : '',
        BACKUP_LOCK_DIRECTORY: posix(join(directory, 'locks')),
        MOCK_SCRIPT: posix(script),
        MOCK_ENV: posix(join(directory, 'env')),
        MOCK_DEST: posix(destination),
        MOCK_CALLS: posix(join(directory, 'calls')),
        MOCK_UPLOADS: posix(join(directory, 'uploads')),
        MOCK_INVALID_TAR: posix(join(directory, 'invalid.tar.gz')),
        MOCK_FAILURE: failure,
        MOCK_STAMP: fixedStamp,
        MOCK_CONCURRENT: concurrent ? '1' : '',
        MOCK_RUN: 'single',
        MOCK_READY: posix(join(directory, 'ready')),
        MOCK_RELEASE: posix(join(directory, 'release')),
        MOCK_EARLY: posix(join(directory, 'early')),
        MOCK_STATUSES: posix(join(directory, 'statuses')),
        MOCK_LINK_COUNT: '0',
        MOCK_REMOTE_COUNT: '0',
        MOCK_COLLISION: collision ? '1' : '',
      },
    });
    assert.equal(result.error, undefined);
    assert(result.status >= 0 && result.status <= 255, `Bash indisponible : ${result.stderr}`);
    const names = await readdir(destination);
    const content = Object.fromEntries(
      await Promise.all(
        names
          .filter((name) => !name.startsWith('.'))
          .map(async (name) => [name, await readFile(join(destination, name))])
      )
    );
    return {
      ...result,
      names,
      content,
      calls: await readFile(join(directory, 'calls'), 'utf8'),
      previousNames,
      collisionNames,
      early: concurrent ? await readFile(join(directory, 'early'), 'utf8') : '',
      statuses: concurrent ? await readFile(join(directory, 'statuses'), 'utf8') : '',
      lockOwner: existsSync(join(directory, 'locks', `${project}.lock`, 'owner'))
        ? await readFile(join(directory, 'locks', `${project}.lock`, 'owner'), 'utf8')
        : null,
    };
  } finally {
    const target = resolve(directory);
    assert(target.startsWith(`${resolve(tmpdir())}${sep}`));
    assert(basename(target).startsWith('equime-backup-test-'));
    await rm(target, { recursive: true, force: true });
  }
}

function published(result) {
  return result.names.filter((name) => name.includes('2026-10-16'));
}
function validatePairs(result, expectedCount) {
  const manifests = published(result).filter((name) => name.endsWith('.sha256'));
  assert.equal(manifests.length, expectedCount);
  for (const manifest of manifests) {
    const lines = result.content[manifest].toString().trim().split(/\r?\n/);
    assert.equal(lines.length, 2);
    for (const line of lines) {
      const match = line.match(/^([a-f0-9]{64}) [ *](.+)$/);
      assert(match);
      assert(result.content[match[2]], 'Archive du manifeste absente');
      assert.equal(createHash('sha256').update(result.content[match[2]]).digest('hex'), match[1]);
      gunzipSync(result.content[match[2]]);
    }
  }
  assert(!result.names.some((name) => name.startsWith('.')));
}

test('une maintenance concurrente est refusée sans reprendre le service détenu par le premier producteur', async () => {
  const result = await scenario({ concurrent: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.statuses, '0|1');
  assert.equal(result.early, '', 'Aucune archive publiée pendant le dump retenu');
  validatePairs(result, 1);
  const sql = published(result)
    .filter((name) => name.endsWith('.sql.gz'))
    .map((name) => gunzipSync(result.content[name]).toString());
  assert(sql.some((value) => value.includes('fixture first')));
  assert(!sql.some((value) => value.includes('fixture second')));
  assert.equal(
    result.calls.split('\n').filter((line) => line === 'docker:start fixture-api').length,
    1
  );
  assert.equal(result.lockOwner, null);
});

test('un verrou abandonné refuse la maintenance sans supprimer son propriétaire ni arrêter l’API', async () => {
  const result = await scenario({ staleLock: true });
  assert.notEqual(result.status, 0);
  assert.equal(result.lockOwner, '999999');
  assert.deepEqual(published(result), []);
  assert.doesNotMatch(result.calls, / stop |docker:start|pg_dump/);
});

test('un répertoire uploads vide reste sauvegardable avec son entrée racine', async () => {
  const result = await scenario({ emptyUploads: true });
  assert.equal(result.status, 0, result.stderr);
  validatePairs(result, 1);
  assert.match(result.calls, /--network none --read-only --cap-drop ALL/);
  assert.match(result.calls, /--volumes-from fixture-api:ro/);
  assert.match(result.calls, /pg_dump .* --no-owner --no-acl/);
  assert(result.calls.indexOf(' stop -t 15 api') < result.calls.indexOf(' pg_dump '));
  assert(
    result.calls.indexOf('--entrypoint tar ') < result.calls.indexOf('docker:start fixture-api')
  );
});

for (const failure of [
  'config',
  'ps',
  'stopped',
  'dump',
  'tar',
  'invalidtar',
  'hash',
  'link2',
  'link3',
  'stop',
  'exit137',
  'oom',
  'start',
  'health',
  'changed',
  'signal',
])
  test(`${failure} : aucun ensemble publié et aucune rotation après échec`, async () => {
    const result = await scenario({ failure, remote: true });
    assert.notEqual(result.status, 0);
    assert.deepEqual(published(result), []);
    assert(!result.names.some((name) => name.startsWith('.')));
    for (const name of result.previousNames) assert(result.names.includes(name));
    assert.doesNotMatch(result.calls, /rclone:/);
    assert.equal(result.lockOwner, null);
    if (
      [
        'stop',
        'exit137',
        'oom',
        'dump',
        'tar',
        'invalidtar',
        'start',
        'health',
        'changed',
        'signal',
      ].includes(failure)
    )
      assert.match(result.calls, /docker:start fixture-api/);
    if (['stop', 'exit137', 'oom'].includes(failure))
      assert.doesNotMatch(result.calls, / pg_dump /);
  });

test('une collision de nom ne remplace ni ne supprime les fichiers antérieurs', async () => {
  const result = await scenario({ collision: true });
  assert.notEqual(result.status, 0);
  for (const name of result.collisionNames)
    assert.equal(result.content[name].toString(), 'ne pas ecraser');
});

for (const failure of ['remote1', 'remote3'])
  test(`${failure} : paire locale valide conservée et anciennes archives non purgées`, async () => {
    const result = await scenario({ failure, remote: true });
    assert.notEqual(result.status, 0);
    validatePairs(result, 1);
    for (const name of result.previousNames) assert(result.names.includes(name));
    assert.doesNotMatch(result.stdout, /Sauvegarde terminée/);
  });

test('copie distante avec manifeste en dernier, rotation limitée aux anciennes paires du projet', async () => {
  const result = await scenario({ remote: true });
  assert.equal(result.status, 0, result.stderr);
  validatePairs(result, 1);
  const remote = result.calls.split('\n').filter((line) => line.startsWith('rclone:'));
  assert.equal(remote.length, 3);
  assert(remote.every((line) => line.includes('copyto --immutable ')));
  assert(result.calls.indexOf('docker:start fixture-api') < result.calls.indexOf('rclone:'));
  assert.match(remote[0], /copyto .*\.sql\.gz/);
  assert.match(remote[1], /copyto .*\.tar\.gz/);
  assert.match(remote[2], /copyto .*\.sha256/);
  for (const name of result.previousNames) assert(!result.names.includes(name));
  assert(result.names.includes('autre_projet.sha256'));
  assert(result.names.includes(`${project}_note.txt`));
});

for (const retention of ['0', '-1', '14;false', '3651'])
  test(`rétention invalide ${retention} : arrêt avant lecture de la base`, async () => {
    const result = await scenario({ retention });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.calls, /pg_dump|exec -T api/);
    for (const name of result.previousNames) assert(result.names.includes(name));
  });
