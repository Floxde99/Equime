/** Une sonde engagée avant l'arrêt ne peut pas rétablir la readiness. */
export function createReadinessCheck({ postgresProbe, redisProbe, isDraining }) {
  return async function checkReadiness() {
    if (isDraining()) return { postgres: null, redis: null, draining: true };
    const [postgres, redis] = await Promise.all([postgresProbe(), redisProbe()]);
    return { postgres, redis, draining: isDraining() };
  };
}
