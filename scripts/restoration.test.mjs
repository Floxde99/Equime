import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
if (!existsSync(shell)) throw new Error('Bash requis pour vérifier les scripts de restauration');
const source = fileURLToPath(new URL('./restore-check.sh', import.meta.url));
const posix = (path) => path.replaceAll('\\', '/');

// Archive de fixture, y compris les types et chemins que le script doit refuser.
function tarFixture({ name = './licence.txt', type = '0' } = {}) {
  const header = Buffer.alloc(512);
  const content = Buffer.from('fichier de demonstration\n');
  header.write(name, 0, 100);
  header.write('0000600\0', 100, 8);
  header.write('0000000\0', 108, 8);
  header.write('0000000\0', 116, 8);
  header.write((type === '0' ? content.length : 0).toString(8).padStart(11, '0') + '\0', 124, 12);
  header.write('00000000000\0', 136, 12);
  header.fill(32, 148, 156);
  header.write(type, 156, 1);
  if (type !== '0') header.write('../hors-fixture', 157, 100);
  header.write('ustar\0', 257, 6);
  header.write('00', 263, 2);
  const checksum = header.reduce((total, byte) => total + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return gzipSync(
    Buffer.concat([
      header,
      ...(type === '0' ? [content, Buffer.alloc(512 - content.length)] : []),
      Buffer.alloc(1024),
    ])
  );
}

async function scenario({
  countFailure = '',
  restoreFailure = '',
  createFailure = '',
  dropFailure = '',
  missingManifest = false,
  damagedHash = false,
  damagedGzip = false,
  missingUploads = false,
  binaryMarker = false,
  duplicateHash = false,
  invalidTar = false,
  autoDiscovery = false,
  zeroMigrations = '',
  unfinishedMigrations = '',
  journalMigration = false,
  disabledJournal = false,
  archiveName = 'equime-fixture_db_2026-10-16_1200.sql.gz',
  tar = {},
} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'equime-restore-test-'));
  try {
    await mkdir(join(directory, 'backups'));
    await writeFile(join(directory, 'env'), 'POSTGRES_USER=equime_test\nPOSTGRES_DB=equime_test\n');
    const db = damagedGzip ? Buffer.from('gzip invalide') : gzipSync('SELECT 1;\n');
    const uploads = invalidTar ? gzipSync('ceci nest pas une archive tar') : tarFixture(tar);
    const uploadsName = 'equime-fixture_uploads_2026-10-16_1200.tar.gz';
    await writeFile(join(directory, 'backups', archiveName), db);
    if (!missingUploads) await writeFile(join(directory, 'backups', uploadsName), uploads);
    if (!missingManifest)
      await writeFile(
        join(directory, 'backups', 'equime-fixture_2026-10-16_1200.sha256'),
        [
          `${damagedHash ? '0'.repeat(64) : createHash('sha256').update(db).digest('hex')} ${binaryMarker ? '*' : ' '}${archiveName}`,
          `${createHash('sha256').update(uploads).digest('hex')} ${binaryMarker ? '*' : ' '}${uploadsName}`,
          ...(duplicateHash
            ? [`${createHash('sha256').update(db).digest('hex')}  ${archiveName}`]
            : []),
          '',
        ].join('\n')
      );
    await writeFile(join(directory, 'calls'), '');
    if (autoDiscovery) {
      const partial = join(directory, 'backups', 'equime-fixture_db_2026-10-16_1300.sql.gz');
      await writeFile(partial, gzipSync('SELECT 99;\n'));
      const future = new Date(Date.now() + 60000);
      await utimes(partial, future, future);
    }
    await writeFile(
      join(directory, 'driver.sh'),
      `#!/usr/bin/env bash
set -euo pipefail
docker() {
  printf '%s\\n' "$*" >> "$CALLS"
  if [[ "$*" == *' config'* ]]; then printf 'name: equime-fixture\\n'; return; fi
  if [[ "$*" != *' exec -T postgres psql '* ]]; then return 99; fi
  if [[ "$*" == *'CREATE DATABASE'* ]]; then [ -z "$MOCK_CREATE_FAILURE" ]; return; fi
  if [[ "$*" == *'DROP DATABASE'* ]]; then [ -z "$MOCK_DROP_FAILURE" ]; return; fi
  if [[ "$*" == *"SELECT 'users'"* ]]; then
    if [[ "$*" == *'-d equime_test '* ]]; then
      [ "$MOCK_COUNT_FAILURE" != live ] || return 14
    else
      [ "$MOCK_COUNT_FAILURE" != restored ] || return 15
    fi
    printf 'users|1\\nriders|1\\nhorses|1\\ncourses|1\\ninvoices|1\\nmigrations|%s\\nunfinished_migrations|%s\\njournal_migration|%s\\n' "$MOCK_ZERO_MIGRATIONS" "$MOCK_UNFINISHED_MIGRATIONS" "$MOCK_JOURNAL_MIGRATION"
    return
  fi
  if [[ "$*" == *'FROM public.financial_events'* ]]; then
    if [[ "$*" == *'-d restore_check_'* && "$MOCK_DISABLED_JOURNAL" == 1 ]]; then
      printf '1|D\\n'
    else
      printf '1|O\\n'
    fi
    return
  fi
  cat > "$MOCK_RESTORED_SQL"
  [ -z "$MOCK_RESTORE_FAILURE" ]
}
export -f docker
bash "$MOCK_SCRIPT" compose.fixture "$MOCK_ENV" "$MOCK_ARCHIVE"
`
    );
    const result = spawnSync(shell, [posix(join(directory, 'driver.sh'))], {
      encoding: 'utf8',
      timeout: 15000,
      env: {
        ...process.env,
        CALLS: posix(join(directory, 'calls')),
        MOCK_SCRIPT: posix(source),
        MOCK_ENV: posix(join(directory, 'env')),
        MOCK_ARCHIVE: autoDiscovery ? '' : posix(join(directory, 'backups', archiveName)),
        BACKUP_DIRECTORY: posix(join(directory, 'backups')),
        MOCK_RESTORED_SQL: posix(join(directory, 'restored.sql')),
        MOCK_COUNT_FAILURE: countFailure,
        MOCK_RESTORE_FAILURE: restoreFailure,
        MOCK_CREATE_FAILURE: createFailure,
        MOCK_DROP_FAILURE: dropFailure,
        MOCK_ZERO_MIGRATIONS: zeroMigrations || '32',
        MOCK_UNFINISHED_MIGRATIONS: unfinishedMigrations || '0',
        MOCK_JOURNAL_MIGRATION: journalMigration ? '1' : '0',
        MOCK_DISABLED_JOURNAL: disabledJournal ? '1' : '0',
      },
    });
    assert.equal(result.error, undefined);
    assert.ok(result.status >= 0 && result.status <= 255, `Bash indisponible : ${result.stderr}`);
    return {
      ...result,
      calls: await readFile(join(directory, 'calls'), 'utf8'),
      restoredSql: existsSync(join(directory, 'restored.sql'))
        ? await readFile(join(directory, 'restored.sql'), 'utf8')
        : '',
    };
  } finally {
    const target = resolve(directory);
    assert(target.startsWith(`${resolve(tmpdir())}${sep}`));
    assert(basename(target).startsWith('equime-restore-test-'));
    await rm(target, { recursive: true, force: true });
  }
}

test('les contrôles de base et fichiers réussis suppriment la base de vérification', async () => {
  const result = await scenario();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Restauration vérifiée/);
  assert.match(result.calls, /DROP DATABASE.*restore_check_/);
  assert.doesNotMatch(result.calls, /DROP DATABASE.*"equime_test"/);
  assert.doesNotMatch(result.calls, /FROM public\.financial_events/);
});

test('une sauvegarde après migration du journal exige sa protection active', async () => {
  const valid = await scenario({ journalMigration: true });
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.calls, /FROM public\.financial_events/);
  const disabled = await scenario({ journalMigration: true, disabledJournal: true });
  assert.notEqual(disabled.status, 0);
  assert.match(disabled.stderr, /protection SQL inactive/);
  assert.doesNotMatch(disabled.stdout, /Restauration vérifiée/);
  assert.match(disabled.calls, /DROP DATABASE.*restore_check_/);
});

test('le marqueur binaire standard des empreintes est accepté', async () => {
  const result = await scenario({ binaryMarker: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Restauration vérifiée/);
});

test('la recherche automatique ignore un dump plus récent sans manifeste de publication', async () => {
  const result = await scenario({ autoDiscovery: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.restoredSql, 'SELECT 1;\n');
});

for (const failure of ['restored', 'live'])
  test(`une requête de comptage échouée (${failure}) ne produit jamais de succès`, async () => {
    const result = await scenario({ countFailure: failure });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /Restauration (valide|vérifiée)/);
    assert.match(result.calls, /DROP DATABASE.*restore_check_/);
  });

for (const [title, options] of [
  ['manifeste absent', { missingManifest: true }],
  ['empreinte modifiée', { damagedHash: true }],
  ['empreinte dupliquée', { duplicateHash: true }],
  ['gzip invalide malgré une empreinte correspondante', { damagedGzip: true }],
  ['gzip de fichiers sans entrée exploitable', { invalidTar: true }],
  ['archive de fichiers absente', { missingUploads: true }],
  ['chemin sortant du répertoire de restauration', { tar: { name: '../escape.txt' } }],
  ['lien symbolique dans les fichiers', { tar: { type: '2' } }],
  ['lien physique dans les fichiers', { tar: { type: '1' } }],
  ['archive ne correspondant pas au projet', { archiveName: 'autre_db_2026-10-16_1200.sql.gz' }],
])
  test(`${title} : refus avant création de base`, async () => {
    const result = await scenario(options);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.calls, /CREATE DATABASE|DROP DATABASE/);
    assert.doesNotMatch(result.stdout, /Restauration (valide|vérifiée)/);
  });

test('un échec de rejeu SQL nettoie sa base sans annoncer de succès', async () => {
  const result = await scenario({ restoreFailure: '1' });
  assert.notEqual(result.status, 0);
  assert.match(result.calls, /DROP DATABASE.*restore_check_/);
  assert.doesNotMatch(result.stdout, /Restauration (valide|vérifiée)/);
});

test('une création refusée ne supprime aucune base préexistante', async () => {
  const result = await scenario({ createFailure: '1' });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.calls, /DROP DATABASE/);
});

test('une suppression refusée est un échec de vérification', async () => {
  const result = await scenario({ dropFailure: '1' });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /Restauration (valide|vérifiée)/);
});

for (const options of [{ zeroMigrations: '0' }, { unfinishedMigrations: '1' }])
  test(`une migration absente ou inachevée est refusée : ${JSON.stringify(options)}`, async () => {
    const result = await scenario(options);
    assert.notEqual(result.status, 0);
    assert.match(result.calls, /DROP DATABASE.*restore_check_/);
    assert.doesNotMatch(result.stdout, /Restauration (valide|vérifiée)/);
  });
