import process from 'node:process';

const database = process.env.DATABASE_URL ?? '';
if (
  process.env.NODE_ENV !== 'test' ||
  (database !== 'postgresql://equime_test:local_test_only@127.0.0.1:55432/equime_test' &&
    !/^postgresql:\/\/equime_test_runtime_[a-f0-9]{16}:[a-f0-9]{48}@127\.0\.0\.1:55432\/equime_test$/.test(
      database
    )) ||
  process.env.REDIS_URL !== 'redis://127.0.0.1:56379/1' ||
  process.env.SENDGRID_API_KEY
) {
  throw new Error('Le serveur E2E exige la base locale de test dédiée');
}
const { createApp } = await import('../apps/api/src/app.js');
const { prisma } = await import('../apps/api/src/lib/prisma.js');
const { redis } = await import('../apps/api/src/lib/redis.js');
const { processPendingHorseReassignments } =
  await import('../apps/api/src/services/horseReassignment.js');
const { processPendingBillingEmails } =
  await import('../apps/api/src/services/billingNotifications.js');
const { startPollingWorker } = await import('../apps/api/src/lib/pollingWorker.js');
const { logger } = await import('../apps/api/src/lib/logger.js');
const worker = startPollingWorker({
  run: processPendingHorseReassignments,
  onError: (error) => logger.error({ error }, 'File de test indisponible'),
});
const billingEmailWorker = startPollingWorker({
  run: processPendingBillingEmails,
  onError: (error) => logger.error({ error }, 'File des avis financiers de test indisponible'),
});
const server = createApp().listen(Number(process.env.PORT), '127.0.0.1');
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    if (closing) return;
    closing = true;
    await Promise.all([worker.stop(), billingEmailWorker.stop()]);
    server.close(async () => {
      await prisma.$disconnect();
      await redis.quit();
      process.exit(0);
    });
  });
}
