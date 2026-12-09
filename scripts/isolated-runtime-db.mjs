import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import pg from 'pg';

import { isolatedTestEnv } from './isolated-test-env.mjs';

export async function createIsolatedRuntimeRole(database = 'equime_test') {
  assert(database === 'equime_test' || /^restore_runtime_[a-f0-9]{32}$/.test(database));
  const [container] = JSON.parse(
    execFileSync('docker', ['inspect', 'equime-cda-tests-postgres-1'], { encoding: 'utf8' })
  );
  assert.equal(container.Config.Labels['com.docker.compose.project'], 'equime-cda-tests');
  assert.equal(container.Config.Labels['com.docker.compose.service'], 'postgres');
  assert(Object.hasOwn(container.HostConfig.Tmpfs ?? {}, '/var/lib/postgresql/data'));
  assert(!container.Mounts.some(({ Type }) => Type === 'volume' || Type === 'bind'));
  assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'], [
    { HostIp: '127.0.0.1', HostPort: '55432' },
  ]);
  const role = `equime_test_runtime_${randomBytes(8).toString('hex')}`;
  const password = randomBytes(24).toString('hex');
  const ownerUrl = new URL(isolatedTestEnv().DATABASE_URL);
  ownerUrl.pathname = `/${database}`;
  const url = `postgresql://${role}:${password}@127.0.0.1:55432/${database}`;
  const db = new pg.Client({
    connectionString: ownerUrl.href,
    connectionTimeoutMillis: 5000,
  });
  await db.connect();
  try {
    const {
      rows: [identity],
    } = await db.query('SELECT current_database() AS name, current_user AS role');
    assert.deepEqual(identity, { name: database, role: 'equime_test' });
    await db.query(
      `CREATE ROLE "${role}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`
    );
  } finally {
    await db.end();
  }
  return {
    url,
    async cleanup() {
      const cleanup = new pg.Client({
        connectionString: ownerUrl.href,
        connectionTimeoutMillis: 5000,
      });
      await cleanup.connect();
      try {
        await cleanup.query('BEGIN');
        await cleanup.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "${role}"`);
        await cleanup.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM "${role}"`);
        await cleanup.query(`REVOKE ALL ON SCHEMA public FROM "${role}"`);
        await cleanup.query(`DROP ROLE "${role}"`);
        await cleanup.query('COMMIT');
      } finally {
        await cleanup.end();
      }
    },
  };
}

export async function verifyIsolatedRuntimeRole(url) {
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await db.connect();
  try {
    await db.query('SELECT "sequence" FROM public.financial_events LIMIT 1');
    for (const sql of [
      'UPDATE public.financial_events SET "actorId" = NULL WHERE false',
      'DELETE FROM public.financial_events WHERE false',
      'TRUNCATE TABLE public.financial_events',
      'ALTER TABLE public.financial_events DISABLE TRIGGER financial_events_append_only',
      "SELECT setval('public.financial_events_sequence_seq', 1)",
      'SELECT * FROM public._prisma_migrations LIMIT 1',
      'CREATE TABLE public.runtime_forbidden (id integer)',
    ]) {
      await db.query('BEGIN');
      try {
        await assert.rejects(db.query(sql), { code: '42501' });
      } finally {
        await db.query('ROLLBACK');
      }
    }
    console.log('Rôle API local : sept opérations SQL privilégiées refusées.');
  } finally {
    await db.end();
  }
}
