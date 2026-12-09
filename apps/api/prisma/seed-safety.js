/**
 * Les seeds effacent les données : exigent une intention explicite et une base locale dédiée.
 * Aucun détail de connexion n'est inclus dans les erreurs.
 */
export function assertDemoSeedEnvironment(environment = process.env) {
  if (
    !['development', 'test'].includes(environment.NODE_ENV) ||
    environment.SEED_CONFIRM_RESET !== 'RESET_EQUI_ME_DEMO'
  ) {
    throw new Error('Seed refusé : environnement local et confirmation de réinitialisation requis');
  }
  let target;
  try {
    target = new URL(environment.DATABASE_URL);
  } catch {
    throw new Error('Seed refusé : base locale de démonstration requise');
  }
  const isolatedTest =
    environment.NODE_ENV === 'test' &&
    target.hostname === '127.0.0.1' &&
    target.port === '55432' &&
    target.pathname === '/equime_test';
  const localDemo =
    ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) &&
    target.port === '5432' &&
    target.pathname === '/equime_demo';
  if (
    !['postgresql:', 'postgres:'].includes(target.protocol) ||
    target.search ||
    target.hash ||
    !(isolatedTest || localDemo)
  ) {
    throw new Error('Seed refusé : utiliser equime_demo locale ou la base de test isolée');
  }
}
