CREATE TABLE "billing_emails" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "body" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_emails_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "billing_emails_type_check" CHECK ("type" IN ('invoice_created', 'invoice_reminder', 'payment_confirmed')),
    CONSTRAINT "billing_emails_attempts_check" CHECK ("attempts" >= 0),
    CONSTRAINT "billing_emails_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "billing_emails_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "billing_emails_failedAt_nextAttemptAt_id_idx" ON "billing_emails"("failedAt", "nextAttemptAt", "id");
CREATE INDEX "billing_emails_createdAt_idx" ON "billing_emails"("createdAt");
CREATE INDEX "billing_emails_userId_idx" ON "billing_emails"("userId");
CREATE INDEX "billing_emails_invoiceId_idx" ON "billing_emails"("invoiceId");
