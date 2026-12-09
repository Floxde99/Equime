CREATE TYPE "FinancialEventKind" AS ENUM (
  'issued', 'overdue', 'closed_without_payment', 'stage_cancelled', 'checkout_linked',
  'payment_recorded', 'installment_recorded', 'refund_recorded'
);
CREATE TYPE "FinancialEventSource" AS ENUM (
  'system', 'staff', 'family', 'simulation', 'stripe_checkout',
  'stripe_confirmation', 'stripe_webhook', 'stripe_recovery'
);

CREATE TABLE "financial_events" (
  "sequence" BIGSERIAL NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "kind" "FinancialEventKind" NOT NULL,
  "source" "FinancialEventSource" NOT NULL,
  "actorId" TEXT,
  "amountCents" INTEGER,
  "before" JSONB,
  "after" JSONB NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "financial_events_pkey" PRIMARY KEY ("sequence"),
  CONSTRAINT "financial_events_movement_amount_check" CHECK (
    CASE WHEN "kind" IN ('payment_recorded', 'installment_recorded', 'refund_recorded')
      THEN "amountCents" IS NOT NULL AND "amountCents" > 0
      ELSE "amountCents" IS NULL END
  )
);
CREATE INDEX "financial_events_invoiceId_sequence_idx" ON "financial_events" ("invoiceId", "sequence");

CREATE FUNCTION reject_financial_event_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Financial events are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER financial_events_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "financial_events"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_financial_event_change();
