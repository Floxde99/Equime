-- Aucun horaire réel n'est inventé pour les événements historiques.
ALTER TABLE "events" ADD COLUMN "dailyWorkPeriods" JSONB NOT NULL DEFAULT '[]';
