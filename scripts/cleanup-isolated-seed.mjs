import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../apps/api/generated/prisma/client.js';
import { resetDatabase } from '../apps/api/prisma/seed-helpers.js';
import { assertDemoSeedEnvironment } from '../apps/api/prisma/seed-safety.js';

assertDemoSeedEnvironment();
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
try {
  await resetDatabase(prisma);
} finally {
  await prisma.$disconnect();
}
