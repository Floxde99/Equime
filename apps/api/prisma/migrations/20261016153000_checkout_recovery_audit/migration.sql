CREATE TABLE "stripe_checkout_recoveries" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "sessionPaid" BOOLEAN NOT NULL,
  "associationCreated" BOOLEAN NOT NULL,
  "paymentRecorded" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stripe_checkout_recoveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stripe_checkout_recoveries_payment_check" CHECK (NOT "paymentRecorded" OR "sessionPaid"),
  CONSTRAINT "stripe_checkout_recoveries_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "stripe_checkout_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "stripe_checkout_recoveries_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "stripe_checkout_recoveries_createdAt_id_idx" ON "stripe_checkout_recoveries"("createdAt", "id");
CREATE INDEX "stripe_checkout_recoveries_attemptId_idx" ON "stripe_checkout_recoveries"("attemptId");
CREATE INDEX "stripe_checkout_recoveries_actorId_idx" ON "stripe_checkout_recoveries"("actorId");
CREATE FUNCTION protect_checkout_recovery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'checkout recovery audit is immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM stripe_checkout_attempts WHERE id = NEW."attemptId" AND "sessionId" = NEW."sessionId") THEN
    RAISE EXCEPTION 'checkout recovery session does not match attempt';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER stripe_checkout_recovery_audit BEFORE INSERT OR UPDATE ON stripe_checkout_recoveries
FOR EACH ROW EXECUTE FUNCTION protect_checkout_recovery();
