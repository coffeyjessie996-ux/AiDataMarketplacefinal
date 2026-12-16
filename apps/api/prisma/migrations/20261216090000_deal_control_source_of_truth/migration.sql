-- Deal Control source of truth: timestamped gate checks and verified financial events.
CREATE TABLE IF NOT EXISTS public."DealControlRecord" (
  "id" TEXT PRIMARY KEY,
  "dealCode" TEXT NOT NULL UNIQUE,
  "leadId" TEXT UNIQUE,
  "title" TEXT NOT NULL,
  "buyerName" TEXT NOT NULL,
  "buyerCompany" TEXT,
  "buyerContactEmail" TEXT,
  "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "stage" TEXT NOT NULL DEFAULT 'OPPORTUNITY_VERIFICATION',
  "overallStatus" TEXT NOT NULL DEFAULT 'OPEN',
  "contractValueCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "paymentTrigger" TEXT,
  "invoiceDueAt" TIMESTAMP(3),
  "paymentDueAt" TIMESTAMP(3),
  "deliveryAuthorizedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdByUserId" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DealControlRecord_contractValueCents_check" CHECK ("contractValueCents" IS NULL OR "contractValueCents" >= 0)
);
CREATE INDEX IF NOT EXISTS "DealControlRecord_stage_updatedAt_idx" ON public."DealControlRecord" ("stage", "updatedAt");
CREATE INDEX IF NOT EXISTS "DealControlRecord_overallStatus_createdAt_idx" ON public."DealControlRecord" ("overallStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "DealControlRecord_buyerName_idx" ON public."DealControlRecord" ("buyerName");
CREATE TABLE IF NOT EXISTS public."DealControlGateCheck" (
  "id" TEXT PRIMARY KEY,
  "dealId" TEXT NOT NULL REFERENCES public."DealControlRecord"("id") ON DELETE CASCADE,
  "gateKey" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "evidenceReference" TEXT,
  "checkedByUserId" TEXT,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DealControlGateCheck_status_check" CHECK ("status" IN ('PASS','FAIL','CONDITIONAL'))
);
CREATE INDEX IF NOT EXISTS "DealControlGateCheck_dealId_gateKey_checkedAt_idx" ON public."DealControlGateCheck" ("dealId", "gateKey", "checkedAt" DESC);
CREATE TABLE IF NOT EXISTS public."DealControlFinancialEvent" (
  "id" TEXT PRIMARY KEY,
  "dealId" TEXT NOT NULL REFERENCES public."DealControlRecord"("id") ON DELETE CASCADE,
  "eventType" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "status" TEXT NOT NULL DEFAULT 'RECORDED',
  "invoiceNumber" TEXT,
  "externalReference" TEXT UNIQUE,
  "evidenceReference" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "verifiedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DealControlFinancialEvent_amount_check" CHECK ("amountCents" > 0),
  CONSTRAINT "DealControlFinancialEvent_type_check" CHECK ("eventType" IN ('INVOICE_ISSUED','PAYMENT_RECEIVED','COST_INCURRED','REFUND')),
  CONSTRAINT "DealControlFinancialEvent_status_check" CHECK ("status" IN ('RECORDED','PENDING_VERIFICATION','VERIFIED','VOID'))
);
CREATE INDEX IF NOT EXISTS "DealControlFinancialEvent_dealId_occurredAt_idx" ON public."DealControlFinancialEvent" ("dealId", "occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "DealControlFinancialEvent_eventType_status_idx" ON public."DealControlFinancialEvent" ("eventType", "status");
ALTER TABLE public."DealControlRecord" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DealControlGateCheck" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DealControlFinancialEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."DealControlRecord", public."DealControlGateCheck", public."DealControlFinancialEvent" FROM PUBLIC, anon, authenticated;
