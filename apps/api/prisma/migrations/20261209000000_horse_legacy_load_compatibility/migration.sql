-- Compatibility with the club pilot Prisma model after the develop migration.
-- The API derives workload from dated assignments and ignores this legacy value.
ALTER TABLE "horses" ADD COLUMN "weeklyLoadHours" DOUBLE PRECISION NOT NULL DEFAULT 0;
