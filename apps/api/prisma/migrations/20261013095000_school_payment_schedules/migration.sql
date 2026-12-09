CREATE TABLE "school_payment_schedules" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "installments" INTEGER NOT NULL,
    "dueDays" DATE[] NOT NULL,
    CONSTRAINT "school_payment_schedules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "school_payment_schedules_count_check" CHECK (
        "installments" IN (3, 10) AND cardinality("dueDays") = "installments"
        AND array_position("dueDays", NULL) IS NULL
    )
);
CREATE UNIQUE INDEX "school_payment_schedules_seasonId_installments_key" ON "school_payment_schedules"("seasonId", "installments");
ALTER TABLE "school_payment_schedules" ADD CONSTRAINT "school_payment_schedules_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "school_seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
