-- Project EVERYTHING: auditable broker commission receipts.
-- Existing rows are untouched; receipts begin pending and count as revenue only after admin verification.
CREATE TABLE "BrokerCommissionReceipt" (
  "id" TEXT NOT NULL,
  "introductionActivityId" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "source" TEXT NOT NULL,
  "externalReference" TEXT NOT NULL,
  "evidenceUrl" TEXT,
  "evidenceNote" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "receivedAt" TIMESTAMP(3),
  "verifiedByUserId" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "reversalReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BrokerCommissionReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BrokerCommissionReceipt_introductionActivityId_fkey"
    FOREIGN KEY ("introductionActivityId") REFERENCES "LeadActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "BrokerCommissionReceiptEvent" (
  "id" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BrokerCommissionReceiptEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BrokerCommissionReceiptEvent_receiptId_fkey"
    FOREIGN KEY ("receiptId") REFERENCES "BrokerCommissionReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BrokerCommissionReceipt_externalReference_key" ON "BrokerCommissionReceipt"("externalReference");
CREATE INDEX "BrokerCommissionReceipt_status_receivedAt_idx" ON "BrokerCommissionReceipt"("status", "receivedAt");
CREATE INDEX "BrokerCommissionReceipt_introductionActivityId_createdAt_idx" ON "BrokerCommissionReceipt"("introductionActivityId", "createdAt");
CREATE INDEX "BrokerCommissionReceiptEvent_receiptId_createdAt_idx" ON "BrokerCommissionReceiptEvent"("receiptId", "createdAt");

-- These tables are accessed only by the authenticated server-side Prisma client.
-- Block direct access through Supabase's exposed Data API roles by default.
ALTER TABLE "BrokerCommissionReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BrokerCommissionReceiptEvent" ENABLE ROW LEVEL SECURITY;
