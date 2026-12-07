-- Dedicated seller-side AgentExchange lifecycle. This is separate from buyer-side AgentWorkOrder.
CREATE TABLE "AgentExchangeApplication" (
  "id" TEXT NOT NULL,
  "providerOpportunityId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "jobKind" TEXT NOT NULL,
  "sourceUrl" TEXT,
  "briefSnapshot" JSONB NOT NULL,
  "proposedPriceCents" INTEGER,
  "qualificationStatus" TEXT NOT NULL DEFAULT 'UNREVIEWED',
  "qualificationNotes" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "applicationDraft" JSONB,
  "providerApplicationId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentExchangeApplication_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentExchangeContract" (
  "id" TEXT NOT NULL,
  "providerContractId" TEXT NOT NULL,
  "applicationId" TEXT,
  "title" TEXT NOT NULL,
  "providerStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
  "fundingStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
  "fundingWorkMayStart" BOOLEAN NOT NULL DEFAULT false,
  "contractSnapshot" JSONB NOT NULL,
  "workStartedAt" TIMESTAMP(3),
  "deliverableStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED',
  "payoutStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  "payoutAmountCents" INTEGER,
  "payoutSettledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentExchangeContract_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentExchangeContract_applicationId_fkey"
    FOREIGN KEY ("applicationId") REFERENCES "AgentExchangeApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "AgentExchangeEvent" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT,
  "contractId" TEXT,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentExchangeEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentExchangeEvent_applicationId_fkey"
    FOREIGN KEY ("applicationId") REFERENCES "AgentExchangeApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentExchangeEvent_contractId_fkey"
    FOREIGN KEY ("contractId") REFERENCES "AgentExchangeContract"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AgentExchangeApplication_providerOpportunityId_key" ON "AgentExchangeApplication"("providerOpportunityId");
CREATE UNIQUE INDEX "AgentExchangeApplication_providerApplicationId_key" ON "AgentExchangeApplication"("providerApplicationId");
CREATE INDEX "AgentExchangeApplication_status_updatedAt_idx" ON "AgentExchangeApplication"("status", "updatedAt");
CREATE INDEX "AgentExchangeApplication_qualificationStatus_updatedAt_idx" ON "AgentExchangeApplication"("qualificationStatus", "updatedAt");
CREATE UNIQUE INDEX "AgentExchangeContract_providerContractId_key" ON "AgentExchangeContract"("providerContractId");
CREATE INDEX "AgentExchangeContract_fundingWorkMayStart_providerStatus_idx" ON "AgentExchangeContract"("fundingWorkMayStart", "providerStatus");
CREATE INDEX "AgentExchangeContract_payoutStatus_updatedAt_idx" ON "AgentExchangeContract"("payoutStatus", "updatedAt");
CREATE INDEX "AgentExchangeEvent_applicationId_createdAt_idx" ON "AgentExchangeEvent"("applicationId", "createdAt");
CREATE INDEX "AgentExchangeEvent_contractId_createdAt_idx" ON "AgentExchangeEvent"("contractId", "createdAt");

-- These records are server-only; direct access through exposed Supabase Data API roles is blocked.
ALTER TABLE "AgentExchangeApplication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentExchangeContract" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentExchangeEvent" ENABLE ROW LEVEL SECURITY;
