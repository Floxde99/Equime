ALTER TYPE "NotificationType" ADD VALUE 'horse_assignment_attention';

CREATE TABLE "horse_reassignment_tasks" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('course', 'event')),
  "parentId" TEXT NOT NULL CHECK (length("parentId") > 0),
  "sourceHorseId" TEXT NOT NULL,
  "reassign" BOOLEAN NOT NULL DEFAULT true,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastErrorCode" TEXT,
  "completedAt" TIMESTAMP(3),
  "outcome" TEXT
);
CREATE UNIQUE INDEX "horse_reassignment_tasks_kind_parentId_key" ON "horse_reassignment_tasks" ("kind", "parentId");
CREATE INDEX "horse_reassignment_tasks_completedAt_nextAttemptAt_idx" ON "horse_reassignment_tasks" ("completedAt", "nextAttemptAt");
