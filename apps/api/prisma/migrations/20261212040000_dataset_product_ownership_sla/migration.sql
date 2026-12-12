-- Additive dataset product ownership and SLA metadata.
CREATE TABLE "DatasetProductProfile" (
  "id" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "ownerUserId" TEXT,
  "freshnessSlaHours" INTEGER NOT NULL DEFAULT 168,
  "completenessTargetPct" DOUBLE PRECISION NOT NULL DEFAULT 98,
  "qualityTargetScore" INTEGER NOT NULL DEFAULT 80,
  "lastQualityReviewedAt" TIMESTAMP(3),
  "lastFreshnessCheckedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DatasetProductProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DatasetProductProfile_datasetId_key" ON "DatasetProductProfile"("datasetId");
CREATE INDEX "DatasetProductProfile_ownerUserId_idx" ON "DatasetProductProfile"("ownerUserId");
CREATE INDEX "DatasetProductProfile_updatedAt_idx" ON "DatasetProductProfile"("updatedAt");
ALTER TABLE "DatasetProductProfile" ADD CONSTRAINT "DatasetProductProfile_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DatasetProductProfile" ADD CONSTRAINT "DatasetProductProfile_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "DatasetProductEvent" (
  "id" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "evidence" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DatasetProductEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DatasetProductEvent_datasetId_createdAt_idx" ON "DatasetProductEvent"("datasetId", "createdAt");
CREATE INDEX "DatasetProductEvent_eventType_createdAt_idx" ON "DatasetProductEvent"("eventType", "createdAt");
ALTER TABLE "DatasetProductEvent" ADD CONSTRAINT "DatasetProductEvent_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DatasetProductEvent" ADD CONSTRAINT "DatasetProductEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Product ownership and evidence records are internal-only; access is through the authenticated admin API.
ALTER TABLE "DatasetProductProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DatasetProductEvent" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "DatasetGovernanceDecision" (
  "id" TEXT NOT NULL,
  "datasetId" TEXT NOT NULL,
  "reviewerUserId" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "evidenceRefs" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DatasetGovernanceDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DatasetGovernanceDecision_datasetId_createdAt_idx" ON "DatasetGovernanceDecision"("datasetId", "createdAt");
CREATE INDEX "DatasetGovernanceDecision_decision_createdAt_idx" ON "DatasetGovernanceDecision"("decision", "createdAt");
ALTER TABLE "DatasetGovernanceDecision" ADD CONSTRAINT "DatasetGovernanceDecision_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DatasetGovernanceDecision" ADD CONSTRAINT "DatasetGovernanceDecision_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DatasetGovernanceDecision" ENABLE ROW LEVEL SECURITY;
