-- Les inscriptions historiques sont des données de démonstration (confirmation métier).
-- Aucun débit historique n'est inventé. Les nouvelles réservations renseignent explicitement le débit.
ALTER TABLE "course_enrollments"
  ADD COLUMN "quotaDebited" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "releasedAt" TIMESTAMP(3);

CREATE INDEX "course_enrollments_courseId_releasedAt_idx"
  ON "course_enrollments"("courseId", "releasedAt");
