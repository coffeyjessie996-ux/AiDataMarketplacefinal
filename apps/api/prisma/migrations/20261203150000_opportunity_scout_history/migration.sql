-- Durable daily Opportunity Scout observations. Existing marketplace records are untouched.
CREATE TABLE "OpportunityScoutScan" (
  "id" TEXT NOT NULL,
  "scanDay" DATE NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "sourceCount" INTEGER NOT NULL DEFAULT 0,
  "recordsFetched" INTEGER NOT NULL DEFAULT 0,
  "recordsSaved" INTEGER NOT NULL DEFAULT 0,
  "errorNote" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "OpportunityScoutScan_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OpportunityScoutItem" (
  "id" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "sourceUrl" TEXT NOT NULL,
  "postedAt" TIMESTAMP(3),
  "compensation" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "monetizationRoute" TEXT NOT NULL,
  "acquisitionEffort" TEXT NOT NULL,
  "signalScore" INTEGER NOT NULL,
  "rightsStatus" TEXT NOT NULL DEFAULT 'INTERNAL_RESEARCH_ONLY',
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "observationCount" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpportunityScoutItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OpportunityScoutScanItem" (
  "id" TEXT NOT NULL,
  "scanId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpportunityScoutScanItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OpportunityScoutScanItem_scanId_fkey"
    FOREIGN KEY ("scanId") REFERENCES "OpportunityScoutScan"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OpportunityScoutScanItem_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "OpportunityScoutItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OpportunityScoutItem_sourceKey_key" ON "OpportunityScoutItem"("sourceKey");
CREATE UNIQUE INDEX "OpportunityScoutScan_scanDay_key" ON "OpportunityScoutScan"("scanDay");
CREATE INDEX "OpportunityScoutScan_startedAt_idx" ON "OpportunityScoutScan"("startedAt");
CREATE INDEX "OpportunityScoutScan_status_startedAt_idx" ON "OpportunityScoutScan"("status", "startedAt");
CREATE UNIQUE INDEX "OpportunityScoutScanItem_scanId_itemId_key" ON "OpportunityScoutScanItem"("scanId", "itemId");
CREATE INDEX "OpportunityScoutItem_category_lastSeenAt_idx" ON "OpportunityScoutItem"("category", "lastSeenAt");
CREATE INDEX "OpportunityScoutItem_source_lastSeenAt_idx" ON "OpportunityScoutItem"("source", "lastSeenAt");
CREATE INDEX "OpportunityScoutItem_observationCount_firstSeenAt_lastSeenAt_idx" ON "OpportunityScoutItem"("observationCount", "firstSeenAt", "lastSeenAt");
CREATE INDEX "OpportunityScoutScanItem_itemId_observedAt_idx" ON "OpportunityScoutScanItem"("itemId", "observedAt");

-- These tables are accessed only by the authenticated server-side Prisma client.
-- Block direct access through Supabase's exposed Data API roles by default.
ALTER TABLE "OpportunityScoutScan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OpportunityScoutItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OpportunityScoutScanItem" ENABLE ROW LEVEL SECURITY;
