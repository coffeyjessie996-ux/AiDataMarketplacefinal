CREATE TABLE "AgentWorkOrder" (
  "id" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "buyerName" TEXT NOT NULL,
  "buyerEmail" TEXT NOT NULL,
  "buyerWebsite" TEXT,
  "opportunityUrl" TEXT NOT NULL,
  "demandEvidence" TEXT NOT NULL,
  "serviceType" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "sourceEvidence" TEXT NOT NULL,
  "quoteAmountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "status" TEXT NOT NULL DEFAULT 'DISCOVERED',
  "rightsConfirmedAt" TIMESTAMP(3) NOT NULL,
  "buyerPermissionConfirmedAt" TIMESTAMP(3) NOT NULL,
  "noSensitiveDataConfirmedAt" TIMESTAMP(3) NOT NULL,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "deliverableMarkdown" TEXT NOT NULL DEFAULT '',
  "sourceNotes" TEXT NOT NULL DEFAULT '[]',
  "limitations" TEXT NOT NULL DEFAULT '[]',
  "qaReport" TEXT NOT NULL DEFAULT '{}',
  "stripeCheckoutSessionId" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentWorkOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentWorkOrderEvent" (
  "id" TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentWorkOrderEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentWorkOrder_stripeCheckoutSessionId_key" ON "AgentWorkOrder"("stripeCheckoutSessionId");
CREATE INDEX "AgentWorkOrder_status_updatedAt_idx" ON "AgentWorkOrder"("status", "updatedAt");
CREATE INDEX "AgentWorkOrder_createdByUserId_createdAt_idx" ON "AgentWorkOrder"("createdByUserId", "createdAt");
CREATE INDEX "AgentWorkOrder_buyerEmail_createdAt_idx" ON "AgentWorkOrder"("buyerEmail", "createdAt");
CREATE INDEX "AgentWorkOrderEvent_workOrderId_createdAt_idx" ON "AgentWorkOrderEvent"("workOrderId", "createdAt");
ALTER TABLE "AgentWorkOrderEvent" ADD CONSTRAINT "AgentWorkOrderEvent_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "AgentWorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AgentWorkOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentWorkOrderEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "AgentWorkOrder" FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE "AgentWorkOrderEvent" FROM PUBLIC, anon, authenticated;
