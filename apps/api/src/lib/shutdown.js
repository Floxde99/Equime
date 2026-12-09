/** Arrêt unique : retrait de readiness, drain HTTP/tâches, puis fermeture des ressources. */
export function createShutdown({
  server,
  drain,
  stopJobs,
  closePrisma,
  closeRedis,
  forceRedis,
  exit,
  logger,
  timeoutMs = 10000,
}) {
  let work;
  let finished = false;
  return function shutdown(signal) {
    if (work) return work;
    drain();
    logger.info(`${signal} reçu, arrêt en cours…`);
    const deadline = setTimeout(() => {
      if (finished) return;
      finished = true;
      logger.error('Délai maximal d’arrêt dépassé');
      try {
        server.closeAllConnections?.();
      } catch {
        logger.error('Échec de fermeture HTTP forcée');
      }
      try {
        forceRedis();
      } catch {
        logger.error('Échec de fermeture Redis forcée');
      }
      exit(1);
    }, timeoutMs);
    deadline.unref?.();
    const httpClosed = new Promise((resolve, reject) => {
      try {
        server.close((error) => (error ? reject(error) : resolve()));
      } catch (error) {
        reject(error);
      }
    });
    const jobsStopped = Promise.resolve().then(stopJobs);
    work = (async () => {
      const drained = await Promise.allSettled([httpClosed, jobsStopped]);
      if (finished) return;
      const closed = await Promise.allSettled([
        Promise.resolve().then(closePrisma),
        Promise.resolve().then(closeRedis),
      ]);
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      if (closed[1].status === 'rejected') {
        try {
          forceRedis();
        } catch {
          logger.error('Échec de fermeture Redis forcée');
        }
      }
      const failed = [...drained, ...closed].some((result) => result.status === 'rejected');
      if (failed) logger.error('Arrêt terminé avec un échec de fermeture');
      else logger.info('Arrêt terminé');
      exit(failed ? 1 : 0);
    })();
    return work;
  };
}
