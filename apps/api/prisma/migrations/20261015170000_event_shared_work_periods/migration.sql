-- Règle confirmée par le club : moniteur, espace et chevaux partagent dailyWorkPeriods.
-- La colonne préparatoire de la migration précédente n'a reçu que des fixtures locales.
ALTER TABLE "events" DROP COLUMN "dailyResourcePeriods";
