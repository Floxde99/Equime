CREATE TABLE "school_seasons" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "schoolZone" TEXT NOT NULL,
    "startOn" DATE NOT NULL,
    "endOn" DATE NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "school_seasons_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "school_seasons_zone_check" CHECK ("schoolZone" IN ('A', 'B', 'C')),
    CONSTRAINT "school_seasons_dates_check" CHECK (
        EXTRACT(MONTH FROM "startOn") = 9 AND EXTRACT(MONTH FROM "endOn") = 6
        AND EXTRACT(YEAR FROM "endOn") = EXTRACT(YEAR FROM "startOn") + 1
        AND "startOn" < "endOn"
    )
);
CREATE TABLE "school_terms" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "startOn" DATE NOT NULL,
    "endOn" DATE NOT NULL,
    CONSTRAINT "school_terms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "school_terms_dates_check" CHECK ("startOn" <= "endOn"),
    CONSTRAINT "school_terms_position_check" CHECK ("position" BETWEEN 1 AND 3)
);
CREATE TABLE "school_closures" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "startOn" DATE NOT NULL,
    "resumeOn" DATE NOT NULL,
    CONSTRAINT "school_closures_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "school_closures_dates_check" CHECK ("startOn" < "resumeOn")
);
CREATE TABLE "season_offers" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "period" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "sessionCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "season_offers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "season_offers_period_check" CHECK ("period" BETWEEN 0 AND 3),
    CONSTRAINT "season_offers_price_check" CHECK ("priceCents" >= 0),
    CONSTRAINT "season_offers_sessions_check" CHECK ("sessionCount" > 0)
);
CREATE UNIQUE INDEX "school_seasons_name_key" ON "school_seasons"("name");
CREATE INDEX "school_seasons_startOn_endOn_idx" ON "school_seasons"("startOn", "endOn");
CREATE UNIQUE INDEX "school_terms_seasonId_position_key" ON "school_terms"("seasonId", "position");
CREATE INDEX "school_closures_seasonId_startOn_resumeOn_idx" ON "school_closures"("seasonId", "startOn", "resumeOn");
CREATE UNIQUE INDEX "season_offers_seasonId_planId_period_key" ON "season_offers"("seasonId", "planId", "period");
CREATE INDEX "season_offers_planId_idx" ON "season_offers"("planId");
ALTER TABLE "school_terms" ADD CONSTRAINT "school_terms_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "school_seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "school_closures" ADD CONSTRAINT "school_closures_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "school_seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "season_offers" ADD CONSTRAINT "season_offers_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "school_seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "season_offers" ADD CONSTRAINT "season_offers_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
