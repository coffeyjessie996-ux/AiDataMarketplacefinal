CREATE TABLE "BlockchainFeeLedger" (
  "id" TEXT NOT NULL,
  "customerUserId" TEXT NOT NULL,
  "verificationId" TEXT,
  "chain" TEXT NOT NULL,
  "transactionHash" TEXT NOT NULL,
  "customerFeeCents" INTEGER NOT NULL,
  "platformShareBps" INTEGER NOT NULL,
  "platformShareCents" INTEGER NOT NULL,
  "providerShareCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "pricingPlanVersion" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "idempotencyKey" TEXT NOT NULL,
  "stripeInvoiceId" TEXT,
  "stripePaymentIntentId" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BlockchainFeeLedger_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BlockchainFeeLedger_idempotencyKey_key" ON public."BlockchainFeeLedger"("idempotencyKey");
CREATE UNIQUE INDEX "BlockchainFeeLedger_stripeInvoiceId_key" ON public."BlockchainFeeLedger"("stripeInvoiceId");
CREATE UNIQUE INDEX "BlockchainFeeLedger_stripePaymentIntentId_key" ON public."BlockchainFeeLedger"("stripePaymentIntentId");
CREATE INDEX "BlockchainFeeLedger_customerUserId_createdAt_idx" ON public."BlockchainFeeLedger"("customerUserId", "createdAt");
CREATE INDEX "BlockchainFeeLedger_status_createdAt_idx" ON public."BlockchainFeeLedger"("status", "createdAt");
CREATE INDEX "BlockchainFeeLedger_chain_transactionHash_idx" ON public."BlockchainFeeLedger"("chain", "transactionHash");
ALTER TABLE public."BlockchainFeeLedger" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BlockchainFeeLedger" FROM PUBLIC, anon, authenticated;
