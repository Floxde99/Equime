-- Minimisation des données de santé (ADR 010) : le certificat médical n'est plus
-- téléversé. La famille atteste sur l'honneur, le club vérifie l'original.
-- Les fichiers déjà stockés sont supprimés au démarrage de l'API
-- (`purgeLegacyMedicalFiles`, apps/api/src/lib/uploads.js).
ALTER TABLE "riders" DROP COLUMN "medicalCertificateUrl";
ALTER TABLE "riders" RENAME COLUMN "medicalConsentAt" TO "medicalDeclaredAt";
