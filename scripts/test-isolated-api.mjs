import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { isolatedTestEnv } from './isolated-test-env.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const compose = ['compose', '-f', 'docker-compose.test.yml', '-p', 'equime-cda-tests'];
const env = isolatedTestEnv();

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} a échoué (${result.status})`);
}

if (!process.env.npm_execpath) throw new Error('Utiliser npm run test:isolated:api');

// Ne démarre que les deux dépendances jetables. Aucun serveur métier ni seed.
run('docker', [...compose, 'up', '-d', '--wait']);
run(process.execPath, [process.env.npm_execpath, 'run', 'prisma:generate', '-w', 'apps/api']);
run(process.execPath, [
  process.env.npm_execpath,
  'run',
  'test',
  '-w',
  'apps/api',
  '--',
  ...process.argv.slice(2),
]);
