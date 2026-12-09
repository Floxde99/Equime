-- Les tarifs opérationnels sont ceux des offres saisonnières, jamais le prix historique.
ALTER TABLE "subscription_plans" ALTER COLUMN "priceCents" SET DEFAULT 0;
