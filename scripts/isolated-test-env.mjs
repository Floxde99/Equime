import process from 'node:process';
import { fileURLToPath } from 'node:url';

/** Variables imposées pour éviter toute utilisation accidentelle d'une base ou intégration réelle. */
export function isolatedTestEnv() {
  const database = 'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test';
  const redis = 'redis://127.0.0.1:56379/1';
  return {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: database,
    DATABASE_URL_TEST: database,
    REDIS_URL: redis,
    REDIS_URL_TEST: redis,
    JWT_ACCESS_SECRET: 'isolated_equime_test_secret_not_for_production_2026',
    LOG_LEVEL: 'error',
    SENDGRID_API_KEY: '',
    STRIPE_SECRET_KEY: '',
    STRIPE_WEBHOOK_SECRET: '',
    STRIPE_CONNECTED_ACCOUNT_ID: '',
    STRIPE_APPLICATION_FEE_BPS: '0',
    UPLOAD_DIR: fileURLToPath(new URL('../apps/api/uploads/cda-tests', import.meta.url)),
  };
}
