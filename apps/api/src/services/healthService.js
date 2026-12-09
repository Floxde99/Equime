import { createHealthProbe } from '../lib/healthProbe.js';
import { prisma } from '../lib/prisma.js';
import { createReadinessCheck } from '../lib/readiness.js';
import { redis } from '../lib/redis.js';
import { runtimeState } from '../lib/runtimeState.js';

const postgresReady = createHealthProbe(async () => {
  const rows = await prisma.$queryRaw`SELECT 1 AS ok`;
  return rows[0]?.ok === 1;
});
const redisReady = createHealthProbe(async () => (await redis.ping()) === 'PONG');

export const checkReadiness = createReadinessCheck({
  postgresProbe: postgresReady,
  redisProbe: redisReady,
  isDraining: runtimeState.isDraining,
});
