CREATE TABLE "stripe_checkout_attempts" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "installmentId" TEXT,
  "targetKey" TEXT NOT NULL,
  "generation" INTEGER NOT NULL,
  "previousSessionId" TEXT,
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "stripeAccountId" TEXT,
  "livemode" BOOLEAN NOT NULL,
  "request" JSONB NOT NULL,
  "sessionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stripe_checkout_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stripe_checkout_attempts_target_check" CHECK (
    "targetKey" = COALESCE("installmentId", 'balance') AND "generation" >= 0 AND "amountCents" > 0
  ),
  CONSTRAINT "stripe_checkout_attempts_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "stripe_checkout_attempts_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "invoice_installments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "stripe_checkout_attempts_sessionId_key" ON "stripe_checkout_attempts"("sessionId");
CREATE UNIQUE INDEX "stripe_checkout_attempts_invoiceId_targetKey_generation_key" ON "stripe_checkout_attempts"("invoiceId", "targetKey", "generation");
CREATE INDEX "stripe_checkout_attempts_createdAt_idx" ON "stripe_checkout_attempts"("createdAt");

CREATE FUNCTION protect_checkout_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."installmentId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM invoice_installments WHERE id = NEW."installmentId" AND "invoiceId" = NEW."invoiceId"
    ) THEN RAISE EXCEPTION 'checkout installment does not belong to invoice'; END IF;
  ELSIF (to_jsonb(NEW) - 'sessionId') IS DISTINCT FROM (to_jsonb(OLD) - 'sessionId')
     OR (OLD."sessionId" IS NOT NULL AND NEW."sessionId" IS DISTINCT FROM OLD."sessionId") THEN
    RAISE EXCEPTION 'checkout attempt is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER stripe_checkout_attempt_immutable BEFORE INSERT OR UPDATE ON stripe_checkout_attempts
FOR EACH ROW EXECUTE FUNCTION protect_checkout_attempt();
