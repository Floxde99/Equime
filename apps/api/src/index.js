// @ts-check
import 'dotenv/config';

import { createApp } from './app.js';
import { env, isTest } from './config/env.js';
import { flushErrorMonitoring } from './lib/errorMonitoring.js';
import { logger } from './lib/logger.js';
import { startPollingWorker } from './lib/pollingWorker.js';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';
import { runtimeState } from './lib/runtimeState.js';
import { createShutdown } from './lib/shutdown.js';
import { purgeLegacyMedicalFiles } from './lib/uploads.js';
import {
  processPendingBillingEmails,
  purgeExpiredBillingEmails,
} from './services/billingNotifications.js';
import {
  processPendingHorseReassignments,
  purgeCompletedHorseReassignments,
} from './services/horseReassignment.js';
import { purgeExpiredRefreshTokens } from './services/tokenService.js';

const app = createApp();

const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const backgroundJobs = new Set();
let purgeTimer;
let reassignmentWorker;
let billingEmailWorker;

function trackJob(job) {
  const pending = job.finally(() => backgroundJobs.delete(pending));
  backgroundJobs.add(pending);
}

/**
 * Purge périodique des refresh tokens expirés (RGPD — minimisation).
 */
async function runTokenPurge() {
  if (runtimeState.isDraining()) return;
  try {
    const count = await purgeExpiredRefreshTokens();
    await purgeCompletedHorseReassignments();
    await purgeExpiredBillingEmails();
    if (count > 0) logger.info({ count }, 'Refresh tokens expirés purgés');
  } catch (err) {
    logger.error({ err }, 'Échec purge refresh tokens');
  }
}

const server = app.listen(env.PORT, () => {
  logger.info(`API Equime démarrée sur le port ${env.PORT} (${env.NODE_ENV})`);
  if (!isTest && !runtimeState.isDraining()) {
    reassignmentWorker = startPollingWorker({
      run: (options) =>
        runtimeState.isDraining() ? undefined : processPendingHorseReassignments(options),
      onError: (error) =>
        logger.error({ error }, 'File de réattribution temporairement indisponible'),
    });
    billingEmailWorker = startPollingWorker({
      run: (options) =>
        runtimeState.isDraining() ? undefined : processPendingBillingEmails(options),
      onError: () => logger.error('File des avis financiers temporairement indisponible'),
      intervalMs: 5000,
    });
    trackJob(
      purgeLegacyMedicalFiles()
        .then((purged) => {
          if (purged) logger.info('Anciens certificats médicaux supprimés (ADR 010)');
        })
        .catch((err) => logger.error({ err }, 'Échec suppression certificats médicaux'))
    );
    trackJob(runTokenPurge());
    purgeTimer = setInterval(() => trackJob(runTokenPurge()), PURGE_INTERVAL_MS);
    purgeTimer.unref();
  }
});

/**
 * Arrêt propre : ferme le serveur HTTP puis les connexions externes,
 * pour que Docker (SIGTERM) n'interrompe pas de requête en cours.
 * @param {string} signal
 */
const shutdown = createShutdown({
  server,
  drain: runtimeState.drain,
  stopJobs: async () => {
    clearInterval(purgeTimer);
    await Promise.all([reassignmentWorker?.stop(), billingEmailWorker?.stop()]);
    return Promise.allSettled([...backgroundJobs, flushErrorMonitoring()]).then((results) => {
      if (results.some((result) => result.status === 'rejected'))
        throw new Error('Une tâche de fond ne s’est pas terminée normalement');
    });
  },
  closePrisma: () => prisma.$disconnect(),
  closeRedis: () => redis.quit(),
  forceRedis: () => redis.disconnect(),
  exit: (code) => process.exit(code),
  logger,
});

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
