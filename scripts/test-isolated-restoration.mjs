import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';

import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../apps/api/generated/prisma/client.js';
import { hashPassword } from '../apps/api/src/lib/passwords.js';

import { exerciseBackupDrain, exerciseRecoveredApi } from './isolated-backup-drain.mjs';

// Aucune URL libre, aucun serveur distant et aucune donnée ordinaire ne sont acceptés.
const root = fileURLToPath(new URL('..', import.meta.url));
const pgContainer = 'equime-cda-tests-postgres-1';
const pgUser = 'equime_test';
const baseDb = 'equime_test';
const runId = randomUUID().replaceAll('-', '');
const sourceDb = `restore_source_${runId}`;
const filesContainer = `equime-restore-files-${runId}`;
const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
assert(existsSync(shell), 'Bash requis');
const posix = (path) => path.replaceAll('\\', '/');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const startedAt = new Date();
const workflowRevision = process.env.GITHUB_ACTIONS === 'true' ? process.env.GITHUB_SHA : null;
if (workflowRevision !== null)
  assert.match(workflowRevision ?? '', /^[0-9a-f]{40}$/, 'Révision GitHub Actions invalide');
const withRecoveredApi = process.argv.includes('--api-recovery');
const replacePhoto = withRecoveredApi || process.argv.includes('--api-photo-drain');
const withCryptCopy = withRecoveredApi || process.argv.includes('--offsite-crypt');
const withApiDrain = replacePhoto || withCryptCopy || process.argv.includes('--api-drain');
const rcloneImage = 'rclone/rclone:1.76.0';
const execFileAsync = promisify(execFile);

function docker(args, { input, allowFailure = false } = {}) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  if (!allowFailure) assert.equal(result.status, 0, result.stderr);
  return result;
}
function sql(database, statement) {
  assert(
    database === baseDb ||
      database === 'postgres' ||
      database === sourceDb ||
      (withRecoveredApi && database === `restore_runtime_${runId}`)
  );
  return docker(
    [
      'exec',
      '-i',
      pgContainer,
      'psql',
      '-X',
      '-U',
      pgUser,
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-Atq',
    ],
    { input: statement }
  ).stdout.trim();
}

const [container] = JSON.parse(docker(['inspect', pgContainer]).stdout);
assert.equal(container.Config.Labels['com.docker.compose.project'], 'equime-cda-tests');
assert.equal(container.Config.Labels['com.docker.compose.service'], 'postgres');
assert.equal(container.State.Running, true);
assert(Object.hasOwn(container.HostConfig.Tmpfs ?? {}, '/var/lib/postgresql/data'));
assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'], [
  { HostIp: '127.0.0.1', HostPort: '55432' },
]);
assert(!container.Mounts.some((mount) => mount.Type === 'volume' || mount.Type === 'bind'));

const baseCountsSql = `SELECT json_build_object(
  'users',(SELECT count(*) FROM users), 'families',(SELECT count(*) FROM families),
  'riders',(SELECT count(*) FROM riders), 'horses',(SELECT count(*) FROM horses),
  'courses',(SELECT count(*) FROM courses), 'events',(SELECT count(*) FROM events),
  'invoices',(SELECT count(*) FROM invoices), 'spaces',(SELECT count(*) FROM spaces),
  'items',(SELECT count(*) FROM invoice_items), 'installments',(SELECT count(*) FROM invoice_installments),
  'refunds',(SELECT count(*) FROM invoice_refunds), 'tasks',(SELECT count(*) FROM horse_reassignment_tasks),
  'attempts',(SELECT count(*) FROM stripe_checkout_attempts), 'recoveries',(SELECT count(*) FROM stripe_checkout_recoveries),
  'journal',(SELECT count(*) FROM financial_events), 'billingEmails',(SELECT count(*) FROM billing_emails)
)::text;`;
const beforeCounts = JSON.parse(sql(baseDb, baseCountsSql));
assert(
  Object.values(beforeCounts).every((value) => value === 0),
  'Base de recette occupée'
);
const priorDatabases = sql(
  'postgres',
  "SELECT datname FROM pg_database WHERE datname LIKE 'restore_check_%' ORDER BY datname;"
);
const migrationCount = Number(
  sql(
    baseDb,
    'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;'
  )
);
const directories = (await import('node:fs/promises')).readdir;
const migrationNames = (
  await directories(join(root, 'apps/api/prisma/migrations'), { withFileTypes: true })
).filter((entry) => entry.isDirectory()).length;
assert.equal(
  migrationCount,
  migrationNames,
  'Préparer les migrations avec le harnais API avant cet exercice'
);

const directory = await mkdtemp(join(tmpdir(), 'equime-restoration-real-'));
let sourceCreated = false;
let filesStarted = false;
let prisma;
let report;
let failure;
const cleanupErrors = [];
try {
  const rcloneMount = `type=bind,source=${posix(directory)},target=/fixture`;
  const rcloneUser = process.getuid ? `${process.getuid()}:${process.getgid()}` : '0:0';
  const rclone = (args, options) =>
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
        '--user',
        rcloneUser,
        '--mount',
        rcloneMount,
        rcloneImage,
        '--config',
        '/fixture/rclone.conf',
        ...args,
      ],
      options
    );
  let rcloneVersion;
  if (withCryptCopy) {
    rcloneVersion = rclone(['version']).stdout.split(/\r?\n/)[0];
    assert.equal(rcloneVersion, 'rclone v1.76.0');
    const obscure = () => rclone(['obscure', '-'], { input: randomUUID() + '\n' }).stdout.trim();
    await writeFile(
      join(directory, 'rclone.conf'),
      `[fixture-crypt]\ntype = crypt\nremote = /fixture/remote\npassword = ${obscure()}\npassword2 = ${obscure()}\nfilename_encryption = standard\ndirectory_name_encryption = true\n`,
      { mode: 0o600 }
    );
  }
  await mkdir(join(directory, 'uploads', 'licenses'), { recursive: true });
  await mkdir(join(directory, 'uploads', 'horses'), { recursive: true });
  const fixtureFiles = {
    './licenses/licence.txt': Buffer.from(
      'Licence synthetique de recette — aucun document personnel.\n'
    ),
    './horses/photo.webp': Buffer.from([0, 1, 2, 10, 128, 254, 255]),
  };
  for (const [name, bytes] of Object.entries(fixtureFiles))
    await writeFile(join(directory, 'uploads', name), bytes);
  await writeFile(join(directory, 'env'), `POSTGRES_USER=${pgUser}\nPOSTGRES_DB=${sourceDb}\n`);
  await mkdir(join(directory, 'backup-ready'));
  sql('postgres', `CREATE DATABASE "${sourceDb}" TEMPLATE template0;`);
  sourceCreated = true;
  // Copier le schéma et les seules métadonnées de migration, jamais les lignes
  // d'autres modules qui pourraient subsister dans la base de recette.
  for (const options of [['--schema-only'], ['--data-only', '--table=public._prisma_migrations']]) {
    const dump = docker([
      'exec',
      pgContainer,
      'pg_dump',
      '-U',
      pgUser,
      '-d',
      baseDb,
      '--no-owner',
      ...options,
    ]).stdout;
    sql(sourceDb, dump);
  }
  prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: `postgresql://equime_test:local_test_only@127.0.0.1:55432/${sourceDb}`,
    }),
  });
  const credentials = {
    email: `restoration-${runId}@example.invalid`,
    password: `Aa9!${randomUUID()}`,
  };
  const user = await prisma.user.create({
    data: {
      email: credentials.email,
      passwordHash: withApiDrain
        ? await hashPassword(credentials.password)
        : 'fixture-not-for-authentication',
      firstName: 'Fixture',
      lastName: 'Restauration',
      role: 'admin',
    },
  });
  const family = await prisma.family.create({ data: { userId: user.id } });
  const rider = await prisma.rider.create({
    data: {
      familyId: family.id,
      firstName: 'Cavalier',
      lastName: 'Synthetique',
      birthdate: new Date('2012-01-01T00:00:00Z'),
    },
  });
  const horse = await prisma.horse.create({ data: { name: 'Cheval de restauration' } });
  const space = await prisma.space.create({ data: { name: `Manege-${runId}`, type: 'indoor' } });
  const course = await prisma.course.create({
    data: {
      title: 'Cours synthetique',
      instructorId: user.id,
      spaceId: space.id,
      capacity: 4,
      startAt: new Date('2028-10-16T10:00:00Z'),
      endAt: new Date('2028-10-16T11:00:00Z'),
    },
  });
  await prisma.courseEnrollment.create({
    data: { courseId: course.id, riderId: rider.id, horseId: horse.id },
  });
  const issuedAt = new Date('2028-10-01T10:00:00Z');
  const bill = await prisma.invoice.create({
    data: {
      familyId: family.id,
      number: `RESTORE-${runId}`,
      totalCents: 12345,
      status: 'sent',
      issuedAt,
      items: {
        create: { label: 'Ligne synthetique', quantity: 1, unitCents: 12345, totalCents: 12345 },
      },
    },
  });
  await prisma.financialEvent.create({
    data: {
      invoiceId: bill.id,
      kind: 'issued',
      source: 'staff',
      actorId: user.id,
      before: { invoice: { status: 'draft', totalCents: bill.totalCents } },
      after: {
        invoice: { status: 'sent', issuedAt: issuedAt.toISOString(), totalCents: bill.totalCents },
      },
    },
  });
  await prisma.billingEmail.create({
    data: {
      userId: user.id,
      invoiceId: bill.id,
      type: 'invoice_created',
      body: 'Avis synthétique de facture',
      attempts: 1,
      nextAttemptAt: new Date('2028-10-01T10:02:00Z'),
    },
  });
  await prisma.$disconnect();
  prisma = undefined;

  const tables = [
    'users',
    'families',
    'riders',
    'horses',
    'spaces',
    'courses',
    'course_enrollments',
    'invoices',
    'invoice_items',
    'financial_events',
    'billing_emails',
    '_prisma_migrations',
  ];
  const dataSql = tables
    .map((table) => {
      const key = table === 'financial_events' ? 'sequence' : 'id';
      return `'${table}',(SELECT jsonb_agg(to_jsonb(t) ORDER BY ${key}) FROM "${table}" t)`;
    })
    .join(',');
  const verifySql = `SELECT jsonb_build_object(${dataSql},
    'journalSequence',(SELECT jsonb_build_array(last_value,is_called) FROM financial_events_sequence_seq),
    'constraints',(SELECT jsonb_agg(jsonb_build_array(c.conrelid::regclass::text,c.conname,pg_get_constraintdef(c.oid)) ORDER BY c.conrelid::regclass::text,c.conname)
      FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public'),
    'indexes',(SELECT jsonb_agg(jsonb_build_array(tablename,indexname,indexdef) ORDER BY tablename,indexname) FROM pg_indexes WHERE schemaname='public'),
    'triggers',(SELECT jsonb_agg(jsonb_build_array(t.tgrelid::regclass::text,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)) ORDER BY t.tgrelid::regclass::text,t.tgname)
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal),
    'functions',(SELECT jsonb_agg(pg_get_functiondef(p.oid) ORDER BY p.proname,pg_get_function_identity_arguments(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
  )::text;`;
  sql(sourceDb, 'GRANT SELECT ON public.financial_events TO pg_read_all_data;');
  assert.equal(
    sql(
      sourceDb,
      `SELECT relacl::text LIKE '%pg_read_all_data=%' FROM pg_class WHERE oid = 'public.financial_events'::regclass;`
    ),
    't'
  );
  const expectedData = JSON.parse(sql(sourceDb, verifySql));
  docker([
    'run',
    '--detach',
    '--pull',
    'never',
    '--name',
    filesContainer,
    '--label',
    `equime.restoration-test=${runId}`,
    '--network',
    'none',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    '999:999',
    '--mount',
    `type=bind,source=${join(directory, 'uploads')},target=/app/uploads,readonly`,
    '--health-cmd',
    'test -d /app/uploads',
    '--stop-signal',
    'SIGTERM',
    '--health-interval',
    '1s',
    '--health-timeout',
    '1s',
    '--health-retries',
    '2',
    container.Config.Image,
    'sh',
    '-c',
    'trap "exit 0" TERM; while :; do sleep 1 & wait $!; done',
  ]);
  filesStarted = true;
  await writeFile(
    join(directory, 'driver.sh'),
    `#!/usr/bin/env bash
set -euo pipefail
# Adaptateur de transport de recette : vrais pg_dump/psql/tar, cibles fixes.
docker() {
  if [ "$1" != compose ]; then
    case "$1" in inspect|start|run) command docker "$@"; return ;; *) return 99 ;; esac
  fi
  shift
  [ "$1" = -f ] && shift 2
  [ "$1" = --env-file ] && shift 2
  local action="$1"
  shift
  case "$action" in
    config) printf 'name: equime-cda-tests\\n' ;;
    ps) printf '%s\\n' "$FIXTURE_FILES_CONTAINER" ;;
    stop)
      if [ "$FIXTURE_ACTION" = backup-drain ]; then
        touch "$FIXTURE_STOP_READY"
        for ((i=0;i<500;i++)); do [ ! -f "$FIXTURE_STOP_RELEASE" ] || break; sleep 0.04; done
        [ -f "$FIXTURE_STOP_RELEASE" ] || return 96
      fi
      command docker stop --time 15 "$FIXTURE_FILES_CONTAINER" ;;
    exec)
      [ "$1" = -T ] && shift
      local service="$1"
      shift
      case "$service" in
        postgres)
          if [ "$FIXTURE_ACTION" = backup-concurrent ] && [ "$1" = pg_dump ]; then
            [ "$(command docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' "$FIXTURE_FILES_CONTAINER")" = 'exited 0 false' ] || return 97
            touch "$FIXTURE_READY/$BASHPID"
            for ((i=0;i<500;i++)); do [ ! -f "$FIXTURE_RELEASE" ] || break; sleep 0.02; done
            [ -f "$FIXTURE_RELEASE" ] || return 90
          fi
          if [[ "$FIXTURE_OBSERVE" = 1 && "$*" == *"SELECT 'users'"* && "$*" == *'-d restore_check_'* ]]; then
            local database='' previous='' arg
            for arg in "$@"; do [ "$previous" != -d ] || database="$arg"; previous="$arg"; done
            command docker exec -i "$FIXTURE_PG_CONTAINER" psql -X -U equime_test -d "$database" -v ON_ERROR_STOP=1 -Atq -c "$FIXTURE_VERIFY_SQL" > "$FIXTURE_OBSERVED"
          fi
          command docker exec -i "$FIXTURE_PG_CONTAINER" "$@" ;;
        api) command docker exec -i "$FIXTURE_FILES_CONTAINER" "$@" ;;
        *) return 99 ;;
      esac ;;
    *) return 99 ;;
  esac
}
tar() {
  command tar "$@" || return $?
  if [ "$FIXTURE_OBSERVE" = 1 ] && [ "$1" = --extract ]; then
    local destination='' previous='' arg
    for arg in "$@"; do [ "$previous" != --directory ] || destination="$arg"; previous="$arg"; done
    [[ "$destination" == */equime-restore-check.*/uploads ]] || return 98
    (cd "$destination" && find . -type f -exec sha256sum {} +) > "$FIXTURE_OBSERVED_FILES"
  fi
}
rclone() {
  if [[ "$FIXTURE_ACTION" != backup-drain || "$FIXTURE_RCLONE_REMOTE" != fixture-crypt: ||
        "$#" != 4 || "$1" != copyto || "$2" != --immutable ]]; then
    echo 'Commande rclone inattendue dans la recette.' >&2; return 99
  fi
  local name
  name="$(basename -- "$3")"
  if [[ "$name" != equime-cda-tests_* || ! "$3" -ef "$FIXTURE_BACKUPS/$name" ]]; then
    echo 'Fichier source rclone hors de la recette.' >&2; return 99
  fi
  if [ "$4" != "fixture-crypt:/equime-cda-tests/$name" ]; then
    printf 'Destination rclone inattendue : %s\\n' "$4" >&2; return 99
  fi
  if [ "$(command docker inspect --format '{{.State.Health.Status}}' "$FIXTURE_FILES_CONTAINER")" != healthy ]; then
    echo 'Copie rclone avant rétablissement de l’API.' >&2; return 99
  fi
  command docker run --rm --pull never --network none --read-only --user "$FIXTURE_RCLONE_USER" --mount "$FIXTURE_RCLONE_MOUNT" "$FIXTURE_RCLONE_IMAGE" --config /fixture/rclone.conf copyto --immutable "/fixture/drain-backups/$name" "$4" || return $?
  printf '%s\\n' "$name" >> "$FIXTURE_RCLONE_COPIES"
}
export -f docker tar rclone
if [ "$FIXTURE_ACTION" = backup-concurrent ]; then
  date() { if [ "$1" = +%F_%H%M%S ]; then printf '2026-10-16_120000\\n'; else command date "$@"; fi; }
  export -f date
  bash "$FIXTURE_ROOT/scripts/backup-instance.sh" compose.fixture "$FIXTURE_ENV" "$FIXTURE_BACKUPS" & first=$!
  for ((i=0;i<500;i++)); do
    count="$(find "$FIXTURE_READY" -type f | wc -l)"
    [ "$count" -lt 1 ] || break
    kill -0 "$first" 2>/dev/null || break
    sleep 0.02
  done
  if [ "$count" -lt 1 ]; then
    wait "$first"
    echo 'Le premier producteur n’a pas atteint le dump attendu.' >&2
    exit 1
  fi
  set +e
  bash "$FIXTURE_ROOT/scripts/backup-instance.sh" compose.fixture "$FIXTURE_ENV" "$FIXTURE_BACKUPS"
  b=$?
  set -e
  find "$FIXTURE_BACKUPS" -maxdepth 1 -type f -print > "$FIXTURE_EARLY"
  touch "$FIXTURE_RELEASE"
  set +e
  wait "$first"; a=$?
  set -e
  [ "$count" -ge 1 ] && [ "$a" = 0 ] && [ "$b" != 0 ]
  [ "$(command docker inspect --format '{{.State.Running}} {{.State.Health.Status}}' "$FIXTURE_FILES_CONTAINER")" = 'true healthy' ]
  # La seconde capture réussie commence après la reprise ; même horloge,
  # deux paires distinctes, sans deux propriétaires de la maintenance.
  bash "$FIXTURE_ROOT/scripts/backup-instance.sh" compose.fixture "$FIXTURE_ENV" "$FIXTURE_BACKUPS"
elif [[ "$FIXTURE_ACTION" == backup || "$FIXTURE_ACTION" == backup-drain ]]; then
  bash "$FIXTURE_ROOT/scripts/backup-instance.sh" compose.fixture "$FIXTURE_ENV" "$FIXTURE_BACKUPS"
else
  bash "$FIXTURE_ROOT/scripts/restore-check.sh" compose.fixture "$FIXTURE_ENV" "$FIXTURE_ARCHIVE"
fi
`
  );
  const driver = [posix(join(directory, 'driver.sh'))];
  const driverOptions = (
    action,
    archive,
    observe,
    target = filesContainer,
    destination = 'backups'
  ) => ({
    encoding: 'utf8',
    timeout: 60000,
    env: {
      ...process.env,
      MSYS_NO_PATHCONV: '1',
      BACKUP_RCLONE_REMOTE: withCryptCopy && action === 'backup-drain' ? 'fixture-crypt:' : '',
      BACKUP_RETENTION_DAYS: '14',
      BACKUP_LOCK_DIRECTORY: posix(join(directory, 'locks')),
      FIXTURE_ROOT: posix(root),
      FIXTURE_ACTION: action,
      FIXTURE_OBSERVE: observe ? '1' : '',
      FIXTURE_ENV: posix(join(directory, 'env')),
      FIXTURE_BACKUPS: posix(join(directory, destination)),
      FIXTURE_READY: posix(join(directory, 'backup-ready')),
      FIXTURE_RELEASE: posix(join(directory, 'backup-release')),
      FIXTURE_EARLY: posix(join(directory, 'early-publication')),
      FIXTURE_ARCHIVE: posix(archive),
      FIXTURE_FILES_CONTAINER: target,
      FIXTURE_STOP_READY: posix(join(directory, 'api-stop-ready')),
      FIXTURE_STOP_RELEASE: posix(join(directory, 'api-stop-release')),
      FIXTURE_PG_CONTAINER: pgContainer,
      FIXTURE_VERIFY_SQL: verifySql,
      FIXTURE_OBSERVED: posix(join(directory, 'observed.json')),
      FIXTURE_OBSERVED_FILES: posix(join(directory, 'observed-files')),
      FIXTURE_RCLONE_REMOTE: withCryptCopy ? 'fixture-crypt:' : '',
      FIXTURE_RCLONE_MOUNT: rcloneMount,
      FIXTURE_RCLONE_USER: rcloneUser,
      FIXTURE_RCLONE_IMAGE: rcloneImage,
      FIXTURE_RCLONE_COPIES: posix(join(directory, 'rclone-copies')),
    },
  });
  const run = (action, archive = '', observe = false) => {
    const result = spawnSync(shell, driver, driverOptions(action, archive, observe));
    if (result.error)
      throw new Error(
        `Échec de transport ${action}: ${result.error.message}\n${result.stdout?.slice(-5000) ?? ''}\n${result.stderr?.slice(-5000) ?? ''}`,
        { cause: result.error }
      );
    assert(result.status >= 0 && result.status <= 255, `Bash indisponible : ${result.stderr}`);
    return result;
  };
  const backup = run('backup-concurrent');
  assert.equal(backup.status, 0, backup.stderr);
  assert.equal(await readFile(join(directory, 'early-publication'), 'utf8'), '');
  const backupNames = await directories(join(directory, 'backups'));
  const dbNames = backupNames.filter((name) => name.endsWith('.sql.gz')).sort();
  assert.equal(dbNames.length, 2);
  assert.equal(backupNames.filter((name) => name.endsWith('.sha256')).length, 2);
  assert.equal(backupNames.filter((name) => name.endsWith('.tar.gz')).length, 2);
  assert.equal(backupNames.length, 6, 'Staging ou fichier inattendu après les deux publications');
  const fixtureHashes = Object.fromEntries(
    Object.entries(fixtureFiles).map(([name, bytes]) => [name, sha256(bytes)])
  );
  async function verifyRestoredFiles(expectedHashes = fixtureHashes) {
    const fileHashes = await readFile(join(directory, 'observed-files'), 'utf8');
    const observedHashes = Object.fromEntries(
      fileHashes
        .trim()
        .split(/\r?\n/)
        .map((line) => {
          const match = line.match(/^([a-f0-9]{64}) [ *](.+)$/);
          assert(match, 'Sortie sha256sum de fichier inattendue');
          return [match[2], match[1]];
        })
    );
    assert.deepEqual(observedHashes, expectedHashes);
  }
  for (const dbName of dbNames) {
    const dbArchive = await readFile(join(directory, 'backups', dbName));
    assert.doesNotMatch(gunzipSync(dbArchive).toString('utf8'), /pg_read_all_data/);
    const restored = run('restore', join(directory, 'backups', dbName), true);
    assert.equal(restored.status, 0, restored.stderr);
    assert.match(restored.stdout, /Restauration vérifiée/);
    assert.deepEqual(
      JSON.parse(await readFile(join(directory, 'observed.json'), 'utf8')),
      expectedData
    );
    await verifyRestoredFiles();
  }
  const archive = join(directory, 'backups', dbNames[0]);
  const stamp = dbNames[0].slice('equime-cda-tests_db_'.length, -'.sql.gz'.length);
  const manifestName = `equime-cda-tests_${stamp}.sha256`;
  const manifest = join(directory, 'backups', manifestName);
  const originalDb = await readFile(archive);
  const originalManifest = await readFile(manifest, 'utf8');
  assert.equal(
    sql(
      'postgres',
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_check_%' ORDER BY datname;"
    ),
    priorDatabases
  );

  // SQL syntaxiquement valide, empreinte recalculée, mais schéma Equime absent.
  const emptyDb = gzipSync('SELECT 1;\n');
  await writeFile(archive, emptyDb);
  await writeFile(manifest, originalManifest.replace(sha256(originalDb), sha256(emptyDb)));
  const invalidSchema = run('restore', archive);
  assert.notEqual(invalidSchema.status, 0);
  assert.doesNotMatch(invalidSchema.stdout, /Restauration vérifiée/);
  assert.equal(
    sql(
      'postgres',
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_check_%' ORDER BY datname;"
    ),
    priorDatabases
  );

  const disabledJournal = gzipSync(
    Buffer.concat([
      gunzipSync(originalDb),
      Buffer.from(
        '\nALTER TABLE public.financial_events DISABLE TRIGGER financial_events_append_only;\n'
      ),
    ])
  );
  await writeFile(archive, disabledJournal);
  await writeFile(manifest, originalManifest.replace(sha256(originalDb), sha256(disabledJournal)));
  const unprotectedJournal = run('restore', archive);
  assert.notEqual(unprotectedJournal.status, 0);
  assert.match(unprotectedJournal.stderr, /protection SQL inactive/);
  assert.doesNotMatch(unprotectedJournal.stdout, /Restauration vérifiée/);
  assert.equal(
    sql(
      'postgres',
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_check_%' ORDER BY datname;"
    ),
    priorDatabases
  );

  await writeFile(archive, Buffer.from('archive alteree'));
  await writeFile(manifest, originalManifest);
  const corrupted = run('restore', archive);
  assert.notEqual(corrupted.status, 0);
  assert.match(corrupted.stderr, /Empreinte incorrecte/);
  assert.equal(
    sql(
      'postgres',
      "SELECT datname FROM pg_database WHERE datname LIKE 'restore_check_%' ORDER BY datname;"
    ),
    priorDatabases
  );
  assert.deepEqual(JSON.parse(sql(sourceDb, verifySql)), expectedData, 'La source a été modifiée');
  assert.deepEqual(JSON.parse(sql(baseDb, baseCountsSql)), beforeCounts);
  let apiDrain;
  if (withApiDrain) {
    const stopRelease = join(directory, 'api-stop-release');
    const drainBackups = join(directory, 'drain-backups');
    apiDrain = await exerciseBackupDrain({
      docker,
      runId,
      sourceDb,
      credentials,
      horseId: horse.id,
      uploads: join(directory, 'uploads'),
      replacePhoto,
      stopReady: () => existsSync(join(directory, 'api-stop-ready')),
      stopRelease,
      startBackup: async (name) => {
        try {
          const result = await execFileAsync(
            shell,
            driver,
            driverOptions('backup-drain', '', false, name, 'drain-backups')
          );
          return { ...result, status: 0 };
        } catch (error) {
          return { status: error.code, stderr: error.stderr || error.message };
        }
      },
    });
    const names = await directories(drainBackups);
    assert.equal(names.length, 3, 'La sauvegarde du drain doit publier une seule paire complète');
    const db = names.find((name) => name.endsWith('.sql.gz'));
    assert(db);
    let restoreDirectory = drainBackups;
    if (withCryptCopy) {
      const orderedNames = ['.sql.gz', '.tar.gz', '.sha256'].map((suffix) =>
        names.find((name) => name.endsWith(suffix))
      );
      assert(orderedNames.every(Boolean));
      const copied = (await readFile(join(directory, 'rclone-copies'), 'utf8'))
        .trim()
        .split(/\r?\n/);
      assert.deepEqual(copied, orderedNames);

      const raw = join(directory, 'remote');
      const encryptedDirectories = await directories(raw);
      assert.equal(encryptedDirectories.length, 1);
      assert.notEqual(encryptedDirectories[0], 'equime-cda-tests');
      const encryptedDirectory = join(raw, encryptedDirectories[0]);
      const encryptedNames = await directories(encryptedDirectory);
      assert.equal(encryptedNames.length, 3);
      for (const name of encryptedNames) {
        assert(!names.includes(name));
        const ciphertext = await readFile(join(encryptedDirectory, name));
        assert(ciphertext.subarray(0, 8).equals(Buffer.from('RCLONE\0\0')));
      }

      restoreDirectory = join(directory, 'downloaded');
      await mkdir(restoreDirectory);
      const remote = 'fixture-crypt:/equime-cda-tests';
      const manifests = rclone([
        'lsf',
        '--files-only',
        '--max-depth',
        '1',
        remote,
        '--include',
        '*.sha256',
      ]);
      assert.equal(manifests.stdout.trim(), orderedNames[2]);
      for (const name of [orderedNames[2], ...orderedNames.slice(0, 2)]) {
        rclone(['copyto', '--immutable', `${remote}/${name}`, `/fixture/downloaded/${name}`]);
      }
      assert.deepEqual((await directories(restoreDirectory)).sort(), [...names].sort());
      for (const name of names) {
        const original = await readFile(join(drainBackups, name));
        const downloaded = await readFile(join(restoreDirectory, name));
        assert.deepEqual(downloaded, original);
      }
      apiDrain.cryptCopy = {
        rcloneVersion,
        rcloneImageId: JSON.parse(docker(['image', 'inspect', rcloneImage]).stdout)[0].Id,
        backend: 'local-filesystem',
        networkDisabled: true,
        copiedAfterApiRecovery: true,
        manifestCopiedLast: true,
        encryptedFileAndDirectoryNames: true,
        encryptedPayloadHeadersVerified: encryptedNames.length,
        allDownloadedFilesIdentical: true,
      };
    }
    const restored = run('restore', join(restoreDirectory, db), true);
    assert.equal(restored.status, 0, restored.stderr);
    assert.match(restored.stdout, /Restauration vérifiée/);
    const restoredState = JSON.parse(await readFile(join(directory, 'observed.json'), 'utf8'));
    assert.deepEqual(restoredState, JSON.parse(sql(sourceDb, verifySql)));
    const restoredHorse = restoredState.horses.find(({ id }) => id === horse.id);
    if (replacePhoto) {
      const { photoPath, sha256: photoSha256 } = apiDrain.photoReplacement;
      assert.equal(restoredHorse.photoUrl, photoPath);
      // Comparer tous les fichiers extraits exclut aussi l'ancienne photo.
      await verifyRestoredFiles({
        './licenses/licence.txt': fixtureHashes['./licenses/licence.txt'],
        [`./${photoPath}`]: photoSha256,
      });
      apiDrain.photoReplacement.previousPhotoAbsentFromRestoredFiles = true;
    } else {
      assert.equal(restoredHorse.name, 'Cheval modifié pendant le drain');
      await verifyRestoredFiles();
    }
    apiDrain.mutationRestoredFromBackup = true;
    apiDrain.filesRestoredFromBackup = true;
    if (apiDrain.cryptCopy) apiDrain.cryptCopy.restoredFromDownloadedPair = true;
    if (withRecoveredApi) {
      const uploads = names.find((name) => name.endsWith('.tar.gz'));
      apiDrain.recoveredApi = await exerciseRecoveredApi({
        docker,
        sql,
        runId,
        imageId: apiDrain.imageId,
        credentials,
        horseId: horse.id,
        photo: apiDrain.photoReplacement,
        dump: gunzipSync(await readFile(join(restoreDirectory, db))).toString('utf8'),
        uploads: await readFile(join(restoreDirectory, uploads)),
      });
    }
  }
  const completedAt = new Date();
  report = {
    ...(workflowRevision ? { workflowRevision } : {}),
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    durationSeconds: (completedAt - startedAt) / 1000,
    migrationCount,
    syntheticDataTablesCompared: tables.length,
    syntheticFilesCompared: Object.keys(fixtureFiles).length,
    schemaConstraintsIndexesTriggersFunctionsCompared: true,
    financialJournalAndSequenceCompared: true,
    pendingBillingEmailsCompared: true,
    sourceRoleGrantsOmittedFromArchives: true,
    disabledFinancialJournalTriggerRefused: true,
    fullBackupRestore: 'passed',
    concurrentMaintenanceRefused: true,
    stoppedFileServiceVerifiedBeforeDump: true,
    fileServiceHealthyAfterCapture: true,
    sequentialSuccessfulCaptures: 2,
    restoredPublishedPairs: 2,
    backupClockFrozen: '2026-10-16_120000',
    noPublicationBeforeDumps: true,
    sqlWithoutSchemaRefused: true,
    corruptedArchiveRefused: true,
    sourceUnchanged: true,
    ...(apiDrain && { apiDrain }),
    baseFixtureCounts: beforeCounts,
    limitations: [
      'Transport Compose adapté vers deux conteneurs de recette fixes',
      'Arrêt/reprise réels du conteneur de fichiers synthétiques ; pas du serveur API de production',
      'Pas de stockage distant',
      ...(apiDrain
        ? ['Cycle API séparé sur une troisième paire, sans écrivains externes']
        : ['Pas de requête métier en vol pendant le drain']),
    ],
    scripts: Object.fromEntries(
      await Promise.all(
        [
          'backup-instance.sh',
          'backup-files.sh',
          'backup-maintenance.sh',
          'restore-check.sh',
          'test-isolated-restoration.mjs',
          ...(apiDrain ? ['isolated-backup-drain.mjs'] : []),
          ...(withRecoveredApi ? ['isolated-runtime-db.mjs'] : []),
        ].map(async (name) => [name, sha256(await readFile(join(root, 'scripts', name)))])
      )
    ),
  };
} catch (error) {
  failure = error;
} finally {
  for (const cleanup of [
    async () => {
      if (prisma) await prisma.$disconnect();
    },
    async () => {
      if (sourceCreated) {
        assert(/^restore_source_[a-f0-9]{32}$/.test(sourceDb));
        sql('postgres', `DROP DATABASE "${sourceDb}";`);
      }
    },
    async () => {
      if (filesStarted) {
        const [files] = JSON.parse(docker(['inspect', filesContainer]).stdout);
        assert.equal(files.Config.Labels['equime.restoration-test'], runId);
        docker(['rm', '--force', filesContainer]);
      }
    },
    async () => {
      const target = resolve(directory);
      assert(target.startsWith(`${resolve(tmpdir())}${sep}`));
      assert(basename(target).startsWith('equime-restoration-real-'));
      await rm(target, { recursive: true, force: true });
    },
  ]) {
    try {
      await cleanup();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
}
if (failure || cleanupErrors.length)
  throw new AggregateError(
    [...(failure ? [failure] : []), ...cleanupErrors],
    'Exercice ou nettoyage de restauration incomplet'
  );
assert.deepEqual(JSON.parse(sql(baseDb, baseCountsSql)), beforeCounts);
assert.equal(
  sql(
    'postgres',
    "SELECT datname FROM pg_database WHERE datname LIKE 'restore_check_%' ORDER BY datname;"
  ),
  priorDatabases
);
assert.equal(
  sql('postgres', `SELECT count(*) FROM pg_database WHERE datname = '${sourceDb}';`),
  '0'
);
assert.equal(
  docker([
    'container',
    'ls',
    '-aq',
    '--filter',
    `label=equime.restoration-test=${runId}`,
  ]).stdout.trim(),
  ''
);
report.cleanupComplete = true;
report.completedAt = new Date().toISOString();
report.durationSeconds = (new Date(report.completedAt) - startedAt) / 1000;
await mkdir(join(root, 'test-results/restoration'), { recursive: true });
await writeFile(
  join(root, 'test-results/restoration/latest.json'),
  JSON.stringify(report, null, 2) + '\n'
);
console.log(
  `Deux sauvegardes après arrêt/reprise du conteneur de fichiers restaurées : ${migrationCount} migrations, ${report.syntheticDataTablesCompared} tables de données et 2 fichiers comparés par paire ; journal et séquence comparés ; maintenance concurrente refusée ; schéma comparé ; archives invalides refusées ; source inchangée ; nettoyage complet.`
);
if (report.apiDrain)
  console.log(
    'Troisième paire : mutation HTTP achevée après SIGTERM et retrouvée après restauration, même API redémarrée et prête.'
  );
