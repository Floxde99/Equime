import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { isolatedTestEnv } from './isolated-test-env.mjs';
import { createIsolatedRuntimeRole, verifyIsolatedRuntimeRole } from './isolated-runtime-db.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const seeded = process.argv.includes('--seeded');
const prepareOnly = process.argv.includes('--prepare-only');
const manual = process.argv.includes('--manual');
const acceptance = process.argv.includes('--acceptance');
const performanceLab = process.argv.includes('--performance');
const productionWeb = process.argv.includes('--production-web');
const restrictedDb = process.argv.includes('--restricted-db');
const testArgs = process.argv
  .slice(2)
  .filter(
    (arg) =>
      ![
        '--seeded',
        '--prepare-only',
        '--production-web',
        '--restricted-db',
        '--manual',
        '--acceptance',
        '--performance',
      ].includes(arg)
  );
if (prepareOnly && !seeded) throw new Error('La préparation seule exige --seeded');
if (manual && (!seeded || prepareOnly || testArgs.length))
  throw new Error('La recette manuelle exige un jeu de démonstration et aucun argument Playwright');
if (acceptance && (!seeded || prepareOnly || manual))
  throw new Error('La répétition automatisée exige un jeu de démonstration dédié');
if (performanceLab && (!seeded || !productionWeb || manual || acceptance || prepareOnly))
  throw new Error('La mesure exige le site compilé et le jeu de démonstration');
// Le système attribue les ports : Hyper-V/Windows peut réserver les anciennes
// valeurs fixes. Les vrais serveurs restent en strictPort, sans réutilisation
// silencieuse d'un autre service si la réservation est prise entre-temps.
async function availableLoopbackPort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = probe.address();
  await new Promise((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve()))
  );
  return port;
}
const apiPort = await availableLoopbackPort();
let webPort;
do {
  webPort = await availableLoopbackPort();
} while (webPort === apiPort);
const env = {
  ...isolatedTestEnv(),
  PORT: String(apiPort),
  APP_URL: `http://127.0.0.1:${webPort}`,
  CORS_ORIGIN: `http://127.0.0.1:${webPort}`,
  PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${webPort}`,
  VITE_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
  SEED_CONFIRM_RESET: 'RESET_EQUI_ME_DEMO',
  EQUIME_ACCEPTANCE_REHEARSAL: acceptance ? '1' : '',
};
if (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe'))
  env.PLAYWRIGHT_CHANNEL = 'chrome';
const children = [];
let migrated = false;
let runtimeRole;

function run(command, args, cwd = root, commandEnv = env) {
  const result = spawnSync(command, args, { cwd, env: commandEnv, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Échec de préparation des tests E2E isolés');
}

function start(relativeFile, args = [], cwd = root, commandEnv = env) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL(relativeFile, new URL('../', import.meta.url))), ...args],
    {
      cwd,
      env: commandEnv,
      // Le lanceur garde l’entrée du terminal pour fermer la recette manuelle.
      stdio: ['ignore', 'inherit', 'inherit'],
    }
  );
  children.push(child);
  return child;
}

async function assertPortFree(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });
  } catch {
    return;
  }
  throw new Error(`Un service utilise déjà ${url} ; arrêt avant toute écriture de test`);
}

async function waitFor(url, child) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null)
      throw new Error(`Le service local s'est arrêté (${child.exitCode})`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      /* Le service démarre. */
    }
    await delay(500);
  }
  throw new Error(`Le service local ne répond pas : ${url}`);
}

function stop() {
  for (const child of children) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else child.kill('SIGTERM');
  }
}

const interrupted = new AbortController();
function interrupt() {
  process.exitCode = 130;
  interrupted.abort();
  stop();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, interrupt);

async function waitForManualSession(api, web) {
  const input = createInterface({ input: process.stdin });
  const closed = new Promise((resolve) => input.once('close', resolve));
  const finished = () => input.close();
  input.once('line', finished);
  interrupted.signal.addEventListener('abort', finished, { once: true });
  const services = [api, web];
  function serviceStopped() {
    if (!interrupted.signal.aborted) process.exitCode = 1;
    finished();
  }
  for (const service of services) service.once('exit', serviceStopped);
  try {
    console.log(`Recette manuelle prête : ${env.APP_URL}. Appuyez sur Entrée pour fermer.`);
    if (interrupted.signal.aborted) return;
    await closed;
  } finally {
    input.close();
    interrupted.signal.removeEventListener('abort', finished);
    for (const service of services) service.removeListener('exit', serviceStopped);
  }
}

try {
  console.log(`Recette isolée : API ${env.VITE_PROXY_TARGET}, interface ${env.APP_URL}`);
  await assertPortFree(env.APP_URL);
  await assertPortFree(`${env.VITE_PROXY_TARGET}/health`);
  if (!process.env.npm_execpath) throw new Error('Utiliser npm run test:isolated:e2e');
  run('docker', [
    'compose',
    '-f',
    'docker-compose.test.yml',
    '-p',
    'equime-cda-tests',
    'up',
    '-d',
    '--wait',
  ]);
  run(process.execPath, [process.env.npm_execpath, 'run', 'prisma:generate', '-w', 'apps/api']);
  if (restrictedDb) {
    runtimeRole = await createIsolatedRuntimeRole();
    const apiRoot = fileURLToPath(new URL('../apps/api', import.meta.url));
    run(process.execPath, ['scripts/deploy-database.js'], apiRoot, {
      ...env,
      DATABASE_APP_URL: runtimeRole.url,
    });
    await verifyIsolatedRuntimeRole(runtimeRole.url);
  } else {
    run(process.execPath, [process.env.npm_execpath, 'run', 'migrate:deploy', '-w', 'apps/api']);
  }
  migrated = true;
  if (seeded) {
    run(process.execPath, ['apps/api/prisma/seed.js']);
    if (manual || acceptance) run(process.execPath, ['scripts/seed-manual-acceptance.mjs']);
  } else {
    // Un arrêt forcé du lanceur peut empêcher le nettoyage de la passe précédente.
    run(process.execPath, ['scripts/cleanup-isolated-seed.mjs']);
  }
  if (!prepareOnly) {
    const webRoot = fileURLToPath(new URL('../apps/web', import.meta.url));
    const webEnv = productionWeb ? { ...env, NODE_ENV: 'production' } : env;
    if (productionWeb) {
      run(
        process.execPath,
        [
          fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)),
          'build',
          '--mode',
          'production',
        ],
        webRoot,
        webEnv
      );
    }
    const api = start(
      'scripts/serve-isolated-api.mjs',
      [],
      root,
      runtimeRole ? { ...env, DATABASE_URL: runtimeRole.url } : env
    );
    const web = start(
      'node_modules/vite/bin/vite.js',
      [
        ...(productionWeb ? ['preview'] : []),
        '--host',
        '127.0.0.1',
        '--port',
        String(webPort),
        '--strictPort',
      ],
      webRoot,
      webEnv
    );
    await waitFor(`${env.VITE_PROXY_TARGET}/health`, api);
    await waitFor(env.APP_URL, web);
    if (productionWeb) {
      const html = await (await fetch(env.APP_URL)).text();
      if (!html.includes('/assets/') || html.includes('/@vite/client'))
        throw new Error('Le frontend compilé attendu ne semble pas servi');
      console.log('Recette sur frontend compilé, API et données de test isolées');
    }
    if (manual) {
      await waitForManualSession(api, web);
    } else if (!interrupted.signal.aborted) {
      const runner = start('node_modules/@playwright/test/cli.js', [
        'test',
        '--config',
        performanceLab
          ? 'playwright.performance.config.js'
          : seeded
            ? 'playwright.seeded.isolated.config.js'
            : 'playwright.isolated.config.js',
        ...testArgs,
      ]);
      const code = await new Promise((resolve, reject) => {
        runner.once('error', reject);
        runner.once('close', (result) => resolve(result ?? 1));
      });
      if (!interrupted.signal.aborted) process.exitCode = code;
    }
  }
} finally {
  stop();
  try {
    if (migrated && !prepareOnly) run(process.execPath, ['scripts/cleanup-isolated-seed.mjs']);
  } finally {
    try {
      await runtimeRole?.cleanup();
    } finally {
      for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, interrupt);
    }
  }
}
