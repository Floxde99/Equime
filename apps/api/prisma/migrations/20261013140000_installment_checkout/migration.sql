ALTER TABLE "invoices" ADD COLUMN "checkoutGeneration" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "stripePaymentFailedAt" TIMESTAMP(3);
ALTER TABLE "invoice_installments" ADD COLUMN "checkoutGeneration" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "stripePaymentFailedAt" TIMESTAMP(3);
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_checkout_generation_check" CHECK ("checkoutGeneration" >= 0);
ALTER TABLE "invoice_installments" ADD CONSTRAINT "invoice_installments_checkout_generation_check" CHECK ("checkoutGeneration" >= 0);
