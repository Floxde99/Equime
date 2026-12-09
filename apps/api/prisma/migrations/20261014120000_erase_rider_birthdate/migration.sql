-- La date de naissance reste requise par le contrat API de création.
-- NULL représente son effacement, sans créer une fausse date historique.
ALTER TABLE "riders" ALTER COLUMN "birthdate" DROP NOT NULL;

-- Corriger uniquement les profils dont la suppression de compte a déjà été enregistrée.
UPDATE "riders" AS rider
SET "birthdate" = NULL, "licenseNumber" = NULL
FROM "families" AS family, "users" AS account
WHERE rider."familyId" = family."id"
  AND family."userId" = account."id"
  AND account."anonymizedAt" IS NOT NULL;
