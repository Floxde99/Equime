import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import pg from 'pg';

const appendOnly = new Set(['financial_events', 'stripe_checkout_recoveries', 'admin_audit_logs']);
const identifier = (value) => `"${value.replaceAll('"', '""')}"`;
const require = createRequire(import.meta.url);

function connection(value) {
  let url;
  try {
    url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash)
      throw new Error();
    return {
      host: url.hostname,
      port: url.port || '5432',
      database: decodeURIComponent(url.pathname.slice(1)),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
  } catch {
    throw new Error('URL PostgreSQL de déploiement invalide');
  }
}

export function databaseConnections(ownerUrl, runtimeUrl) {
  const owner = connection(ownerUrl);
  const runtime = connection(runtimeUrl);
  if (
    !owner.host ||
    !owner.database ||
    !owner.user ||
    !runtime.user ||
    !owner.password ||
    !runtime.password
  )
    throw new Error('Connexions PostgreSQL incomplètes');
  if (
    owner.host !== runtime.host ||
    owner.port !== runtime.port ||
    owner.database !== runtime.database
  )
    throw new Error('La migration et l’API doivent viser la même base');
  if (owner.user === runtime.user || owner.password === runtime.password)
    throw new Error('Les comptes et mots de passe PostgreSQL doivent être distincts');
  return { owner, runtime };
}

async function assertRuntimeRole(db, role) {
  const {
    rows: [status],
  } = await db.query(
    `
    SELECT r.rolcanlogin, r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
      OR r.rolreplication OR r.rolbypassrls AS elevated,
      EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid) AS member,
      EXISTS (SELECT 1 FROM pg_shdepend WHERE refclassid = 'pg_authid'::regclass
        AND refobjid = r.oid AND deptype = 'o'
        AND dbid IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))) AS owns
    FROM pg_roles r WHERE r.rolname = $1 AND r.rolname <> current_user`,
    [role]
  );
  if (!status?.rolcanlogin || status.elevated || status.member || status.owns)
    throw new Error(
      'Le rôle API doit exister, pouvoir se connecter et rester sans privilèges d’administration ni appartenance à un autre rôle'
    );
}

export async function configureRuntimeGrants(db, role) {
  const target = identifier(role);
  await db.query('BEGIN');
  try {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('equime-runtime-grants', 0))");
    await assertRuntimeRole(db, role);
    const { rows } = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    const tables = rows.map(({ tablename }) => tablename);
    if (
      !tables.includes('_prisma_migrations') ||
      ![...appendOnly].every((name) => tables.includes(name))
    )
      throw new Error('Schéma Equi Me incomplet après migration');

    await db.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await db.query(`REVOKE ALL ON SCHEMA public FROM ${target}`);
    await db.query(`GRANT USAGE ON SCHEMA public TO ${target}`);
    await db.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${target}`);
    await db.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${target}`);
    const ordinary = tables.filter(
      (name) => !appendOnly.has(name) && name !== '_prisma_migrations'
    );
    await db.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${ordinary.map((name) => `public.${identifier(name)}`).join(', ')} TO ${target}`
    );
    await db.query(
      `GRANT SELECT, INSERT ON ${[...appendOnly].map((name) => `public.${identifier(name)}`).join(', ')} TO ${target}`
    );
    await db.query(`GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${target}`);

    const {
      rows: [unsafe],
    } = await db.query(
      `SELECT
      has_database_privilege($1, current_database(), 'CREATE') OR
      has_schema_privilege($1, 'public', 'CREATE') OR
      has_any_column_privilege($1, 'public._prisma_migrations', 'SELECT,INSERT,UPDATE,REFERENCES') OR
      has_table_privilege($1, 'public._prisma_migrations', 'DELETE,TRUNCATE,TRIGGER,MAINTAIN') OR
      EXISTS (SELECT 1 FROM unnest($2::text[]) AS journal(name)
        WHERE has_any_column_privilege($1, format('public.%I', name), 'UPDATE,REFERENCES')
          OR has_table_privilege($1, format('public.%I', name), 'DELETE,TRUNCATE,TRIGGER,MAINTAIN')) OR
      has_sequence_privilege($1, 'public.financial_events_sequence_seq', 'UPDATE') AS effective`,
      [role, [...appendOnly]]
    );
    if (unsafe.effective)
      throw new Error('Le rôle API conserve des droits incompatibles avec les journaux');
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function deploy() {
  const { owner, runtime } = databaseConnections(
    process.env.DATABASE_URL,
    process.env.DATABASE_APP_URL
  );
  const admin = new pg.Client({ ...owner, connectionTimeoutMillis: 5000 });
  const app = new pg.Client({ ...runtime, connectionTimeoutMillis: 5000 });
  try {
    await admin.connect();
    await assertRuntimeRole(admin, runtime.user);
    await app.connect();
    const {
      rows: [identity],
    } = await app.query('SELECT current_user AS role, current_database() AS db');
    if (identity.role !== runtime.user || identity.db !== runtime.database)
      throw new Error('Connexion du rôle API incohérente');
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
      { stdio: 'inherit' }
    );
    await configureRuntimeGrants(admin, runtime.user);
    process.stdout.write('Migrations appliquées et permissions du rôle API vérifiées.\n');
  } finally {
    await Promise.all([app.end(), admin.end()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await deploy();
  } catch (error) {
    // Les erreurs du pilote peuvent contenir des fragments de connexion ou de SQL.
    console.error(
      error?.code
        ? 'Échec PostgreSQL lors de la préparation du rôle API.'
        : error?.status
          ? 'Échec des migrations Prisma.'
          : error.message
    );
    process.exitCode = 1;
  }
}
