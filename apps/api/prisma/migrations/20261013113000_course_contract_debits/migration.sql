ALTER TABLE "course_enrollments" ADD COLUMN "riderContractId" TEXT;
-- Les anciennes inscriptions sont uniquement des démonstrations. Aucun contrat ni
-- crédit ne peut être inventé à partir d'un débit familial historique.
UPDATE "course_enrollments" SET "quotaDebited" = FALSE WHERE "quotaDebited" = TRUE;
CREATE UNIQUE INDEX "rider_contracts_id_riderId_key" ON "rider_contracts"("id", "riderId");
CREATE INDEX "course_enrollments_riderContractId_idx" ON "course_enrollments"("riderContractId");
ALTER TABLE "course_enrollments"
  ADD CONSTRAINT "course_enrollments_riderContractId_riderId_fkey"
  FOREIGN KEY ("riderContractId", "riderId") REFERENCES "rider_contracts"("id", "riderId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "course_enrollments"
  ADD CONSTRAINT "course_enrollments_debit_contract_check"
  CHECK (NOT "quotaDebited" OR ("riderContractId" IS NOT NULL AND "releasedAt" IS NULL));
