CREATE TABLE "invoice_refunds" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "occurredOn" DATE NOT NULL,
  "reference" TEXT NOT NULL,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_refunds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invoice_refunds_positive_amount" CHECK ("amountCents" > 0),
  CONSTRAINT "invoice_refunds_reference_length" CHECK (length("reference") BETWEEN 3 AND 120)
);
CREATE UNIQUE INDEX "invoice_refunds_invoiceId_key" ON "invoice_refunds"("invoiceId");
CREATE INDEX "invoice_refunds_occurredOn_idx" ON "invoice_refunds"("occurredOn");
ALTER TABLE "invoice_refunds" ADD CONSTRAINT "invoice_refunds_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice_refunds" ADD CONSTRAINT "invoice_refunds_recordedById_fkey"
  FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
