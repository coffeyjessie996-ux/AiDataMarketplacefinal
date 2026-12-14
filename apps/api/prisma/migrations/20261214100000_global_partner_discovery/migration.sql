-- Global Partner Discovery Node: prospect registry, evidence-linked opportunity matches, and event history.
CREATE TABLE "PartnerCompany" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "website" TEXT,
  "country" TEXT,
  "capabilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "sectors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "description" TEXT NOT NULL DEFAULT '',
  "evidence" JSONB,
  "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "sourceUrl" TEXT,
  "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  "relationshipStatus" TEXT NOT NULL DEFAULT 'DISCOVERED',
  "fitScore" INTEGER NOT NULL DEFAULT 0,
  "contactName" TEXT,
  "contactEmail" TEXT,
  "contactSourceUrl" TEXT,
  "outreachSubject" TEXT,
  "outreachBody" TEXT,
  "outreachStatus" TEXT NOT NULL DEFAULT 'NOT_DRAFTED',
  "lastReviewedAt" TIMESTAMP(3),
  "lastContactedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PartnerCompany_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PartnerCompanyMatch" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "opportunitySourceKey" TEXT NOT NULL,
  "opportunityTitle" TEXT NOT NULL,
  "opportunityUrl" TEXT NOT NULL,
  "buyer" TEXT NOT NULL,
  "matchScore" INTEGER NOT NULL DEFAULT 0,
  "matchReason" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'SUGGESTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PartnerCompanyMatch_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PartnerCompanyEvent" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerCompanyEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PartnerCompany_normalizedName_key" ON "PartnerCompany"("normalizedName");
CREATE INDEX "PartnerCompany_relationshipStatus_fitScore_idx" ON "PartnerCompany"("relationshipStatus", "fitScore");
CREATE INDEX "PartnerCompany_verificationStatus_updatedAt_idx" ON "PartnerCompany"("verificationStatus", "updatedAt");
CREATE UNIQUE INDEX "PartnerCompanyMatch_companyId_opportunitySourceKey_key" ON "PartnerCompanyMatch"("companyId", "opportunitySourceKey");
CREATE INDEX "PartnerCompanyMatch_matchScore_status_idx" ON "PartnerCompanyMatch"("matchScore", "status");
CREATE INDEX "PartnerCompanyMatch_opportunitySourceKey_idx" ON "PartnerCompanyMatch"("opportunitySourceKey");
CREATE INDEX "PartnerCompanyEvent_companyId_createdAt_idx" ON "PartnerCompanyEvent"("companyId", "createdAt");
ALTER TABLE "PartnerCompanyMatch" ADD CONSTRAINT "PartnerCompanyMatch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "PartnerCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartnerCompanyEvent" ADD CONSTRAINT "PartnerCompanyEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "PartnerCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PartnerCompany" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerCompanyMatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerCompanyEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "PartnerCompany", "PartnerCompanyMatch", "PartnerCompanyEvent" FROM PUBLIC, anon, authenticated;
