CREATE TABLE "rider_contracts" (
 "id" TEXT NOT NULL, "riderId" TEXT NOT NULL, "seasonId" TEXT NOT NULL, "offerId" TEXT NOT NULL,
 "period" INTEGER NOT NULL, "planName" TEXT NOT NULL, "sessionsPerWeek" INTEGER NOT NULL,
 "startsOn" DATE NOT NULL, "endsOn" DATE NOT NULL, "expiresOn" DATE NOT NULL,
 "priceCents" INTEGER NOT NULL, "discountCents" INTEGER NOT NULL, "totalCents" INTEGER NOT NULL,
 "discountLabel" TEXT, "discountPercent" INTEGER, "sessionCount" INTEGER NOT NULL,
 "remainingSessions" INTEGER NOT NULL, "paymentCount" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "rider_contracts_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "rider_contracts_period_check" CHECK ("period" BETWEEN 0 AND 3),
 CONSTRAINT "rider_contracts_dates_check" CHECK ("startsOn" <= "endsOn" AND "endsOn" <= "expiresOn"),
 CONSTRAINT "rider_contracts_amount_check" CHECK (
  "priceCents" >= 0 AND "discountCents" >= 0 AND "discountCents" <= "priceCents"
  AND "totalCents" = "priceCents" - "discountCents"
  AND ("discountPercent" IS NULL OR "discountPercent" BETWEEN 0 AND 100)
 ),
 CONSTRAINT "rider_contracts_sessions_check" CHECK ("sessionCount" > 0 AND "remainingSessions" BETWEEN 0 AND "sessionCount" AND "sessionsPerWeek" > 0),
 CONSTRAINT "rider_contracts_payment_check" CHECK (("period" = 0 AND "paymentCount" IN (3,10)) OR ("period" > 0 AND "paymentCount" = 1))
);
CREATE UNIQUE INDEX "rider_contracts_riderId_seasonId_period_key" ON "rider_contracts"("riderId", "seasonId", "period");
CREATE INDEX "rider_contracts_riderId_expiresOn_idx" ON "rider_contracts"("riderId", "expiresOn");
CREATE INDEX "rider_contracts_seasonId_idx" ON "rider_contracts"("seasonId");
CREATE INDEX "rider_contracts_offerId_idx" ON "rider_contracts"("offerId");
ALTER TABLE "rider_contracts" ADD CONSTRAINT "rider_contracts_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "riders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rider_contracts" ADD CONSTRAINT "rider_contracts_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "school_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rider_contracts" ADD CONSTRAINT "rider_contracts_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "season_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_items" ADD COLUMN "riderContractId" TEXT;
CREATE UNIQUE INDEX "invoice_items_riderContractId_key" ON "invoice_items"("riderContractId");
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_riderContractId_fkey" FOREIGN KEY ("riderContractId") REFERENCES "rider_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "invoice_installments" (
 "id" TEXT NOT NULL, "invoiceId" TEXT NOT NULL, "dueOn" DATE NOT NULL, "amountCents" INTEGER NOT NULL,
 "paidAt" TIMESTAMP(3), "stripeCheckoutSessionId" TEXT, "stripePaymentIntentId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "invoice_installments_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "invoice_installments_amount_check" CHECK ("amountCents" >= 0)
);
CREATE UNIQUE INDEX "invoice_installments_invoiceId_dueOn_key" ON "invoice_installments"("invoiceId", "dueOn");
CREATE UNIQUE INDEX "invoice_installments_stripeCheckoutSessionId_key" ON "invoice_installments"("stripeCheckoutSessionId");
CREATE INDEX "invoice_installments_dueOn_paidAt_idx" ON "invoice_installments"("dueOn", "paidAt");
ALTER TABLE "invoice_installments" ADD CONSTRAINT "invoice_installments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
