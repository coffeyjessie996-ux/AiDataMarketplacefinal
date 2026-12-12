CREATE TABLE "ApiCredential" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "keyPrefix" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "lastUsedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiCredential_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ApiEntitlement" (
  "id" TEXT NOT NULL,
  "credentialId" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "planCode" TEXT NOT NULL DEFAULT 'PURCHASED_STARTER',
  "monthlyRequestLimit" INTEGER NOT NULL DEFAULT 1000,
  "monthlyRecordLimit" INTEGER NOT NULL DEFAULT 100000,
  "requestsPerMinute" INTEGER NOT NULL DEFAULT 30,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiEntitlement_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ApiUsageLedger" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "requestCount" INTEGER NOT NULL DEFAULT 0,
  "recordsServed" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiUsageLedger_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ApiUsageEvent" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "credentialId" TEXT NOT NULL,
  "entitlementId" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "units" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApiUsageEvent_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ApiUsageStatement" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "requestsUsed" INTEGER NOT NULL DEFAULT 0,
  "recordsServed" INTEGER NOT NULL DEFAULT 0,
  "includedRequests" INTEGER NOT NULL DEFAULT 1000,
  "overageRequests" INTEGER NOT NULL DEFAULT 0,
  "pricePerThousandCents" INTEGER,
  "amountCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "status" TEXT NOT NULL DEFAULT 'UNPRICED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiUsageStatement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ApiCredential_keyHash_key" ON "ApiCredential"("keyHash");
CREATE INDEX "ApiCredential_buyerId_status_idx" ON "ApiCredential"("buyerId", "status");
CREATE UNIQUE INDEX "ApiEntitlement_credentialId_datasetId_key" ON "ApiEntitlement"("credentialId", "datasetId");
CREATE INDEX "ApiEntitlement_datasetId_status_idx" ON "ApiEntitlement"("datasetId", "status");
CREATE UNIQUE INDEX "ApiUsageLedger_buyerId_datasetId_periodStart_key" ON "ApiUsageLedger"("buyerId", "datasetId", "periodStart");
CREATE INDEX "ApiUsageLedger_periodStart_periodEnd_idx" ON "ApiUsageLedger"("periodStart", "periodEnd");
CREATE UNIQUE INDEX "ApiUsageEvent_requestId_key" ON "ApiUsageEvent"("requestId");
CREATE INDEX "ApiUsageEvent_credentialId_createdAt_idx" ON "ApiUsageEvent"("credentialId", "createdAt");
CREATE INDEX "ApiUsageEvent_entitlementId_createdAt_idx" ON "ApiUsageEvent"("entitlementId", "createdAt");
CREATE INDEX "ApiUsageEvent_datasetId_createdAt_idx" ON "ApiUsageEvent"("datasetId", "createdAt");
CREATE UNIQUE INDEX "ApiUsageStatement_buyerId_datasetId_periodStart_key" ON "ApiUsageStatement"("buyerId", "datasetId", "periodStart");
CREATE INDEX "ApiUsageStatement_periodStart_status_idx" ON "ApiUsageStatement"("periodStart", "status");
ALTER TABLE "ApiCredential" ADD CONSTRAINT "ApiCredential_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiEntitlement" ADD CONSTRAINT "ApiEntitlement_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "ApiCredential"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiEntitlement" ADD CONSTRAINT "ApiEntitlement_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageLedger" ADD CONSTRAINT "ApiUsageLedger_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageLedger" ADD CONSTRAINT "ApiUsageLedger_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageEvent" ADD CONSTRAINT "ApiUsageEvent_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "ApiCredential"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageEvent" ADD CONSTRAINT "ApiUsageEvent_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "ApiEntitlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageEvent" ADD CONSTRAINT "ApiUsageEvent_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageStatement" ADD CONSTRAINT "ApiUsageStatement_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiUsageStatement" ADD CONSTRAINT "ApiUsageStatement_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiCredential" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApiEntitlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApiUsageLedger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApiUsageEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApiUsageStatement" ENABLE ROW LEVEL SECURITY;

-- These are backend-only records. Do not expose them through Supabase's Data API.
REVOKE ALL ON TABLE "ApiCredential", "ApiEntitlement", "ApiUsageLedger", "ApiUsageEvent", "ApiUsageStatement" FROM anon, authenticated;
