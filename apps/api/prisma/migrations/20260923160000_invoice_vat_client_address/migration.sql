-- Factures conformes (ADR 010) : TVA figée à l'émission et adresse du client.
ALTER TABLE "users" ADD COLUMN "address" TEXT;

ALTER TABLE "invoices" ADD COLUMN "vatRateBp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "vatCents" INTEGER NOT NULL DEFAULT 0;
