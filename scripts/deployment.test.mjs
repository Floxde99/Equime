import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
if (!existsSync(shell)) throw new Error('Bash requis pour vérifier les scripts de déploiement');
const sources = fileURLToPath(new URL('.', import.meta.url));
const expected = 'a'.repeat(40);
const previous = 'b'.repeat(40);
const posix = (path) => path.replaceAll('\\', '/');

async function cleanupFixture(directory) {
  const target = resolve(directory);
  if (
    !target.startsWith(`${resolve(tmpdir())}${sep}`) ||
    !basename(target).startsWith('equime-deploy-test-')
  )
    throw new Error('Dossier de nettoyage de test invalide');
  await rm(target, { recursive: true, force: true });
}

async function scenario({
  script = 'prepare-deployment.sh',
  sha = expected,
  head = previous,
  dirty = '',
  busy = '',
  failFetch = '',
  failDockerCommand = '',
  readyDown = '',
  webFailures = 0,
  environment = 'preprod',
} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'equime-deploy-test-'));
  try {
    await mkdir(join(directory, 'scripts'));
    for (const name of ['prepare-deployment.sh', 'deploy-vps.sh', 'provision-preprod-db.sh'])
      await writeFile(join(directory, 'scripts', name), await readFile(join(sources, name)));
    await writeFile(join(directory, '.env.preprod'), 'DATABASE_APP_URL=fixture\n');
    await writeFile(join(directory, '.env.prod'), '');
    await writeFile(join(directory, 'head'), head);
    await writeFile(join(directory, 'calls'), '');
    await writeFile(
      join(directory, 'driver.sh'),
      `#!/usr/bin/env bash
set -euo pipefail
git() {
  printf 'git:%s\\n' "$*" >> "$CALLS"
  case "$1" in
    rev-parse) if [ "$2" = '--git-path' ]; then printf '%s\\n' "$LOCK_FILE"; else cat "$HEAD_FILE"; fi ;;
    status) printf '%s' "$MOCK_DIRTY" ;;
    fetch) [ -z "$MOCK_FAIL_FETCH" ] ;;
    checkout) printf '%s' "$3" > "$HEAD_FILE" ;;
    log) printf 'fixture commit' ;;
    *) echo 'Commande git non simulée' >&2; return 99 ;;
  esac
}
flock() { printf 'flock:%s\\n' "$*" >> "$CALLS"; [ -z "$MOCK_BUSY" ]; }
docker() {
  printf 'docker:%s\\n' "$*" >> "$CALLS"
  [ -z "$MOCK_FAIL_DOCKER_COMMAND" ] || [[ "$*" != *" $MOCK_FAIL_DOCKER_COMMAND "* ]]
}
curl() {
  printf 'curl:%s\\n' "$*" >> "$CALLS"
  if [[ "$*" == *'/health/ready'* ]]; then
    [ -z "$MOCK_READY_DOWN" ]
  else
    local attempts
    attempts=$(grep -c '^curl:.*:8080/' "$CALLS")
    [ "$attempts" -gt "$MOCK_WEB_FAILURES" ]
  fi
}
sleep() { printf 'sleep:%s\\n' "$*" >> "$CALLS"; }
export -f git flock docker curl sleep
cd "$MOCK_WORKSPACE"
bash "$MOCK_SCRIPT" "$MOCK_ENVIRONMENT" "$MOCK_SHA" "$MOCK_WORKSPACE"
`
    );
    const result = spawnSync(shell, [posix(join(directory, 'driver.sh'))], {
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        CALLS: posix(join(directory, 'calls')),
        HEAD_FILE: posix(join(directory, 'head')),
        LOCK_FILE: posix(join(directory, 'lock')),
        MOCK_WORKSPACE: posix(directory),
        MOCK_SCRIPT: posix(join(directory, 'scripts', script)),
        MOCK_ENVIRONMENT: environment,
        MOCK_SHA: sha,
        MOCK_DIRTY: dirty,
        MOCK_BUSY: busy,
        MOCK_FAIL_FETCH: failFetch,
        MOCK_FAIL_DOCKER_COMMAND: failDockerCommand,
        MOCK_READY_DOWN: readyDown,
        MOCK_WEB_FAILURES: String(webFailures),
      },
    });
    assert.equal(result.error, undefined);
    assert.ok(
      result.status >= 0 && result.status <= 255,
      `Bash n'a pas démarré normalement : ${result.stderr}`
    );
    return {
      ...result,
      calls: await readFile(join(directory, 'calls'), 'utf8'),
      head: await readFile(join(directory, 'head'), 'utf8'),
    };
  } finally {
    // Suppression limitée au dossier de fixture créé dans le répertoire temporaire.
    await cleanupFixture(directory);
  }
}

test('le SHA demandé est récupéré et construit même si la branche pourrait avancer', async () => {
  const result = await scenario();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.head, expected);
  assert.match(result.calls, new RegExp(`git:fetch --no-tags origin ${expected}`));
  assert.match(result.calls, new RegExp(`git:checkout --detach ${expected}`));
  assert.ok(result.calls.indexOf('flock:') < result.calls.indexOf('git:fetch'));
  assert.ok(result.calls.indexOf('git:checkout') < result.calls.indexOf('docker:compose'));
  assert.doesNotMatch(result.calls, /git:pull|git:reset/);
});
for (const sha of [
  '',
  'main',
  'abc123',
  'a'.repeat(39),
  'a'.repeat(41),
  'a'.repeat(40) + '; echo unsafe',
])
  test(`refuse un SHA non complet : ${JSON.stringify(sha)}`, async () => {
    const result = await scenario({ sha });
    assert.notEqual(result.status, 0);
    assert.equal(result.head, previous);
    assert.equal(result.calls, '');
  });
test('refuse un environnement inconnu avant les outils externes', async () => {
  const result = await scenario({ environment: 'invalid' });
  assert.notEqual(result.status, 0);
  assert.equal(result.calls, '');
});
test('un checkout modifié ne subit ni fetch ni checkout ni build', async () => {
  const result = await scenario({ dirty: ' M apps/api/src/app.js' });
  assert.notEqual(result.status, 0);
  assert.equal(result.head, previous);
  assert.doesNotMatch(result.calls, /git:fetch|git:checkout|docker:/);
});
test('un verrou occupé bloque toute préparation', async () => {
  const result = await scenario({ busy: '1' });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.calls, /git:fetch|git:checkout|docker:/);
});
test('un fetch refusé conserve la révision antérieure et ne construit rien', async () => {
  const result = await scenario({ failFetch: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(result.head, previous);
  assert.doesNotMatch(result.calls, /git:checkout|docker:/);
});
test('la garde finale refuse une révision différente avant toute sauvegarde production', async () => {
  const result = await scenario({ script: 'deploy-vps.sh', environment: 'prod' });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.calls, /docker:|curl:/);
});
test('la garde finale refuse les modifications après checkout', async () => {
  const result = await scenario({
    script: 'deploy-vps.sh',
    head: expected,
    dirty: '?? fichier-local',
  });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.calls, /docker:|curl:/);
});
for (const command of ['config', 'ps']) {
  test(`un échec Compose sur ${command} bloque le déploiement en production`, async () => {
    const result = await scenario({
      script: 'deploy-vps.sh',
      head: expected,
      environment: 'prod',
      failDockerCommand: command,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.calls, new RegExp(`docker:compose .* ${command} `));
    assert.doesNotMatch(result.calls, / build | up |curl:|backup-instance/);
    assert.doesNotMatch(result.stdout, /Première installation/);
  });
}

test('une API vivante mais non prête empêche la validation du déploiement', async () => {
  const result = await scenario({ readyDown: '1' });
  assert.notEqual(result.status, 0);
  assert.match(result.calls, /curl:.*\/health\/ready/);
  assert.doesNotMatch(result.calls, /docker:image prune/);
  assert.doesNotMatch(result.stdout, /Déploiement preprod terminé/);
});
test('le déploiement attend un front qui démarre après l’API', async () => {
  const result = await scenario({ webFailures: 1 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.calls.match(/^curl:.*:8080\//gm)?.length, 2);
  assert.match(result.stdout, /API et front en ligne après 2 tentative/);
});

test('un front durablement indisponible bloque le déploiement', async () => {
  const result = await scenario({ webFailures: 45 });
  assert.notEqual(result.status, 0);
  assert.equal(result.calls.match(/^curl:.*:8080\//gm)?.length, 45);
  assert.match(result.calls, /docker:.*logs --tail=30 web/);
  assert.doesNotMatch(result.calls, /docker:image prune/);
});
test('les scripts Bash passent le contrôle de syntaxe', () => {
  for (const script of [
    'prepare-deployment.sh',
    'deploy-vps.sh',
    'provision-preprod-db.sh',
    'backup-instance.sh',
    'restore-check.sh',
    'backup-files.sh',
    'backup-maintenance.sh',
  ]) {
    const result = spawnSync(shell, ['-n', posix(join(sources, script))], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
});
