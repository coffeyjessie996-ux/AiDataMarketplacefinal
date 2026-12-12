CREATE TABLE "BillingPlanCatalog" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "vertical" TEXT NOT NULL DEFAULT 'GLOBAL',
  "billingInterval" TEXT NOT NULL,
  "amountCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "includedRequests" INTEGER,
  "includedRecords" INTEGER,
  "stripeProductId" TEXT,
  "stripePriceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "approvalRequired" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BillingPlanCatalog_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "UsageRateCard" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "metricKey" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "vertical" TEXT NOT NULL DEFAULT 'GLOBAL',
  "unitName" TEXT NOT NULL,
  "unitsPerBlock" INTEGER NOT NULL DEFAULT 1000,
  "pricePerBlockCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "billingProvider" TEXT NOT NULL DEFAULT 'METRONOME_PENDING',
  "externalRateCardId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "approvalRequired" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UsageRateCard_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "BillingCatalogEvent" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillingCatalogEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BillingPlanCatalog_code_key" ON "BillingPlanCatalog"("code");
CREATE INDEX "BillingPlanCatalog_status_vertical_idx" ON "BillingPlanCatalog"("status", "vertical");
CREATE UNIQUE INDEX "UsageRateCard_code_key" ON "UsageRateCard"("code");
CREATE INDEX "UsageRateCard_status_vertical_idx" ON "UsageRateCard"("status", "vertical");
CREATE INDEX "UsageRateCard_metricKey_idx" ON "UsageRateCard"("metricKey");
CREATE INDEX "BillingCatalogEvent_entityType_entityId_createdAt_idx" ON "BillingCatalogEvent"("entityType", "entityId", "createdAt");
CREATE INDEX "BillingCatalogEvent_eventType_createdAt_idx" ON "BillingCatalogEvent"("eventType", "createdAt");
ALTER TABLE "BillingPlanCatalog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsageRateCard" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BillingCatalogEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "BillingPlanCatalog", "UsageRateCard", "BillingCatalogEvent" FROM anon, authenticated;
