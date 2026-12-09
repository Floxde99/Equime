-- Les historiques conservent leur état inconnu : aucun responsable ni lieu n'est inventé.
ALTER TABLE "events" ADD COLUMN "instructorId" TEXT, ADD COLUMN "spaceId" TEXT,
  ADD COLUMN "dailyResourcePeriods" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "events" ADD CONSTRAINT "events_instructorId_fkey"
  FOREIGN KEY ("instructorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "events" ADD CONSTRAINT "events_spaceId_fkey"
  FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "events_instructorId_startAt_idx" ON "events"("instructorId", "startAt");
CREATE INDEX "events_spaceId_startAt_idx" ON "events"("spaceId", "startAt");
